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
  /** E-mails de confirmação que o provedor recusou hoje. */
  confirmacoesFalhasHoje?: number
  /** Pedidos de inscrição das últimas 24 horas e o teto que, atingido, fecha o formulário. */
  pedidosDeInscricao?: number
  tetoDeInscricao?: number
}
export interface Inscrito { id: number; email: string; status: 'pendente' | 'ativo' | 'cancelado'; criadoEm: string; confirmadoEm: string | null; canceladoEm: string | null }
export interface ListaDeInscritos { total: number; pagina: number; porPagina: number; inscritos: Inscrito[] }
export type SituacaoDaEdicao = 'previa' | 'enviando' | 'enviada' | 'vetada' | 'descartada'
export interface Edicao {
  edicao: string; assunto: string; status: SituacaoDaEdicao; enviados: number; falhas: number; geradaEm: string; enviadaEm: string | null; vetadaEm: string | null
  /** Como o texto foi montado: `blocos` é a edição só com os blocos de dados; outro valor, a que tem comentário. Nulo em edição guardada antes de o campo existir. */
  caminho?: string | null
  aprovadaEm?: string | null
  /** É a edição que o envio das 14h manda (a do mês anterior). Sem o campo, vale que sim. */
  agendavel?: boolean
  /** `restantes`, só na edição em envio: quantos ainda não receberam. `incertas`: entregas sem certeza, também na edição já fechada. */
  restantes?: number
  incertas?: number
}
/** Entrega que o provedor não confirmou: alguém confere e registra o resultado no servidor. */
export interface SemCerteza { inscrito: number; email: string }
export interface EdicaoComCorpo extends Edicao {
  html: string; preheader: string | null; temCancelamento: boolean; restantes: number
  modelo?: string | null; observacao?: string | null; previaEnviadaEm?: string | null
  semCerteza?: SemCerteza[]
}
export interface Boletim {
  id: number; assunto: string; status: 'enviando' | 'enviado'; enviados: number; falhas: number; criadoEm: string; enviadoEm: string | null; restantes: number
  incertas?: number; semCerteza?: SemCerteza[]
}
/**
 * `incertos`: o provedor não deu resposta certa, e esses não são repetidos sozinhos. `interrompido`: o provedor mandou
 * parar, e o lote acabou antes da hora. `repetido`: o boletim desse pedido já existia, e nada foi criado nem enviado.
 * `aConferir`: entregas sem certeza na remessa inteira; enquanto houver, o envio não fecha.
 * `semReceber`: no envio que terminou, quantos ficaram sem receber, com as tentativas esgotadas.
 */
export interface Lote { enviados: number; falhas: number; restantes: number; saldoDoDia: number; status: string; incertos?: number; interrompido?: boolean; repetido?: boolean; aConferir?: number; semReceber?: number }
export interface Passkey { id: string; apelido: string; criadaEm: string; usadaEm: string | null; sincronizada: boolean }
export interface ListaDePasskeys { passkeys: Passkey[]; rpId: string; conta: string }

export const SITUACAO_DO_INSCRITO: Record<Inscrito['status'], string> = { ativo: 'Ativo', pendente: 'Aguardando confirmação', cancelado: 'Cancelado' }
export const SITUACAO_DA_EDICAO: Record<SituacaoDaEdicao, string> = {
  previa: 'Em prévia', enviando: 'Envio em andamento', enviada: 'Enviada', vetada: 'Vetada', descartada: 'Descartada',
}
/** Edição aprovada continua em prévia até a hora do envio: a tela diz as duas coisas. */
/**
 * Pedidos de inscrição contra o teto do dia. Com o teto atingido, o formulário público recusa todo mundo: `atingido`
 * manda a tela mostrar com destaque. Nulo quando a API não informa a conta.
 */
export function fraseDoTeto(r: Pick<Resumo, 'pedidosDeInscricao' | 'tetoDeInscricao'>): { texto: string; atingido: boolean } | null {
  if (r.pedidosDeInscricao === undefined || r.tetoDeInscricao === undefined) return null
  const conta = `${r.pedidosDeInscricao} de ${r.tetoDeInscricao}`
  return r.pedidosDeInscricao >= r.tetoDeInscricao
    ? { atingido: true, texto: `O teto de pedidos de inscrição foi atingido (${conta} nas últimas 24 horas). O formulário responde que é para tentar amanhã, e ninguém novo se inscreve até os pedidos mais antigos completarem 24 horas.` }
    : { atingido: false, texto: `Pedidos de inscrição nas últimas 24 horas: ${conta}.` }
}

/**
 * Remessa em envio sem ninguém na fila: não fechou porque há entrega sem certeza ou porque ninguém recebeu. Outro
 * lote não muda nada: alguém precisa conferir o provedor. Nulo quando não é o caso.
 */
export function conferenciaDaRemessa(r: { status: string; restantes?: number; incertas?: number }): string | null {
  if (r.status !== 'enviando' || r.restantes !== 0) return null
  const incertas = r.incertas ?? 0
  return incertas > 0 ? `Precisa de conferência: ${plural(incertas, 'entrega', 'entregas')} sem certeza` : 'Precisa de conferência: ninguém recebeu'
}

/** Remessa fechada com entrega sem certeza (a versão anterior fechava com elas): a situação diz quantas conferir. */
const comIncertas = (rotulo: string, r: { status: string; incertas?: number }): string =>
  r.status !== 'enviando' && (r.incertas ?? 0) > 0 ? `${rotulo}, com ${plural(r.incertas ?? 0, 'entrega', 'entregas')} sem certeza` : rotulo

/** Edição aprovada que deixou de ser a da vez: o envio das 14h não a manda mais, e ela só sai por decisão no painel. */
export const aprovadaSemSair = (e: Pick<Edicao, 'status' | 'aprovadaEm' | 'agendavel'>): boolean =>
  e.status === 'previa' && Boolean(e.aprovadaEm) && e.agendavel === false

export const situacaoDaEdicao = (e: Pick<Edicao, 'status' | 'aprovadaEm' | 'restantes' | 'incertas' | 'agendavel'>): string =>
  e.status === 'previa' && e.aprovadaEm
    // Aprovada num mês e não enviada até a virada: o envio das 14h não olha mais para ela.
    ? (e.agendavel === false ? 'Aprovada, mas não saiu' : 'Aprovada, à espera do envio')
    : conferenciaDaRemessa(e) ?? comIncertas(SITUACAO_DA_EDICAO[e.status], e)

/** Onde a chave do pedido de boletim fica guardada: a sessão da aba, que sobrevive a recarregar a página. */
export interface Guarda { getItem(chave: string): string | null; setItem(chave: string, valor: string): void; removeItem(chave: string): void }

const CHAVE_GUARDADA = 'painel:boletim:pedido'
const naMemoria = new Map<string, string>()
const MEMORIA: Guarda = { getItem: (k) => naMemoria.get(k) ?? null, setItem: (k, v) => { naMemoria.set(k, v) }, removeItem: (k) => { naMemoria.delete(k) } }

/** A sessão da aba; em navegador que a bloqueia, a memória da página. */
export function guardaDaAba(): Guarda {
  try {
    const sessao = globalThis.sessionStorage as Guarda | undefined
    if (sessao) return sessao
  } catch {
    // Bloqueada: fica a memória.
  }
  return MEMORIA
}

/** Resumo do assunto e do texto, para saber se a chave guardada é do mesmo boletim sem guardar o texto. */
export function marcaDoBoletim(assunto: string, texto: string): string {
  const s = JSON.stringify([assunto.trim(), texto.trim()])
  let a = 0xdeadbeef
  let b = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

/**
 * Chave do pedido de envio do boletim: a mesma enquanto o pedido daquele assunto e texto não termina, mesmo depois de
 * recarregar a página. Sem isso, a resposta perdida seguida de recarregar criaria o segundo boletim com o mesmo texto.
 */
export function chaveGuardadaDoBoletim(guarda: Guarda, assunto: string, texto: string, nova: () => string): string {
  const marca = marcaDoBoletim(assunto, texto)
  try {
    const guardada = JSON.parse(guarda.getItem(CHAVE_GUARDADA) ?? 'null') as { chave?: unknown; marca?: unknown } | null
    if (guardada && guardada.marca === marca && typeof guardada.chave === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(guardada.chave)) return guardada.chave
  } catch {
    // Guarda ilegível: chave nova.
  }
  const chave = nova()
  try {
    guarda.setItem(CHAVE_GUARDADA, JSON.stringify({ chave, marca }))
  } catch {
    // Sem onde guardar, a chave vale enquanto a página estiver aberta.
  }
  return chave
}

/** O pedido terminou (boletim criado, já existente, ou chave recusada): a chave guardada não serve mais. */
export function soltarChaveDoBoletim(guarda: Guarda): void {
  try {
    guarda.removeItem(CHAVE_GUARDADA)
  } catch {
    // Nada a soltar.
  }
}

export const situacaoDoBoletim = (b: Pick<Boletim, 'status' | 'restantes' | 'incertas'>): string =>
  b.status === 'enviado' ? comIncertas('Enviado', b) : conferenciaDaRemessa(b) ?? `Envio em andamento, faltam ${b.restantes}`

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
export function fraseDoLote(l: Pick<Lote, 'enviados' | 'falhas' | 'restantes' | 'saldoDoDia'> & Partial<Pick<Lote, 'incertos' | 'interrompido' | 'repetido' | 'status' | 'aConferir' | 'semReceber'>>): string {
  if (l.repetido) return 'Este pedido já tinha criado o boletim, e nada foi enviado de novo. Se o envio ficou pela metade, continue pela lista de boletins.'
  const incertos = l.incertos ?? 0
  const semCerteza = incertos === 0 ? '' : ` Sem certeza de entrega: ${incertos}. Esses não são repetidos sozinhos: confira no provedor.`
  const feito = `${plural(l.enviados, 'e-mail enviado', 'e-mails enviados')} e ${l.falhas === 0 ? 'nenhuma falha' : plural(l.falhas, 'falha', 'falhas')} nesta execução.${semCerteza}`
  // Sem ninguém na fila e ainda em envio: há entrega sem certeza ou todas as tentativas falharam, e a API não dá o envio por feito.
  if (l.restantes === 0) {
    if (l.status !== 'enviando') {
      const sem = l.semReceber ?? 0
      return sem > 0 ? `${feito} O envio terminou com ${plural(sem, 'inscrito', 'inscritos')} sem receber: as tentativas se esgotaram.` : `${feito} O envio terminou.`
    }
    const aConferir = l.aConferir ?? 0
    return aConferir > 0
      ? `${feito} O envio continua aberto e precisa de conferência: ${plural(aConferir, 'entrega', 'entregas')} sem certeza no total. Outro lote não muda isso: confira no provedor e registre o resultado no servidor.`
      : `${feito} Ninguém recebeu: o envio continua aberto e precisa de conferência.`
  }
  const falta = l.restantes === 1 ? 'Falta 1 inscrito.' : `Faltam ${l.restantes} inscritos.`
  if (l.interrompido) return `${feito} ${falta} O lote parou antes da hora: o provedor mandou parar, não respondeu com certeza ou recusou três envios seguidos. Confira o provedor antes de continuar.`
  return `${feito} ${falta} ${l.saldoDoDia === 0 ? 'O limite de envios de hoje acabou: continue amanhã.' : 'Envie o próximo lote para continuar.'}`
}
