/**
 * Envio em lote aos inscritos ativos: a edição do mês ou um boletim escrito no painel.
 *
 * Cada remessa tem uma chave ("edicao:2026-11", "boletim:7") e uma linha por inscrito em `entregas`, com o resultado.
 * Uma execução manda só o que cabe no saldo do dia, que protege a cota diária do provedor; o resto fica para a
 * execução seguinte. Quem falhou é tentado de novo, até três vezes. Quem cancelou no meio do lote não recebe.
 *
 * Recusa que vale para todos (cota, ritmo, chave, remetente) interrompe o lote sem gastar a tentativa de ninguém.
 * Três falhas seguidas também encerram o lote: recusa em sequência costuma ser do envio, não de cada endereço.
 * Resposta sem certeza de entrega fica marcada como "incerta" e não é tentada de novo sozinha: a chave de
 * idempotência vence no provedor, e a nova tentativa poderia mandar o segundo e-mail. A linha de cada entrega é
 * gravada assim, sem certeza, antes do pedido: a que sobra de uma queda do processo tem o mesmo tratamento. Enquanto houver entrega
 * incerta, a remessa não fecha: alguém confere no provedor e registra o resultado (`resolver`) ou reabre (`reabrir`).
 */
import { randomUUID } from 'node:crypto'
import { CONFIG } from '../config'
import { diaBrasilia } from '../services/legislatura'
import type { BancoNewsletter } from './banco'
import { instante } from './banco'
import { cabecalhosCancelamento, remetente, type Email } from './email'
import type { Entrega, Transporte } from './envio'
import { contarEventosDesde, desfazerEvento, registrarEvento } from './limite'

export const ENVIOS_POR_DIA_PADRAO = 30
export const TENTATIVAS = 3
/** Uma execução não segura o pedido do painel por mais que isto. */
export const PRAZO_DO_LOTE_MS = 45_000
/** Falhas seguidas que encerram o lote, como no envio do prêmio: as que falharam contam tentativa, o resto da fila não. */
export const FALHAS_SEGUIDAS = 3
/** Validade da trava do envio: um lote termina bem antes disto, e a trava de um processo que morreu vence sozinha. */
export const TRAVA_MS = 5 * 60_000
const TRAVA = 'envio'
/**
 * Pausa entre um envio e o seguinte. O provedor aceita, por padrão, 10 pedidos por segundo por conta, somados entre
 * todas as chaves dela (https://resend.com/docs/api-reference/rate-limit, lido em 26/12/2026), e a conta é dividida
 * com outro projeto. Com 250 ms saem daqui no máximo 4 por segundo; passar do limite devolve 429, que encerra o lote.
 */
export const PAUSA_MS = 250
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
  /** O lote parou antes do fim: o provedor mandou parar, não respondeu com certeza ou recusou três envios seguidos. */
  interrompido: boolean
}

/** Meia-noite de Brasília do dia de `agora`. */
export const inicioDoDia = (agora: number): number => Date.parse(`${diaBrasilia(new Date(agora))}T00:00:00-03:00`)

/**
 * Quantos e-mails de remessa ainda cabem hoje, no dia civil de Brasília. Não é janela móvel de 24 horas: com ela, o
 * envio do dia seguinte que começasse um instante mais cedo acharia o saldo ainda gasto e pularia o dia.
 */
export const saldoDoDia = (db: BancoNewsletter, enviosPorDia: number, agora: number): number =>
  Math.max(0, enviosPorDia - contarEventosDesde(db, BALDE, inicioDoDia(agora)))

/** Conta um envio avulso (o teste do boletim) no mesmo saldo. */
export const contarEnvio = (db: BancoNewsletter, agora: number): void => { registrarEvento(db, BALDE, agora) }

/** A edição que o envio agendado manda: a do mês anterior ao de `agora`, no dia de Brasília. */
export function edicaoDaVez(agora: number): string {
  const [ano, mes] = diaBrasilia(new Date(agora)).split('-').map(Number) as [number, number]
  return mes === 1 ? `${ano - 1}-12` : `${ano}-${String(mes - 1).padStart(2, '0')}`
}

/**
 * Um lote por vez. O painel e o comando agendado são processos diferentes, então a trava fica no banco que os dois
 * abrem. Devolve nulo, sem chamar `fazer`, quando outro envio está em curso. O relógio é o do processo, não o do dado.
 */
export async function comTravaDeEnvio<T>(db: BancoNewsletter, fazer: () => Promise<T>, o: { relogio?: () => number } = {}): Promise<T | null> {
  const agora = (o.relogio ?? Date.now)()
  const dono = randomUUID()
  const tomada = db.prepare(
    `INSERT INTO travas (nome, dono, vence_em) VALUES (?, ?, ?)
     ON CONFLICT(nome) DO UPDATE SET dono = excluded.dono, vence_em = excluded.vence_em WHERE travas.vence_em <= ?`,
  ).run(TRAVA, dono, agora + TRAVA_MS, agora).changes > 0
  if (!tomada) return null
  try {
    return await fazer()
  } finally {
    db.prepare(`DELETE FROM travas WHERE nome = ? AND dono = ?`).run(TRAVA, dono)
  }
}

/**
 * Há lote em curso, pelo relógio do processo, que é o da trava. `reabrir` e `resolver` esperam o lote: mexer na linha
 * do pedido que está no ar apagaria o registro dele, e a pessoa receberia de novo depois de a chave do provedor vencer.
 */
export function envioEmCurso(db: BancoNewsletter, relogio: () => number = Date.now): boolean {
  return db.prepare(`SELECT 1 FROM travas WHERE nome = ? AND vence_em > ?`).get(TRAVA, relogio()) !== undefined
}

const EM_CURSO = `há um envio em andamento: espere o lote terminar (a trava vence em até ${TRAVA_MS / 60_000} minutos) e rode de novo`

/**
 * Quem ainda recebe a remessa: ativo, sem entrega registrada ou com falha e tentativa sobrando. Depois do primeiro fecho
 * da remessa, quem confirmou a inscrição mais tarde e não tem entrega fica de fora: reabrir manda de novo a quem não
 * recebeu, e não manda edição antiga a quem chegou depois.
 */
const A_ENVIAR = `FROM inscritos i LEFT JOIN entregas e ON e.remessa = ? AND e.inscrito_id = i.id
  WHERE i.status = 'ativo' AND (e.situacao IS NULL OR (e.situacao = 'falha' AND e.tentativas < ?))
    AND (? IS NULL OR e.situacao IS NOT NULL OR coalesce(i.confirmado_em, i.criado_em) <= ?)`

/** O instante em que a remessa fechou pela primeira vez; nulo enquanto ela nunca fechou. */
function primeiroFecho(db: BancoNewsletter, remessa: string): string | null {
  const g = guardada(remessa)
  const linha = db.prepare(`SELECT coalesce(primeiro_fecho_em, ${g.fechadaEm}) AS em FROM ${g.tabela} WHERE ${g.chave} = ?`).get(g.valor) as { em: string | null } | undefined
  return linha?.em ?? null
}

const daFila = (db: BancoNewsletter, remessa: string): [string, number, string | null, string | null] => {
  const corte = primeiroFecho(db, remessa)
  return [remessa, TENTATIVAS, corte, corte]
}

/** Inscritos ativos que ainda não receberam esta remessa e ainda têm tentativa. */
export function restantes(db: BancoNewsletter, remessa: string): number {
  return (db.prepare(`SELECT count(*) AS n ${A_ENVIAR}`).get(...daFila(db, remessa)) as { n: number }).n
}

/** Ativos que a remessa reaberta não alcança, por terem confirmado a inscrição depois do primeiro fecho dela. */
export function chegaramDepois(db: BancoNewsletter, remessa: string): number {
  const corte = primeiroFecho(db, remessa)
  if (!corte) return 0
  return (db.prepare(
    `SELECT count(*) AS n FROM inscritos i LEFT JOIN entregas e ON e.remessa = ? AND e.inscrito_id = i.id
     WHERE i.status = 'ativo' AND e.situacao IS NULL AND coalesce(i.confirmado_em, i.criado_em) > ?`,
  ).get(remessa, corte) as { n: number }).n
}

export function totais(db: BancoNewsletter, remessa: string): { enviados: number; falhas: number; incertos: number } {
  const t = { enviado: 0, falha: 0, incerta: 0 }
  for (const l of db.prepare(`SELECT situacao, count(*) AS n FROM entregas WHERE remessa = ? GROUP BY situacao`).all(remessa) as { situacao: keyof typeof t; n: number }[]) {
    t[l.situacao] = l.n
  }
  return { enviados: t.enviado, falhas: t.falha, incertos: t.incerta }
}

/**
 * A remessa terminou? Só quando não falta ninguém, nenhuma entrega ficou sem certeza e alguém recebeu (ou ninguém
 * falhou). Zero enviados com falhas não é envio concluído, e entrega incerta também não: a remessa fica em envio,
 * para alguém conferir o provedor.
 */
export const concluida = (faltam: number, t: { enviados: number; falhas: number; incertos: number }): boolean =>
  faltam === 0 && t.incertos === 0 && (t.enviados > 0 || t.falhas === 0)

/** Onde a remessa guarda o próprio estado: a edição ou o boletim de que ela trata. */
function guardada(remessa: string) {
  const id = remessa.slice(remessa.indexOf(':') + 1)
  return remessa.startsWith('edicao:')
    ? { tabela: 'edicoes', chave: 'edicao', valor: id as string | number, fechada: 'enviada', fechadaEm: 'enviada_em' } as const
    : { tabela: 'boletins', chave: 'id', valor: Number(id) as string | number, fechada: 'enviado', fechadaEm: 'enviado_em' } as const
}

export interface EstadoDaRemessa { status: 'enviando' | 'enviada' | 'enviado'; enviados: number; falhas: number; incertos: number; restantes: number }

/**
 * Grava na edição ou no boletim o que as entregas dizem: as contagens e, quando a remessa terminou, o fecho. Só mexe em
 * remessa que já começou; devolve nulo para as outras. Remessa fechada continua fechada, salvo com `reabre`. O instante
 * do primeiro fecho fica guardado para sempre: é ele que deixa fora da fila quem confirmou a inscrição depois, tanto
 * para a remessa não reabrir sozinha quanto para a reaberta à mão não mandar a edição antiga a quem chegou depois.
 */
export function acertarRemessa(db: BancoNewsletter, remessa: string, agora: number, reabre = false): EstadoDaRemessa | null {
  const g = guardada(remessa)
  const linha = db.prepare(`SELECT status, ${g.fechadaEm} AS fechadaEm, primeiro_fecho_em AS primeiroFecho FROM ${g.tabela} WHERE ${g.chave} = ?`)
    .get(g.valor) as { status: string; fechadaEm: string | null; primeiroFecho: string | null } | undefined
  if (!linha || (linha.status !== 'enviando' && linha.status !== g.fechada)) return null
  const t = totais(db, remessa)
  const faltam = restantes(db, remessa)
  const status = (linha.status === g.fechada && !reabre) || concluida(faltam, t) ? g.fechada : 'enviando'
  const fechadaEm = status === 'enviando' ? null : linha.fechadaEm ?? instante(agora)
  db.prepare(`UPDATE ${g.tabela} SET enviados = ?, falhas = ?, status = ?, ${g.fechadaEm} = ?, primeiro_fecho_em = ? WHERE ${g.chave} = ?`)
    .run(t.enviados, t.falhas + t.incertos, status, fechadaEm, linha.primeiroFecho ?? linha.fechadaEm ?? fechadaEm, g.valor)
  return { status, ...t, restantes: faltam }
}

export type Reabertura =
  /** `deFora`: ativos que confirmaram a inscrição depois do primeiro fecho e, por isso, não entram na fila. */
  | { tipo: 'reaberta'; entregas: number; status: EstadoDaRemessa['status']; estavaFechada: boolean; restantes: number; deFora: number }
  | { tipo: 'nada' }
  | { tipo: 'recusada'; motivo: string }

/**
 * Reabre o que não chegou: apaga da remessa as linhas de falha e, sem `soFalhas`, as de envio sem certeza, e o lote
 * seguinte tenta de novo, com as tentativas zeradas. Só depois de conferir o provedor: envio sem certeza pode ter
 * saído, e reabrir manda outro. Na mesma transação, a remessa já fechada volta a envio; a que não começou é recusada.
 * Quem confirmou a inscrição depois do primeiro fecho não entra na fila.
 */
export function reabrir(db: BancoNewsletter, remessa: string, o: { agora: number; soFalhas?: boolean; relogio?: () => number }): Reabertura {
  const g = guardada(remessa)
  return db.transaction((): Reabertura => {
    if (envioEmCurso(db, o.relogio)) return { tipo: 'recusada', motivo: `não pode ser reaberta agora, porque ${EM_CURSO}` }
    const linha = db.prepare(`SELECT status FROM ${g.tabela} WHERE ${g.chave} = ?`).get(g.valor) as { status: string } | undefined
    if (!linha) return { tipo: 'recusada', motivo: 'não existe' }
    if (linha.status !== 'enviando' && linha.status !== g.fechada) {
      return { tipo: 'recusada', motivo: `está como "${linha.status}": só remessa em envio ou já enviada tem entrega a reabrir` }
    }
    const entregas = db.prepare(`DELETE FROM entregas WHERE remessa = ? AND situacao IN ('falha'${o.soFalhas ? '' : `, 'incerta'`})`).run(remessa).changes
    if (entregas === 0) return { tipo: 'nada' }
    const estado = acertarRemessa(db, remessa, o.agora, true)!
    return { tipo: 'reaberta', entregas, status: estado.status, estavaFechada: linha.status === g.fechada, restantes: estado.restantes, deFora: chegaramDepois(db, remessa) }
  }).immediate()
}

export type Resolucao = { tipo: 'resolvida'; estado: EstadoDaRemessa | null } | { tipo: 'recusada'; motivo: string }

/**
 * Registra o que o operador conferiu no provedor sobre uma entrega sem certeza. `enviado`: a pessoa recebeu e não
 * recebe de novo. `falha`: não recebeu e volta à fila, se ainda tem tentativa. Só age sobre entrega incerta.
 */
export function resolver(db: BancoNewsletter, remessa: string, inscrito: number, resultado: 'enviado' | 'falha', agora: number, relogio?: () => number): Resolucao {
  return db.transaction((): Resolucao => {
    if (envioEmCurso(db, relogio)) return { tipo: 'recusada', motivo: EM_CURSO }
    const linha = db.prepare(`SELECT situacao FROM entregas WHERE remessa = ? AND inscrito_id = ?`).get(remessa, inscrito) as { situacao: string } | undefined
    if (!linha) return { tipo: 'recusada', motivo: 'não há entrega registrada para esse inscrito nessa remessa' }
    if (linha.situacao !== 'incerta') return { tipo: 'recusada', motivo: `a entrega está como "${linha.situacao}": só a que ficou sem certeza se resolve` }
    db.prepare(`UPDATE entregas SET situacao = ?, em = ? WHERE remessa = ? AND inscrito_id = ?`).run(resultado, instante(agora), remessa, inscrito)
    return { tipo: 'resolvida', estado: acertarRemessa(db, remessa, agora) }
  }).immediate()
}

/** Quem ficou sem certeza de entrega na remessa, para o painel: o operador confere cada um no provedor. */
export function semCerteza(db: BancoNewsletter, remessa: string): { inscrito: number; email: string }[] {
  return db.prepare(
    `SELECT e.inscrito_id AS inscrito, i.email FROM entregas e JOIN inscritos i ON i.id = e.inscrito_id
     WHERE e.remessa = ? AND e.situacao = 'incerta' ORDER BY e.inscrito_id LIMIT 200`,
  ).all(remessa) as { inscrito: number; email: string }[]
}

/** Entregas sem certeza de cada remessa, numa consulta só: o painel mostra também as de remessa já fechada. */
export function incertasPorRemessa(db: BancoNewsletter): Map<string, number> {
  const linhas = db.prepare(`SELECT remessa, count(*) AS n FROM entregas WHERE situacao = 'incerta' GROUP BY remessa`).all() as { remessa: string; n: number }[]
  return new Map(linhas.map((l) => [l.remessa, l.n]))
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
  const fila = db.prepare(`SELECT i.id ${A_ENVIAR} ORDER BY (e.situacao IS NOT NULL), i.id LIMIT ?`).all(...daFila(db, remessa), saldo) as { id: number }[]
  const atual = db.prepare(`SELECT email, token FROM inscritos WHERE id = ? AND status = 'ativo'`)
  // A linha nasce antes do pedido, sem certeza, e a resposta a atualiza. Se o processo cair entre o aceite do provedor e
  // a gravação, ela fica: segura a remessa e pede conferência, em vez de a pessoa voltar à fila e receber de novo quando
  // a chave de idempotência vencer. Só abre onde não há linha ou há falha: entrega aberta ou feita por outra execução não é daqui.
  const anterior = db.prepare(`SELECT tentativas, em FROM entregas WHERE remessa = ? AND inscrito_id = ?`)
  const abrir = db.prepare(
    `INSERT INTO entregas (remessa, inscrito_id, situacao, tentativas, em) VALUES (?, ?, 'incerta', 1, ?)
     ON CONFLICT(remessa, inscrito_id) DO UPDATE SET situacao = 'incerta', tentativas = tentativas + 1, em = excluded.em
     WHERE entregas.situacao = 'falha'`,
  )
  // Só fecha a linha que ainda está aberta: a que outra mão já registrou (outra execução, o operador) não é rebaixada.
  const fechar = db.prepare(`UPDATE entregas SET situacao = ?, em = ? WHERE remessa = ? AND inscrito_id = ? AND situacao = 'incerta'`)
  const devolver = db.prepare(`UPDATE entregas SET situacao = 'falha', tentativas = ?, em = ? WHERE remessa = ? AND inscrito_id = ? AND situacao = 'incerta'`)
  const desistir = db.prepare(`DELETE FROM entregas WHERE remessa = ? AND inscrito_id = ? AND situacao = 'incerta'`)
  const pausa = l.pausaMs ?? PAUSA_MS
  const inicio = Date.now()
  let enviados = 0
  let falhas = 0
  let incertos = 0
  let interrompido = false
  let seguidas = 0
  for (const [i, { id }] of fila.entries()) {
    if (Date.now() - inicio > PRAZO_DO_LOTE_MS) break
    if (i > 0 && pausa > 0) await espera(pausa)
    // Lido na hora do envio: quem cancelou enquanto o lote corria fica de fora.
    const inscrito = atual.get(id) as { email: string; token: string } | undefined
    if (!inscrito) continue
    const email = montar(inscrito.token)
    const antes = anterior.get(remessa, id) as { tentativas: number; em: string } | undefined
    if (abrir.run(remessa, id, instante(l.agora)).changes === 0) continue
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
      // Cota, ritmo, chave ou remetente: vale para todos, não para este inscrito. A tentativa não conta, o saldo volta, a
      // linha volta ao que era antes do pedido e o lote acaba aqui.
      desfazerEvento(db, noSaldo)
      if (antes) devolver.run(antes.tentativas, antes.em, remessa, id)
      else desistir.run(remessa, id)
      interrompido = true
      break
    }
    // Sem certeza, a linha fica como nasceu. Com resposta, fecha; se outra mão já a registrou, o resultado daqui não conta.
    const mudou = !r.ok && r.incerto ? true : fechar.run(r.ok ? 'enviado' : 'falha', instante(l.agora), remessa, id).changes > 0
    if (r.ok) {
      if (mudou) enviados++
      seguidas = 0
    } else if (r.incerto) {
      // Não dá para saber se saiu, e o provedor não está respondendo direito: este fica marcado e o lote para.
      if (mudou) incertos++
      interrompido = true
      break
    } else {
      if (mudou) falhas++
      // Recusa em sequência costuma ser do envio (remetente, domínio, corpo), não do endereço: o resto da fila não gasta tentativa.
      if (++seguidas >= FALHAS_SEGUIDAS) {
        interrompido = true
        break
      }
    }
  }
  const falta = restantes(db, remessa)
  console.log(`[newsletter] remessa ${remessa}: ${enviados} enviados, ${falhas} falhas, ${incertos} incertos, ${falta} restantes${interrompido ? ', interrompida' : ''}`)
  return { enviados, falhas, incertos, restantes: falta, saldoDoDia: saldoDoDia(db, l.enviosPorDia, l.agora), interrompido }
}
