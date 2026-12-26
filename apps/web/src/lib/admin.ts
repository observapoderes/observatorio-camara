import { API_URL } from './config'

/**
 * Painel de administração: a conversa com /api/admin e as frases que as telas mostram.
 * A sessão fica num cookie que o código da página não lê; por isso todo pedido vai com `credentials: 'include'`,
 * e nada de senha ou token é guardado no navegador.
 */

export const PAINEIS = [
  { id: 'inicio', href: '/admin/', rotulo: 'Início' },
  { id: 'newsletter', href: '/admin/newsletter/', rotulo: 'Newsletter' },
  { id: 'acesso', href: '/admin/acesso/', rotulo: 'Passkeys' },
] as const
export type IdDoPainel = (typeof PAINEIS)[number]['id']

export interface Estado { autenticado: boolean; meio: 'senha' | 'passkey' | null; venceEm: string | null; temPasskey: boolean }
export interface Entrada { ok: true; venceEm: string }

/** `status` 0: a API não respondeu. `confirmar`: a mudança pede que a pessoa entre de novo. */
export type Resposta<T> = { ok: true; dados: T } | { ok: false; status: number; erro: string; confirmar: boolean; motivo: string | null }
export interface Pedido { metodo?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; corpo?: unknown }

export interface Resumo {
  ativos: number; pendentes: number; cancelados: number; edicoes: number
  inscricaoLigada: boolean; envioPronto: boolean; enviosPorDia: number; saldoDoDia: number
  /** Modo do envio agendado da edição. Sem o campo, vale o manual. */
  envio?: 'manual' | 'automatico'
}
export interface Inscrito { id: number; email: string; status: 'pendente' | 'ativo' | 'cancelado'; criadoEm: string; confirmadoEm: string | null; canceladoEm: string | null }
export interface ListaDeInscritos { total: number; pagina: number; porPagina: number; inscritos: Inscrito[] }
export type SituacaoDaEdicao = 'previa' | 'enviando' | 'enviada' | 'vetada' | 'descartada'
export interface Edicao {
  edicao: string; assunto: string; status: SituacaoDaEdicao; enviados: number; falhas: number; geradaEm: string; enviadaEm: string | null; vetadaEm: string | null
  /** Como o texto foi montado: `blocos` é a edição só com os blocos de dados; outro valor, a que tem comentário. Nulo em edição guardada antes de o campo existir. */
  caminho?: string | null
  aprovadaEm?: string | null
}
export interface EdicaoComCorpo extends Edicao {
  html: string; preheader: string | null; temCancelamento: boolean; restantes: number
  modelo?: string | null; observacao?: string | null; previaEnviadaEm?: string | null
}
export interface Boletim { id: number; assunto: string; status: 'enviando' | 'enviado'; enviados: number; falhas: number; criadoEm: string; enviadoEm: string | null; restantes: number }
/**
 * `incertos`: o provedor não deu resposta certa, e esses não são repetidos sozinhos. `interrompido`: o provedor mandou
 * parar, e o lote acabou antes da hora. `repetido`: o boletim desse pedido já existia, e nada foi criado nem enviado.
 */
export interface Lote { enviados: number; falhas: number; restantes: number; saldoDoDia: number; status: string; incertos?: number; interrompido?: boolean; repetido?: boolean }
export interface Passkey { id: string; apelido: string; criadaEm: string; usadaEm: string | null; sincronizada: boolean }
export interface ListaDePasskeys { passkeys: Passkey[]; rpId: string; conta: string }

export const SITUACAO_DO_INSCRITO: Record<Inscrito['status'], string> = { ativo: 'Ativo', pendente: 'Aguardando confirmação', cancelado: 'Cancelado' }
export const SITUACAO_DA_EDICAO: Record<SituacaoDaEdicao, string> = {
  previa: 'Em prévia', enviando: 'Envio em andamento', enviada: 'Enviada', vetada: 'Vetada', descartada: 'Descartada',
}
/** Edição aprovada continua em prévia até a hora do envio: a tela diz as duas coisas. */
export const situacaoDaEdicao = (e: Pick<Edicao, 'status' | 'aprovadaEm'>): string =>
  e.status === 'previa' && e.aprovadaEm ? 'Aprovada, à espera do envio' : SITUACAO_DA_EDICAO[e.status]

/** Se a edição tem comentário ou só os blocos de dados, em palavras. */
export const textoDaEdicao = (caminho: string | null | undefined): string =>
  !caminho ? 'Não registrado' : caminho === 'blocos' ? 'Só os blocos de dados' : 'Com comentário'

export const SEM_API = 'Não foi possível falar com a API. Confira a conexão e tente de novo.'

/** A frase da API quando ela manda uma; sem ela, uma frase pelo código da resposta. */
export function fraseDoErro(status: number, corpo: unknown): string {
  const dita = (corpo as { erro?: unknown } | null)?.erro
  if (typeof dita === 'string' && dita.trim()) return dita.trim()
  if (status === 401) return 'Entre no painel para continuar.'
  if (status === 403) return 'Este endereço não pode usar o painel.'
  if (status === 429) return 'Muitas tentativas. Tente de novo mais tarde.'
  if (status === 503) return 'O painel não está ligado no servidor.'
  return `A API respondeu ${status}.`
}

/** Um pedido ao painel. Com `corpo`, vai por POST em JSON, salvo outro método. Nunca lança: a falha de rede vira resposta. */
export async function pedir<T>(caminho: string, pedido: Pedido = {}, buscar: typeof fetch = fetch): Promise<Resposta<T>> {
  let r: Response
  try {
    r = await buscar(`${API_URL}/api/admin${caminho}`, {
      method: pedido.metodo ?? (pedido.corpo === undefined ? 'GET' : 'POST'),
      credentials: 'include',
      cache: 'no-store',
      ...(pedido.corpo === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(pedido.corpo) }),
    })
  } catch {
    return { ok: false, status: 0, erro: SEM_API, confirmar: false, motivo: null }
  }
  const corpo: unknown = await r.json().catch(() => null)
  if (r.ok) return { ok: true, dados: corpo as T }
  const o = (corpo ?? {}) as { confirmar?: unknown; motivo?: unknown }
  return { ok: false, status: r.status, erro: fraseDoErro(r.status, corpo), confirmar: o.confirmar === true, motivo: typeof o.motivo === 'string' ? o.motivo : null }
}

export const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`

const DATA_E_HORA = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })

/** Dia e hora de Brasília. Vazio quando não há data ou ela não se lê. */
export function quando(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : DATA_E_HORA.format(d).replace(',', ' às')
}

export const paginas = (total: number, porPagina: number): number => Math.max(1, Math.ceil(total / Math.max(1, porPagina)))

/** O que uma execução de envio fez e o que falta, em uma frase para a tela. */
export function fraseDoLote(l: Pick<Lote, 'enviados' | 'falhas' | 'restantes' | 'saldoDoDia'> & Partial<Pick<Lote, 'incertos' | 'interrompido' | 'repetido' | 'status'>>): string {
  if (l.repetido) return 'Este pedido já tinha criado o boletim, e nada foi enviado de novo. Se o envio ficou pela metade, continue pela lista de boletins.'
  const incertos = l.incertos ?? 0
  const semCerteza = incertos === 0 ? '' : ` Sem certeza de entrega: ${incertos}. Esses não são repetidos sozinhos: confira no provedor.`
  const feito = `${plural(l.enviados, 'e-mail enviado', 'e-mails enviados')} e ${l.falhas === 0 ? 'nenhuma falha' : plural(l.falhas, 'falha', 'falhas')} nesta execução.${semCerteza}`
  // Sem ninguém na fila e ainda em envio: todas as tentativas falharam, e a API não dá o envio por feito.
  if (l.restantes === 0) return `${feito} ${l.status === 'enviando' ? 'Ninguém recebeu: o envio continua aberto e precisa de conferência.' : 'O envio terminou.'}`
  const falta = l.restantes === 1 ? 'Falta 1 inscrito.' : `Faltam ${l.restantes} inscritos.`
  if (l.interrompido) return `${feito} ${falta} O lote parou antes da hora: o provedor mandou parar ou não respondeu com certeza. Confira o provedor antes de continuar.`
  return `${feito} ${falta} ${l.saldoDoDia === 0 ? 'O limite de envios de hoje acabou: continue amanhã.' : 'Envie o próximo lote para continuar.'}`
}
