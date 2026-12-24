import type {
  ItemComissao,
  ItemDiscurso,
  ItemFiscalizacao,
  ItemProposicao,
  ItemRelatoria,
  Lista,
  RespostaDeputado,
  RespostaDespesas,
  RespostaRanking,
  RespostaVotacoes,
} from './types'
import { API_URL } from './config'

/** Legislatura em que este build foi gerado. Cada build fala sempre com ela, mesmo depois da virada. */
let legislaturaDoBuild: number | undefined

/** Chamada pelo provedor da legislatura, antes de qualquer pedido. */
export function definirLegislaturaDoBuild(numero: number): void {
  legislaturaDoBuild = numero
}

/** Rotas cujo resultado depende da legislatura. */
const ROTAS_POR_LEGISLATURA = /^\/api\/(ranking|deputado\/|fontes)/

/**
 * Endereço de uma rota da API. Todo pedido por legislatura leva `?legislatura=<n>`: o que a página pede
 * (arquivo) ou, na falta, a do build. Assim o build da 57ª segue mostrando a 57ª depois da virada, inteira e coerente.
 */
export function urlDaApi(caminho: string): string {
  const [rota, busca = ''] = caminho.split('?')
  const qs = new URLSearchParams(busca)
  if (legislaturaDoBuild !== undefined && ROTAS_POR_LEGISLATURA.test(rota) && !qs.has('legislatura')) qs.set('legislatura', String(legislaturaDoBuild))
  const q = qs.toString()
  return `${API_URL}${rota}${q ? `?${q}` : ''}`
}

/** Pedido à API por legislatura, com prazo. Erro HTTP leva `status` e `corpo` (o JSON da resposta, quando houver). */
export async function apiFetch<T>(path: string, init?: { signal?: AbortSignal; semCache?: boolean }): Promise<T> {
  const res = await fetch(urlDaApi(path), {
    ...(init?.semCache === false ? {} : { cache: 'no-store' as const }),
    // Sem prazo, uma API que aceita a conexão e não responde deixaria "Buscando" para sempre.
    signal: init?.signal ?? AbortSignal.timeout(20_000),
  })
  if (!res.ok) {
    // `status` deixa a tela separar "não existe" (404) de "não carregou"; `corpo` traz, por exemplo, `legislaturas` no 404 de um deputado.
    const corpo = await res.json().catch(() => null)
    throw Object.assign(new Error(`API error ${res.status}: ${path}`), { status: res.status, corpo })
  }
  return res.json() as Promise<T>
}

export interface OpcoesDaLista {
  /** Legislatura arquivada (sem o parâmetro vale a corrente). */
  legislatura?: number
  pagina?: number
  porPagina?: number
  ano?: number
  tipo?: string
  etapa?: number
}

/** `?a=1&b=2` só com o que foi informado; zero vale (etapa 0). */
function busca(o: OpcoesDaLista = {}): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(o)) if (v !== undefined && v !== '') qs.set(k, String(v))
  const s = qs.toString()
  return s ? `?${s}` : ''
}

const rota = <T>(id: number | string, nome: string, o?: OpcoesDaLista) => apiFetch<T>(`/api/deputado/${id}${nome}${busca(o)}`)

export const getRanking = (legislatura?: number) => apiFetch<RespostaRanking>(`/api/ranking${busca({ legislatura })}`)
export const getDeputado = (id: number | string, legislatura?: number) => rota<RespostaDeputado>(id, '', { legislatura })
export const getProposicoes = (id: number, o?: OpcoesDaLista) => rota<Lista<ItemProposicao>>(id, '/proposicoes', o)
export const getRelatorias = (id: number, o?: OpcoesDaLista) => rota<Lista<ItemRelatoria>>(id, '/relatorias', o)
export const getVotacoes = (id: number, o?: OpcoesDaLista) => rota<RespostaVotacoes>(id, '/votacoes', o)
export const getComissoes = (id: number, o?: OpcoesDaLista) => rota<Lista<ItemComissao>>(id, '/comissoes', o)
export const getFiscalizacao = (id: number, o?: OpcoesDaLista) => rota<Lista<ItemFiscalizacao>>(id, '/fiscalizacao', o)
export const getDiscursos = (id: number, o?: OpcoesDaLista) => rota<Lista<ItemDiscurso>>(id, '/discursos', o)
export const getDespesas = (id: number, o?: OpcoesDaLista) => rota<RespostaDespesas>(id, '/despesas', o)
