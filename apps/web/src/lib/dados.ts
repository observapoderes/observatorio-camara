/**
 * Dicionário das colunas de /api/ranking.csv, na ordem do arquivo, lido pela página /dados/.
 * Segue os campos de `Avaliacao` (types.ts). Use `colunasDados` para a legislatura e a fase em vigor.
 */
import { DIMENSOES } from './dimensoes'
import { INDICE } from './config'
import type { Fase } from './types'

export type TipoColuna = 'número' | 'texto' | 'sim ou nao' | 'data' | 'data e hora'

export interface ColunaDados {
  chave: string
  tipo: TipoColuna
  descricao: string
}

/** Legislatura e fase a que a planilha se refere; as descrições que dependem delas derivam daqui. */
export interface ContextoDados {
  legislatura: number
  fase: Fase
  /** Meses de exercício que dão posição (régua vigente); nulo na fase de registros. */
  mesesMinPosicao: number | null
}

const c = (chave: string, tipo: TipoColuna, descricao: string): ColunaDados => ({ chave, tipo, descricao })

export function colunasDados(d: ContextoDados): ColunaDados[] {
  const rotulo = `${d.legislatura}ª Legislatura`
  const vazia = d.fase === 'registros' ? `; vazia nos primeiros 6 meses da ${rotulo}` : ''
  return [
    c('posicao', 'número', d.mesesMinPosicao === null ? `Posição entre os deputados; vazia nos primeiros 6 meses da ${rotulo}.` : `Posição entre os deputados com ao menos ${d.mesesMinPosicao} meses de exercício na ${rotulo}; vazio para os demais.`),
    c('posicao_melhor', 'número', 'Melhor posição da faixa onde o deputado cai em 90% das simulações.'),
    c('posicao_pior', 'número', 'Pior posição da mesma faixa.'),
    c('nome', 'texto', 'Nome parlamentar.'),
    c('partido', 'texto', 'Sigla do partido.'),
    c('uf', 'texto', 'Estado que o deputado representa.'),
    c('codigo', 'número', 'Código do deputado na Câmara dos Deputados.'),
    c('nota', 'número', `Nota do ${INDICE}, de 0 a 100${vazia}.`),
    ...DIMENSOES.map((x) => c(`nota_${x.chave}`, 'número', `Dimensão ${x.nome}, de 0 a 100, peso ${x.peso}%${vazia}.`)),
    c('condicao', 'texto', 'Titular, Suplente ou Efetivado, no último exercício.'),
    c('em_exercicio', 'sim ou nao', 'sim se ainda exerce o mandato.'),
    c('primeiro_dia', 'data', 'Primeiro dia de exercício na legislatura (AAAA-MM-DD).'),
    c('ultimo_dia', 'data', 'Último dia de exercício; vazio para quem segue no cargo.'),
    c('meses_exercicio', 'número', `Meses de exercício na ${rotulo}.`),
    c('proposicoes', 'número', 'Proposições apresentadas, com coautorias.'),
    c('aprovadas', 'número', 'Aprovadas pela Câmara ou transformadas em norma, entre as que assina como primeiro autor.'),
    c('normas', 'número', 'Transformadas em norma, entre as que assina como primeiro autor.'),
    c('relatorias', 'número', 'Relatorias exercidas.'),
    c('presenca_pct', 'número', 'Presença nos dias de sessão, em %.'),
    c('votacoes_pct', 'número', 'Votações nominais com registro do deputado, em %.'),
    c('comissoes_pct', 'número', 'Presença nas reuniões de comissão, em %.'),
    c('fiscalizacao', 'número', 'Instrumentos de fiscalização usados.'),
    c('cota_uso_pct', 'número', 'Gasto da cota sobre o limite do estado no período, em %; pode passar de 100.'),
    c('cota_gasto_reais', 'número', 'Gasto da cota parlamentar no período, em reais.'),
    c('discursos', 'número', 'Discursos; informação, fora da nota.'),
    c('dados_ate', 'data', 'Último dia coberto pelos dados.'),
    c('calculado_em', 'data e hora', 'Data e hora (UTC) do cálculo do ranking.'),
    c('metodologia', 'texto', `Versão da metodologia do ${INDICE}.`),
  ]
}

export const COLUNAS_DADOS: ColunaDados[] = colunasDados({ legislatura: 57, fase: 'plena', mesesMinPosicao: 24 })
