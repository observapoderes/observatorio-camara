// Prêmio da legislatura: o que as páginas /premiacao/ e /premiacao/verificar/ fazem com o contrato da API.
// As regras são da API (apps/api/src/premio); aqui só há leitura, formato e a mesma normalização de código.
import { apiFetch } from './api'
import { API_URL, INDICE } from './config'
import { caminhoDeputado, textoPosicao } from './deputado'
import { DIMENSOES } from './dimensoes'
import { dataDoInstante } from './formato'
import { caminhoArquivoDeputado, legislaturaAnterior, type RespostaLegislatura } from './legislatura'
import type { CategoriaPremio, CertificadoRevogado, Premiado, RespostaCertificado, RespostaPremio } from './types'

export const CAMINHO_PREMIO = '/premiacao/'
export const CAMINHO_VERIFICAR = '/premiacao/verificar/'

/** Categorias do prêmio: o país, 5 regiões, 27 estados (com o Distrito Federal) e 5 dimensões. */
export const TOTAL_CATEGORIAS = 38

/** Data oficial do prêmio: 30 de novembro do quarto ano da legislatura (na 57ª, 30/11/2026). A apuração vai até esse dia, inclusive. */
export const dataOficialDoPremio = (l: { inicio: string }): string => `${Number(l.inicio.slice(0, 4)) + 3}-11-30`

/** "30/11": dia e mês de uma data, para a marca de quem estava fora do exercício na data oficial. */
export const diaEMes = (iso: string): string => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`

/**
 * O código como a pessoa digitou, na forma do certificado (`OC57-XXXXXXXX`): caixa, espaços e hífens não importam;
 * O vale 0; I e L valem 1. Nulo se não for código. É a regra da API, repetida para o erro de digitação aparecer sem consulta.
 */
export function normalizarCodigo(bruto: string): string | null {
  const m = /^[O0]C(\d{2})([0-9A-Z]{8})$/.exec(bruto.toUpperCase().replace(/[^0-9A-Z]/g, ''))
  if (!m) return null
  const sorteado = m[2].replace(/O/g, '0').replace(/[IL]/g, '1')
  return sorteado.includes('U') ? null : `OC${m[1]}-${sorteado}`
}

/** Aceita também o endereço inteiro que o QR do certificado traz (`…/premiacao/verificar/?codigo=OC57-…`). */
export function lerCodigo(texto: string): string | null {
  const noEndereco = /[?&]codigo=([^&#\s]+)/i.exec(texto)?.[1]
  return normalizarCodigo(noEndereco ? noEndereco.replace(/%2D/gi, '-') : texto)
}

/** Legislatura de um código já normalizado: `OC57-…` é da 57ª. */
export const legislaturaDoCodigo = (codigo: string): number => Number(codigo.slice(2, 4))

export interface GruposDoPremio {
  geral: CategoriaPremio | null
  regioes: CategoriaPremio[]
  estados: CategoriaPremio[]
  dimensoes: CategoriaPremio[]
}

/** As categorias pelos quatro eixos, na ordem em que a API as manda. */
export function agrupar(categorias: CategoriaPremio[]): GruposDoPremio {
  const doEixo = (eixo: CategoriaPremio['eixo']) => categorias.filter((c) => c.eixo === eixo)
  return { geral: doEixo('geral')[0] ?? null, regioes: doEixo('regiao'), estados: doEixo('estado'), dimensoes: doEixo('dimensao') }
}

/**
 * O que é o `valor` de uma categoria: a nota do índice ou a nota de uma dimensão. Na dimensão vale o nome dela no
 * índice, não o título da categoria: o prêmio "Menor uso da cota" mostra a nota em uso da cota.
 */
export function rotuloDoValor(c: Pick<CategoriaPremio, 'id' | 'titulo'>): string {
  if (!c.id.startsWith('dimensao-')) return `Nota do ${INDICE}`
  const dimensao = DIMENSOES.find((d) => `dimensao-${d.chave}` === c.id)
  return `Nota em ${(dimensao?.nome ?? c.titulo).toLowerCase()}`
}

/** "12º de 505, entre 8º e 21º": a posição geral de um premiado nunca sai sem o total de concorrentes e sem a faixa. */
export function posicaoGeral(p: Pick<Premiado, 'posicaoGeral' | 'faixa' | 'meses'>, concorrentes: number): string {
  const texto = textoPosicao({ posicao: p.posicaoGeral, faixa: p.faixa, meses: p.meses }, concorrentes, null)
  return p.faixa ? texto : `${texto}, faixa não calculada`
}

/** "v1" vira "Versão 1": a página diz a versão da metodologia por extenso. O que não tem essa forma sai como veio. */
export const versaoPorExtenso = (metodologia: string): string => metodologia.replace(/^v(\d+(?:\.\d+)*)$/i, 'Versão $1')

/** Endereço da conferência com o código já preenchido, como o que o QR do certificado abre. */
export const caminhoDaConferencia = (codigo: string): string => `${CAMINHO_VERIFICAR}?codigo=${encodeURIComponent(codigo)}`

/**
 * O certificado revogado de um lugar da categoria, ou nulo. A revogação não refaz o resultado: o pódio continua o da apuração
 * e o lugar leva a marca. Resposta sem `revogados` vale como sem revogação, e revogação sem `lugar` é do primeiro (API
 * anterior aos campos).
 */
export function revogacaoDaCategoria(revogados: CertificadoRevogado[] | undefined, categoriaId: string, lugar = 1): CertificadoRevogado | null {
  return revogados?.find((r) => r.categoria === categoriaId && (r.lugar ?? 1) === lugar) ?? null
}

/** "Certificado revogado em 05/01/2027. Motivo: …": a marca em texto, com a data de Brasília e o motivo público. */
export function textoDaRevogacao(r: Pick<CertificadoRevogado, 'revogadoEm' | 'motivo'>): string {
  const motivo = r.motivo.trim()
  const comPonto = /[.!?]$/.test(motivo) ? motivo : `${motivo}.`
  return `Certificado revogado em ${dataDoInstante(r.revogadoEm)}. Motivo: ${motivo ? comPonto : 'não informado.'}`
}

/** "505 concorrentes", "1 concorrente". */
export interface LinhaPartido {
  partido: string
  /** Deputados em primeiro lugar do partido, cada um contado uma vez. */
  premiados: number
  /** Categorias em que o primeiro lugar é do partido. */
  categorias: number
}

const SEM_PARTIDO = /^(s\.?\/?\s?part\.?(ido)?|sem partido)$/i

/** Primeiros lugares por partido, do que tem mais premiados para o que tem menos. */
export function distribuicaoPartidaria(categorias: Pick<CategoriaPremio, 'podio'>[]): LinhaPartido[] {
  const porPartido = new Map<string, { deputados: Set<number>; categorias: number }>()
  for (const primeiro of categorias.flatMap((c) => c.podio.filter((p) => p.lugar === 1))) {
    const bruto = primeiro.partido?.trim() ?? ''
    const partido = !bruto || SEM_PARTIDO.test(bruto) ? 'Sem partido' : bruto
    const linha = porPartido.get(partido) ?? { deputados: new Set<number>(), categorias: 0 }
    linha.deputados.add(primeiro.deputadoId)
    linha.categorias += 1
    porPartido.set(partido, linha)
  }
  return [...porPartido]
    .map(([partido, l]) => ({ partido, premiados: l.deputados.size, categorias: l.categorias }))
    .sort((a, b) => b.premiados - a.premiados || b.categorias - a.categorias || a.partido.localeCompare(b.partido, 'pt-BR'))
}

/** Planilha com a nota de cada deputado avaliado na conta do prêmio. */
export const urlDaPlanilha = (legislatura: number): string => `${API_URL}/api/premio.csv?legislatura=${legislatura}`

export const textoConcorrentes = (n: number): string => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'concorrente' : 'concorrentes'}`

type Legislaturas = Pick<RespostaLegislatura, 'corrente' | 'arquivadas'>

/** Perfil do premiado: o da legislatura do build ou, em edição de legislatura arquivada, o do arquivo. Nulo se este build não tem a página. */
export function caminhoDoPremiado(deputadoId: number, legislatura: number, l: Legislaturas): string | null {
  if (legislatura === l.corrente.numero) return caminhoDeputado(deputadoId)
  return l.arquivadas.some((a) => a.numero === legislatura) ? caminhoArquivoDeputado(legislatura, deputadoId) : null
}

/** Onde procurar o resultado: a legislatura do build e, se ela ainda não tem prêmio, a anterior. O resultado de uma não some na troca. */
export function legislaturasDoPremio(l: Legislaturas): number[] {
  const anterior = legislaturaAnterior(l)
  return [l.corrente.numero, ...(anterior ? [anterior.numero] : [])]
}

const naoExiste = (erro: unknown): boolean => (erro as { status?: number } | null)?.status === 404

/**
 * Resultado divulgado da primeira legislatura da lista que tiver um. Nulo: nenhuma tem (a API responde 404 enquanto
 * o resultado não é divulgado). Falha de rede ou do servidor não é "não divulgado": sobe como erro.
 */
export async function getPremio(legislaturas: number[]): Promise<RespostaPremio | null> {
  for (const n of legislaturas) {
    try {
      const r = await apiFetch<RespostaPremio>(`/api/premio?legislatura=${n}`)
      if (!Array.isArray(r?.categorias) || !r.populacao || !r.periodo) throw new Error('resposta do prêmio fora do contrato')
      return r
    } catch (erro) {
      if (!naoExiste(erro)) throw erro
    }
  }
  return null
}

/** Certificado de um código já normalizado. Nulo: nenhum certificado divulgado tem o código (404). Outra falha sobe como erro. */
export async function getCertificado(codigo: string): Promise<RespostaCertificado | null> {
  try {
    return await apiFetch<RespostaCertificado>(`/api/premio/certificado/${encodeURIComponent(codigo)}`)
  } catch (erro) {
    if (naoExiste(erro)) return null
    throw erro
  }
}
