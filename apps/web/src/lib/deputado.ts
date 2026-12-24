// Regras da página do deputado e da comparação: texto da situação, posição, citação, endereço de Comparar.
// Funções puras, sem React, com teste em deputado.test.ts.
import { dataCurta, dataDoInstante, inteiro, nota as formatarNota } from './formato'
import { EMAIL as EMAIL_CORRECOES, INDICE_NOME, NOME, SITE } from './config'
import { fraseSemPosicao } from './legislatura'
import type { Avaliacao } from './types'

export { SITE, EMAIL as EMAIL_CORRECOES } from './config'

export const caminhoDeputado = (id: string | number): string => `/deputado/${id}/`
/** Endereço da página do deputado no arquivo de uma legislatura. */
export const urlArquivoDeputado = (numero: number, id: string | number): string => `${SITE}/legislatura/${numero}/deputado/${id}/`
export const urlDeputado = (id: string | number): string => `${SITE}${caminhoDeputado(id)}`

const meses = (n: number) => `${n.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} ${n < 2 ? 'mês' : 'meses'}`

/**
 * Situação do deputado, sem inventar intervalo: os meses somam só os períodos de exercício (quem teve
 * várias passagens ou voltou de licença não exerceu o tempo todo entre duas datas).
 */
export function textoSituacao(s: Pick<Avaliacao, 'emExercicio' | 'ultimoDia' | 'meses'>, noArquivo = false): string {
  const tempo = `${meses(s.meses)} de exercício na legislatura. `
  // Página de legislatura encerrada: "hoje" seria falso. A API marca em exercício quem estava no último dia.
  if (s.emExercicio) return `${tempo}${noArquivo ? 'Em exercício até o fim da legislatura.' : 'Em exercício hoje.'}`
  const fim = dataCurta(s.ultimoDia)
  return fim ? `${tempo}Último dia: ${fim}.` : `${tempo}Fora de exercício.`
}

/** O deputado tem nota? Na fase de registros a API manda `nota` nulo. */
export const temNota = (s: Pick<Avaliacao, 'nota'>): boolean => typeof s.nota === 'number'

/**
 * "12º de 506, entre 8º e 21º": a posição nunca sai sem o total e sem a faixa das simulações.
 * Sem posição, o motivo (a régua de meses) ou, cumprida a régua, o aviso de que falta o cálculo.
 */
export function textoPosicao(s: Pick<Avaliacao, 'posicao' | 'faixa' | 'meses'>, comPosicao: number, mesesMinPosicao: number | null): string {
  if (typeof s.posicao === 'number') {
    const base = `${s.posicao}º de ${inteiro(comPosicao)}`
    if (!s.faixa) return base
    const [de, ate] = s.faixa
    return de === ate ? `${base}, faixa: só ${de}º` : `${base}, entre ${de}º e ${ate}º`
  }
  if (mesesMinPosicao === null) return 'Sem posição nesta fase da legislatura.'
  return s.meses < mesesMinPosicao ? fraseSemPosicao(mesesMinPosicao) : 'Sem posição: indisponível no último cálculo.'
}

/** A posição em poucas letras, para lista: o motivo fica na legenda da lista. */
export const posicaoCurta = (s: Pick<Avaliacao, 'posicao' | 'faixa' | 'meses'>, comPosicao: number): string =>
  typeof s.posicao === 'number' ? textoPosicao(s, comPosicao, null) : 'sem posição'

type Citavel = Pick<Avaliacao, 'nome' | 'partido' | 'uf' | 'nota' | 'posicao' | 'faixa' | 'meses' | 'deputadoId'>

/** Texto da citação: nome, nota, posição com faixa, data dos dados e link. */
export function montarCitacao(s: Citavel, comPosicao: number, dadosAte: string | null | undefined, mesesMinPosicao: number | null, url?: string): string {
  const quem = `${s.nome} (${s.partido}, ${s.uf})`
  const posicao = typeof s.posicao === 'number' ? `, ${textoPosicao(s, comPosicao, mesesMinPosicao)}` : ''
  const base = temNota(s) ? `${quem}: nota ${formatarNota(s.nota)} de 100 no ${INDICE_NOME}${posicao}.` : `${quem}: ainda sem nota no ${INDICE_NOME}.`
  return `${base} ${NOME}${dadosAte ? `, dados até ${dataCurta(dadosAte)}` : ''}. ${url ?? urlDeputado(s.deputadoId)}`
}

/** Link `mailto:` para contestar um dado, com assunto e corpo já preenchidos. */
export function linkContestacao(s: Pick<Avaliacao, 'nome' | 'deputadoId'>, calculadoEm: string | null | undefined, url?: string): string {
  const data = dataDoInstante(calculadoEm)
  const assunto = `Contestação de dado: ${s.nome} (código ${s.deputadoId})`
  const corpo = [
    `Página: ${url ?? urlDeputado(s.deputadoId)}`,
    data ? `Ranking de: ${data}` : '',
    '',
    'Dado que parece errado:',
    '',
    'O que deveria constar:',
    '',
    'Fonte oficial (endereço do registro na Câmara dos Deputados):',
    '',
  ].join('\n')
  return `mailto:${EMAIL_CORRECOES}?subject=${encodeURIComponent(assunto)}&body=${encodeURIComponent(corpo)}`
}

/** Quantos deputados a página Comparar aceita. */
export const MAX_COMPARAR = 3

/** Lê `?s=10,20,30`: só códigos numéricos, sem repetição, até o limite. */
export function lerSelecao(busca: string): number[] {
  const bruto = new URLSearchParams(busca).get('s') ?? ''
  const ids: number[] = []
  for (const c of bruto.split(',')) {
    const cod = c.trim()
    if (/^\d{1,8}$/.test(cod) && !ids.includes(Number(cod))) ids.push(Number(cod))
  }
  return ids.slice(0, MAX_COMPARAR)
}

/** Monta a busca do endereço: `?s=10,20`, ou vazio sem ninguém escolhido. */
export const montarSelecao = (ids: number[]): string => (ids.length ? `?s=${ids.slice(0, MAX_COMPARAR).join(',')}` : '')

/** Abas do perfil. A primeira é a que abre sem `?aba=`. */
export const ABAS_PERFIL = [
  { id: 'proposicoes', rotulo: 'Proposições' },
  { id: 'relatorias', rotulo: 'Relatorias' },
  { id: 'votacoes', rotulo: 'Votações' },
  { id: 'comissoes', rotulo: 'Comissões' },
  { id: 'fiscalizacao', rotulo: 'Fiscalização' },
  { id: 'cota', rotulo: 'Cota' },
  { id: 'tribuna', rotulo: 'Tribuna' },
  { id: 'mandato', rotulo: 'Dados do mandato' },
] as const

export type IdAba = (typeof ABAS_PERFIL)[number]['id']

const abaPedida = (busca: string): IdAba | undefined => {
  const v = new URLSearchParams(busca).get('aba')
  return ABAS_PERFIL.find((a) => a.id === v)?.id
}

/** Lê `?aba=`. Sem valor válido, abre Proposições. */
export const lerAba = (busca: string): IdAba => abaPedida(busca) ?? 'proposicoes'

/** O endereço pede uma aba que existe? Só nesse caso a página desce até os registros. */
export const temAba = (busca: string): boolean => abaPedida(busca) !== undefined

export const tituloDaPagina = (s: Pick<Avaliacao, 'nome' | 'partido' | 'uf' | 'nota'>): string => `${s.nome} (${s.partido}-${s.uf}): ${temNota(s) ? 'nota, votos e gastos' : 'votos, proposições e gastos'}`

export function descricaoDaPagina(s: Avaliacao, comPosicao: number, dadosAte: string | null | undefined, mesesMinPosicao: number | null): string {
  const situ = s.emExercicio ? 'em exercício' : s.ultimoDia ? `deixou o exercício em ${dataCurta(s.ultimoDia)}` : 'fora de exercício'
  const fim = 'Proposições, votações, comissões e gastos com dados oficiais da Câmara dos Deputados.'
  if (!temNota(s)) return `${s.nome} (${s.partido}, ${s.uf}), ${situ}. Ainda sem nota nesta legislatura. ${fim}`
  const posicao = typeof s.posicao === 'number' ? `, ${textoPosicao(s, comPosicao, mesesMinPosicao)}` : ''
  return `${s.nome} (${s.partido}, ${s.uf}), ${situ}. Nota ${formatarNota(s.nota)} de 100${posicao}${dadosAte ? `, dados até ${dataCurta(dadosAte)}` : ''}. ${fim}`
}
