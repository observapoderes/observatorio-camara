/**
 * Núcleo da newsletter: inscrição com confirmação, cancelamento, veto de edição, limpeza e contagens.
 *
 * A inscrição é em dois passos: o pedido grava "pendente" e manda o e-mail; só o clique no botão da página de
 * confirmação ativa. Não há captcha: quem segura o abuso são os limites abaixo, contados por pseudônimo.
 * A resposta do pedido não espera o provedor de e-mail: o tempo dela não diz se o endereço já estava inscrito.
 */
import { CONFIG } from '../config'
import { createHash } from 'node:crypto'
import { novoToken, pseudonimo } from './assinatura'
import { instante, semRastro, type BancoNewsletter, type SituacaoEdicao, type SituacaoInscrito } from './banco'
import { DIAS_DA_CONFIRMACAO, cabecalhosCancelamento, emailDeBoasVindas, emailDeConfirmacao, remetente, type Email } from './email'
import type { Entrega, Mensagem, Transporte } from './envio'
import { contarEventos, desfazerEvento, limparEventos, registrarEvento } from './limite'

const HORA_MS = 3_600_000
const DIA_MS = 24 * HORA_MS

export const LIMITES = {
  /** Inscrições por rede, por hora. A sexta recebe 429. */
  inscricoesPorRedeHora: 5,
  /** Um e-mail de confirmação por endereço a cada 10 minutos e três por dia: o formulário não serve para encher a caixa de terceiros. */
  intervaloDaConfirmacaoMs: 10 * 60_000,
  confirmacoesPorDia: 3,
  /** E-mails de confirmação por hora, de todos somados. */
  tetoDeConfirmacoesHora: 60,
  /** Validade do link de confirmação. */
  validadeDaConfirmacaoMs: DIAS_DA_CONFIRMACAO * DIA_MS,
  /** Pendente sem confirmação é apagado depois deste prazo. */
  guardaDoPendenteMs: 30 * DIA_MS,
} as const

/**
 * Confirmações por dia, de todos somados, quando a configuração não diz outro número. O provedor de e-mail tem cota
 * diária, dividida com os outros envios do projeto, e cada inscrição confirmada gasta dois e-mails.
 */
export const TETO_DIARIO_PADRAO = 40

/**
 * Inscrições por rede, por dia, quando a configuração não diz outro número. Só com o limite da hora, uma rede sozinha
 * gastaria o teto do dia de todos e fecharia a inscrição.
 */
export const REDE_DIARIO_PADRAO = 8

/** Caractere de controle, de formatação ou sem atribuição não entra: o endereço vai a cabeçalho de e-mail e a registro. */
export function emailValido(e: string): boolean {
  return e.length <= 200 && !/\p{C}/u.test(e) && /^[^\s@<>(),;:"\\]+@[^\s@<>(),;:"\\]+\.[^\s@<>(),;:"\\.]{2,}$/.test(e)
}

/**
 * O endereço para a conta do limite. O Gmail entrega na mesma caixa as variações com ponto e com "+sufixo", em
 * gmail.com e em googlemail.com: aqui todas contam como um endereço só. O endereço gravado e o destino do e-mail são
 * os que a pessoa escreveu.
 */
export function chaveDoEndereco(email: string): string {
  const arroba = email.lastIndexOf('@')
  const dominio = email.slice(arroba + 1)
  if (dominio !== 'gmail.com' && dominio !== 'googlemail.com') return email
  return `${email.slice(0, arroba).split('+')[0]!.replace(/\./g, '')}@gmail.com`
}

/** O erro do provedor pode repetir o destinatário: o registro guarda o motivo, não o endereço. */
const semEndereco = (s: string): string => s.replace(/[^\s@<>"']+@[^\s@<>"']+/g, '[endereço]')

const chave = (tipo: Mensagem['tipo'], token: string): string =>
  `newsletter-camara/${tipo}/${createHash('sha256').update(token, 'utf8').digest('hex').slice(0, 32)}`

async function entregar(enviar: Transporte, tipo: 'confirmacao' | 'boas-vindas', para: string, token: string, e: Email, cabecalhos?: Record<string, string>): Promise<Entrega> {
  try {
    return await enviar({
      de: remetente('noreply'), para, resposta: CONFIG.emailResposta, assunto: e.assunto, html: e.html, texto: e.texto,
      ...(cabecalhos ? { cabecalhos } : {}), tipo, idempotencia: chave(tipo, token),
    })
  } catch (err) {
    return { ok: false, erro: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * enviada      pendente gravado e e-mail de confirmação entregue ao provedor, sem esperar a resposta dele
 * ja-ativo     o endereço já recebe a newsletter: nada muda e nada é enviado, mas o pedido conta nos limites como os outros
 *
 * Todo pedido que passa pelos limites da rede e pelo teto da hora conta no teto do dia, inclusive "ja-ativo" e "recente".
 * recente      o endereço já recebeu confirmação há pouco (10 minutos) ou três no dia
 * teto         passou o teto geral da hora
 * dia          passou o teto do dia: nada é gravado nem enviado, e a resposta diz para tentar no dia seguinte
 * rede         a rede passou do limite de inscrições da hora
 * rede-dia     a rede passou do limite de inscrições do dia
 *
 * Só "rede", "rede-dia" e "dia" aparecem para quem pede; os outros recebem a mesma resposta de sucesso, para que o
 * formulário não revele quem está inscrito.
 */
export type ResultadoDaInscricao = 'enviada' | 'ja-ativo' | 'recente' | 'teto' | 'dia' | 'rede' | 'rede-dia'

export interface Nucleo {
  db: BancoNewsletter
  segredo: string
  enviar: Transporte
  agora: number
  tetoDiario?: number
  /** Inscrições por rede, por dia. Sem valor, REDE_DIARIO_PADRAO. */
  redeDiario?: number
  /** Recebe o envio da confirmação, que termina depois da resposta. Os testes esperam por ele aqui. */
  emSegundoPlano?: (envio: Promise<void>) => void
}

/**
 * A conta que fecha o formulário: pedidos de inscrição das últimas 24 horas contra o teto do dia. O painel a mostra,
 * para o fechamento não passar despercebido.
 */
export function pedidosDoDia(db: BancoNewsletter, agora: number, tetoDiario?: number): { pedidos: number; teto: number } {
  return { pedidos: contarEventos(db, 'confirmacoes', DIA_MS, agora), teto: tetoDiario ?? TETO_DIARIO_PADRAO }
}

/** Balde das confirmações que o provedor recusou: o painel mostra quantas foram no dia. */
export const BALDE_CONFIRMACAO_FALHOU = 'confirmacao-falhou'

/** `email` já aparado e em minúsculas; `rede` é a rede de quem pede (api/limite.ts), nunca gravada. */
export async function inscrever(n: Nucleo, email: string, rede: string): Promise<ResultadoDaInscricao> {
  const { db, agora } = n
  const baldeRede = `rede:${pseudonimo(n.segredo, rede)}`
  if (contarEventos(db, baldeRede, HORA_MS, agora) >= LIMITES.inscricoesPorRedeHora) return 'rede'
  if (contarEventos(db, baldeRede, DIA_MS, agora) >= (n.redeDiario ?? REDE_DIARIO_PADRAO)) return 'rede-dia'
  // Antes de qualquer registro, e igual para quem já está inscrito: com o teto do dia estourado, nada é gravado.
  if (contarEventos(db, 'confirmacoes', DIA_MS, agora) >= (n.tetoDiario ?? TETO_DIARIO_PADRAO)) return 'dia'
  registrarEvento(db, baldeRede, agora)

  const anterior = db.prepare(`SELECT status FROM inscritos WHERE email = ?`).get(email) as { status: SituacaoInscrito } | undefined
  const ativo = anterior?.status === 'ativo'
  if (contarEventos(db, 'confirmacoes', HORA_MS, agora) >= LIMITES.tetoDeConfirmacoesHora) return ativo ? 'ja-ativo' : 'teto'
  // Todo pedido que chega até aqui conta no teto do dia, saia ou não e-mail dele: o de endereço já inscrito, o repetido
  // há pouco e o que o provedor recusa contam igual. Assim o teto nunca distingue inscrito de não inscrito.
  registrarEvento(db, 'confirmacoes', agora)
  const baldeEmail = `email:${pseudonimo(n.segredo, chaveDoEndereco(email))}`
  if (contarEventos(db, baldeEmail, LIMITES.intervaloDaConfirmacaoMs, agora) > 0) return ativo ? 'ja-ativo' : 'recente'
  if (contarEventos(db, baldeEmail, DIA_MS, agora) >= LIMITES.confirmacoesPorDia) return ativo ? 'ja-ativo' : 'recente'
  const noEndereco = registrarEvento(db, baldeEmail, agora)
  if (ativo) return 'ja-ativo'

  const token = novoToken()
  const quando = instante(agora)
  db.prepare(
    `INSERT INTO inscritos (email, status, token, criado_em, confirmacao_enviada_em) VALUES (?, 'pendente', ?, ?, ?)
     ON CONFLICT(email) DO UPDATE SET status = 'pendente', token = excluded.token, confirmacao_enviada_em = excluded.confirmacao_enviada_em`,
  ).run(email, token, quando, quando)

  // O envio segue depois da resposta. A falha fica só no registro e não desfaz a linha: desfazer mataria o link de um
  // e-mail que o provedor aceitou sem conseguir responder, e a espera mostraria quem já estava inscrito.
  const envio = entregar(n.enviar, 'confirmacao', email, token, emailDeConfirmacao(token)).then((entrega) => {
    if (entrega.ok) return
    console.error('[newsletter] o e-mail de confirmação não saiu:', semEndereco(entrega.erro))
    // Recusa definitiva: o e-mail não saiu, o pedido não gasta o limite do endereço (a pessoa pode pedir de novo assim
    // que o envio voltar) e a falha fica contada para o painel. O evento do teto do dia fica, como o de qualquer pedido.
    // Sem certeza de entrega, o limite do endereço também fica: o e-mail pode ter saído.
    if (entrega.incerto) return
    try {
      desfazerEvento(db, noEndereco)
      registrarEvento(db, BALDE_CONFIRMACAO_FALHOU, agora)
    } catch (erro) {
      console.error('[newsletter] a falha da confirmação não foi contada:', erro instanceof Error ? erro.message : String(erro))
    }
  })
  n.emSegundoPlano?.(envio)
  return 'enviada'
}

const limiteDaConfirmacao = (agora: number): string => instante(agora - LIMITES.validadeDaConfirmacaoMs)
const NO_PRAZO = `status = 'pendente' AND coalesce(confirmacao_enviada_em, criado_em) > ?`

/** O link de confirmação ainda vale: pendente e dentro do prazo. */
export function pendenteValido(db: BancoNewsletter, token: string, agora: number): boolean {
  return db.prepare(`SELECT 1 FROM inscritos WHERE token = ? AND ${NO_PRAZO}`).get(token, limiteDaConfirmacao(agora)) !== undefined
}

/**
 * Ativa a inscrição. O link é de uso único: o token é trocado, e o novo passa a ser o de cancelamento.
 * Devolve falso se o link já foi usado, venceu ou não existe. A falha das boas-vindas não desfaz a confirmação.
 */
export async function confirmar(n: Pick<Nucleo, 'db' | 'agora'> & { enviar: Transporte | null }, token: string): Promise<boolean> {
  const novo = novoToken()
  const r = n.db.prepare(`UPDATE inscritos SET status = 'ativo', token = ?, confirmado_em = ?, cancelado_em = NULL WHERE token = ? AND ${NO_PRAZO}`)
    .run(novo, instante(n.agora), token, limiteDaConfirmacao(n.agora))
  if (r.changes === 0) return false
  if (n.enviar) {
    const linha = n.db.prepare(`SELECT email FROM inscritos WHERE token = ?`).get(novo) as { email: string } | undefined
    if (linha) {
      const entrega = await entregar(n.enviar, 'boas-vindas', linha.email, novo, emailDeBoasVindas(novo), cabecalhosCancelamento(novo))
      if (!entrega.ok) console.error('[newsletter] o e-mail de boas-vindas não saiu:', semEndereco(entrega.erro))
    }
  }
  return true
}

export function situacaoDoToken(db: BancoNewsletter, token: string): SituacaoInscrito | null {
  return (db.prepare(`SELECT status FROM inscritos WHERE token = ?`).get(token) as { status: SituacaoInscrito } | undefined)?.status ?? null
}

/** Cancela a inscrição do token. Devolve falso se o token não existe; cancelar de novo não muda a data. */
export function cancelar(db: BancoNewsletter, token: string, agora: number): boolean {
  if (situacaoDoToken(db, token) === null) return false
  db.prepare(`UPDATE inscritos SET status = 'cancelado', cancelado_em = ? WHERE token = ? AND status != 'cancelado'`).run(instante(agora), token)
  return true
}

export function edicaoGuardada(db: BancoNewsletter, edicao: string): { assunto: string; status: SituacaoEdicao } | null {
  return (db.prepare(`SELECT assunto, status FROM edicoes WHERE edicao = ?`).get(edicao) as { assunto: string; status: SituacaoEdicao } | undefined) ?? null
}

/** Veta uma edição em prévia. Devolve falso se ela já não estava em prévia: a troca é uma só, e veto e envio não correm juntos. */
export function vetarEdicao(db: BancoNewsletter, edicao: string, agora: number): boolean {
  return db.prepare(`UPDATE edicoes SET status = 'vetada', vetada_em = ? WHERE edicao = ? AND status = 'previa'`).run(instante(agora), edicao).changes > 0
}

/** Quem recebe a edição, com o token do link de cancelamento de cada um. */
export function inscritosAtivos(db: BancoNewsletter): { id: number; email: string; token: string }[] {
  return db.prepare(`SELECT id, email, token FROM inscritos WHERE status = 'ativo' ORDER BY id`).all() as { id: number; email: string; token: string }[]
}

/** Apaga o que não tem mais por que ficar: pendente sem confirmação há mais de 30 dias e evento de limite com mais de 24 horas. */
export function limpar(db: BancoNewsletter, agora: number): { pendentes: number; eventos: number } {
  const pendentes = db.prepare(`DELETE FROM inscritos WHERE status = 'pendente' AND coalesce(confirmacao_enviada_em, criado_em) < ?`)
    .run(instante(agora - LIMITES.guardaDoPendenteMs)).changes
  const eventos = limparEventos(db, agora)
  // Sempre: é aqui que sai do arquivo o endereço de uma exclusão cujo checkpoint encontrou o banco ocupado.
  semRastro(db)
  return { pendentes, eventos }
}

/**
 * Exclusão a pedido: apaga o inscrito e as entregas dele (o número de um inscrito apagado pode voltar a ser usado, e a
 * entrega antiga não pode sobrar para outra pessoa) e tira o endereço também do arquivo de escrita adiantada.
 * Devolve falso se o inscrito não existe.
 */
export function excluirInscrito(db: BancoNewsletter, id: number): boolean {
  const apagados = db.transaction(() => {
    db.prepare(`DELETE FROM entregas WHERE inscrito_id = ?`).run(id)
    return db.prepare(`DELETE FROM inscritos WHERE id = ?`).run(id).changes
  })()
  if (apagados !== 1) return false
  semRastro(db)
  return true
}

/** Só números: nenhum endereço sai daqui. */
export function contagens(db: BancoNewsletter): { ativos: number; pendentes: number; cancelados: number; edicoes: number } {
  const n = { ativo: 0, pendente: 0, cancelado: 0 }
  for (const l of db.prepare(`SELECT status, count(*) AS n FROM inscritos GROUP BY status`).all() as { status: SituacaoInscrito; n: number }[]) n[l.status] = l.n
  const edicoes = (db.prepare(`SELECT count(*) AS n FROM edicoes`).get() as { n: number }).n
  return { ativos: n.ativo, pendentes: n.pendente, cancelados: n.cancelado, edicoes }
}
