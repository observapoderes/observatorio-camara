/**
 * Envio em lote aos inscritos ativos: a edição do mês ou um boletim escrito no painel.
 *
 * Cada remessa tem uma chave ("edicao:2026-11", "boletim:7") e uma linha por inscrito em `entregas`, com o resultado.
 * Uma execução manda só o que cabe no saldo do dia, que protege a cota diária do provedor; o resto fica para a
 * execução seguinte. Quem falhou é tentado de novo, até três vezes. Quem cancelou no meio do lote não recebe.
 *
 * Recusa que vale para todos (cota, ritmo, chave, remetente) interrompe o lote sem gastar a tentativa de ninguém.
 * Resposta sem certeza de entrega fica marcada como "incerta" e não é tentada de novo sozinha: a chave de
 * idempotência vence no provedor, e a nova tentativa poderia mandar o segundo e-mail.
 */
import { CONFIG } from '../config'
import type { BancoNewsletter } from './banco'
import { instante } from './banco'
import { cabecalhosCancelamento, remetente, type Email } from './email'
import type { Entrega, Transporte } from './envio'
import { contarEventos, desfazerEvento, registrarEvento } from './limite'

export const ENVIOS_POR_DIA_PADRAO = 30
export const TENTATIVAS = 3
/** Uma execução não segura o pedido do painel por mais que isto. */
export const PRAZO_DO_LOTE_MS = 45_000
const PAUSA_MS = 120
const DIA_MS = 24 * 3_600_000
const BALDE = 'remessa'

export interface Lote {
  db: BancoNewsletter
  enviar: Transporte
  agora: number
  enviosPorDia: number
  pausaMs?: number
}

export interface ResultadoDoLote {
  enviados: number
  falhas: number
  /** Sem certeza de entrega: ficam marcados e não são tentados de novo sozinhos. */
  incertos: number
  restantes: number
  saldoDoDia: number
  /** O lote parou antes do fim: o provedor mandou parar ou não respondeu com certeza. */
  interrompido: boolean
}

/** Quantos e-mails de remessa ainda cabem nas próximas 24 horas. */
export const saldoDoDia = (db: BancoNewsletter, enviosPorDia: number, agora: number): number =>
  Math.max(0, enviosPorDia - contarEventos(db, BALDE, DIA_MS, agora))

/** Conta um envio avulso (o teste do boletim) no mesmo saldo. */
export const contarEnvio = (db: BancoNewsletter, agora: number): void => { registrarEvento(db, BALDE, agora) }

const A_ENVIAR = `FROM inscritos i LEFT JOIN entregas e ON e.remessa = ? AND e.inscrito_id = i.id
  WHERE i.status = 'ativo' AND (e.situacao IS NULL OR (e.situacao = 'falha' AND e.tentativas < ?))`

/** Inscritos ativos que ainda não receberam esta remessa e ainda têm tentativa. */
export function restantes(db: BancoNewsletter, remessa: string): number {
  return (db.prepare(`SELECT count(*) AS n ${A_ENVIAR}`).get(remessa, TENTATIVAS) as { n: number }).n
}

export function totais(db: BancoNewsletter, remessa: string): { enviados: number; falhas: number; incertos: number } {
  const t = { enviado: 0, falha: 0, incerta: 0 }
  for (const l of db.prepare(`SELECT situacao, count(*) AS n FROM entregas WHERE remessa = ? GROUP BY situacao`).all(remessa) as { situacao: keyof typeof t; n: number }[]) {
    t[l.situacao] = l.n
  }
  return { enviados: t.enviado, falhas: t.falha, incertos: t.incerta }
}

/**
 * A remessa terminou? Só quando não falta ninguém e alguém recebeu, ou quando ninguém falhou. Zero enviados com
 * falhas não é envio concluído: a remessa fica em andamento, para alguém conferir o provedor.
 */
export const concluida = (faltam: number, t: { enviados: number; falhas: number; incertos: number }): boolean =>
  faltam === 0 && (t.enviados > 0 || t.falhas + t.incertos === 0)

/**
 * Reabre o que não chegou: apaga da remessa as linhas de falha e de envio sem certeza, e o lote seguinte tenta de novo,
 * com as tentativas zeradas. Só depois de conferir o provedor: envio sem certeza pode ter saído, e reabrir manda outro.
 */
export function reabrir(db: BancoNewsletter, remessa: string): number {
  return db.prepare(`DELETE FROM entregas WHERE remessa = ? AND situacao IN ('falha', 'incerta')`).run(remessa).changes
}

const espera = (ms: number) => new Promise<void>((ok) => setTimeout(ok, ms))

/**
 * Manda a remessa a quem falta, até o saldo do dia. `montar` recebe o token de cancelamento de cada inscrito.
 * O registro do servidor recebe só a contagem: nenhum endereço e nenhuma resposta do provedor.
 */
export async function enviarLote(l: Lote, remessa: string, tipo: 'edicao' | 'boletim', montar: (token: string) => Email): Promise<ResultadoDoLote> {
  const { db } = l
  const saldo = saldoDoDia(db, l.enviosPorDia, l.agora)
  // Primeiro quem nunca foi tentado; depois as falhas.
  const fila = db.prepare(`SELECT i.id ${A_ENVIAR} ORDER BY (e.situacao IS NOT NULL), i.id LIMIT ?`).all(remessa, TENTATIVAS, saldo) as { id: number }[]
  const atual = db.prepare(`SELECT email, token FROM inscritos WHERE id = ? AND status = 'ativo'`)
  const gravar = db.prepare(
    `INSERT INTO entregas (remessa, inscrito_id, situacao, tentativas, em) VALUES (?, ?, ?, 1, ?)
     ON CONFLICT(remessa, inscrito_id) DO UPDATE SET situacao = excluded.situacao, tentativas = tentativas + 1, em = excluded.em`,
  )
  const pausa = l.pausaMs ?? PAUSA_MS
  const inicio = Date.now()
  let enviados = 0
  let falhas = 0
  let incertos = 0
  let interrompido = false
  for (const [i, { id }] of fila.entries()) {
    if (Date.now() - inicio > PRAZO_DO_LOTE_MS) break
    if (i > 0 && pausa > 0) await espera(pausa)
    // Lido na hora do envio: quem cancelou enquanto o lote corria fica de fora.
    const inscrito = atual.get(id) as { email: string; token: string } | undefined
    if (!inscrito) continue
    const email = montar(inscrito.token)
    const noSaldo = registrarEvento(db, BALDE, l.agora)
    let r: Entrega
    try {
      r = await l.enviar({
        de: remetente('newsletter'), para: inscrito.email, resposta: CONFIG.emailResposta,
        assunto: email.assunto, html: email.html, texto: email.texto,
        cabecalhos: cabecalhosCancelamento(inscrito.token), tipo,
        // A mesma chave em toda tentativa: se o provedor aceitou e a resposta se perdeu, não sai segundo e-mail.
        idempotencia: `newsletter-${remessa}-${id}`,
      })
    } catch {
      r = { ok: false, erro: 'falha no envio' }
    }
    if (!r.ok && r.parar) {
      // Cota, ritmo, chave ou remetente: vale para todos, não para este inscrito. A tentativa não conta, o saldo volta e o lote acaba aqui.
      desfazerEvento(db, noSaldo)
      interrompido = true
      break
    }
    gravar.run(remessa, id, r.ok ? 'enviado' : r.incerto ? 'incerta' : 'falha', instante(l.agora))
    if (r.ok) enviados++
    else if (r.incerto) {
      // Não dá para saber se saiu, e o provedor não está respondendo direito: este fica marcado e o lote para.
      incertos++
      interrompido = true
      break
    } else falhas++
  }
  const falta = restantes(db, remessa)
  console.log(`[newsletter] remessa ${remessa}: ${enviados} enviados, ${falhas} falhas, ${incertos} incertos, ${falta} restantes${interrompido ? ', interrompida' : ''}`)
  return { enviados, falhas, incertos, restantes: falta, saldoDoDia: saldoDoDia(db, l.enviosPorDia, l.agora), interrompido }
}
