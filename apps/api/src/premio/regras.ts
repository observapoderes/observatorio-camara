/**
 * Regras do prêmio: das linhas do ranking calculado na data oficial às 38 categorias. Função pura.
 * A ordem do prêmio é a do índice: geral, região e estado usam a `posicao` pronta e não a refazem.
 */
import { DIMENSOES } from '../calculo/indice'
import { CONFIG } from '../config'
import type { Avaliacao, CategoriaPremio, Dimensao, Premiado } from '../contrato'

/** Lugares do pódio. O primeiro recebe o prêmio; no Grande Prêmio, o segundo e o terceiro também recebem certificado. */
export const LUGARES = 3

/** Regiões na ordem em que o prêmio as mostra. Cada estado leva a preposição do nome, para a descrição sair em português. */
export const REGIOES: readonly { sigla: string; nome: string; estados: readonly (readonly [uf: string, de: string, nome: string])[] }[] = [
  { sigla: 'N', nome: 'Norte', estados: [
    ['AC', 'do', 'Acre'], ['AP', 'do', 'Amapá'], ['AM', 'do', 'Amazonas'], ['PA', 'do', 'Pará'], ['RO', 'de', 'Rondônia'], ['RR', 'de', 'Roraima'], ['TO', 'do', 'Tocantins'],
  ] },
  { sigla: 'NE', nome: 'Nordeste', estados: [
    ['AL', 'de', 'Alagoas'], ['BA', 'da', 'Bahia'], ['CE', 'do', 'Ceará'], ['MA', 'do', 'Maranhão'], ['PB', 'da', 'Paraíba'], ['PE', 'de', 'Pernambuco'],
    ['PI', 'do', 'Piauí'], ['RN', 'do', 'Rio Grande do Norte'], ['SE', 'de', 'Sergipe'],
  ] },
  { sigla: 'CO', nome: 'Centro-Oeste', estados: [
    ['DF', 'do', 'Distrito Federal'], ['GO', 'de', 'Goiás'], ['MT', 'de', 'Mato Grosso'], ['MS', 'de', 'Mato Grosso do Sul'],
  ] },
  { sigla: 'SE', nome: 'Sudeste', estados: [['ES', 'do', 'Espírito Santo'], ['MG', 'de', 'Minas Gerais'], ['RJ', 'do', 'Rio de Janeiro'], ['SP', 'de', 'São Paulo']] },
  { sigla: 'S', nome: 'Sul', estados: [['PR', 'do', 'Paraná'], ['RS', 'do', 'Rio Grande do Sul'], ['SC', 'de', 'Santa Catarina']] },
]
const UFS = new Set(REGIOES.flatMap((r) => r.estados.map(([uf]) => uf)))

/** O certificado imprime só o título: o da cota diz o sentido da nota, para o primeiro lugar não se ler como o de quem mais gastou. */
const TEXTO_DIMENSAO: Record<Dimensao, { titulo: string; descricao: string }> = {
  produtividade: { titulo: 'Produtividade', descricao: 'Maior nota em proposições apresentadas e relatorias, pelo tempo de exercício.' },
  efetividade: { titulo: 'Efetividade', descricao: 'Maior nota em avanço na tramitação das propostas de que o deputado é o primeiro autor.' },
  participacao: { titulo: 'Participação', descricao: 'Maior nota em presença nos dias de sessão, nas votações nominais e nas reuniões de comissão.' },
  fiscalizacao: { titulo: 'Fiscalização', descricao: 'Maior nota no uso dos instrumentos de fiscalização, pelo tempo de exercício.' },
  cota: { titulo: 'Menor uso da cota', descricao: 'Maior nota na dimensão da cota parlamentar: menor gasto diante do limite do estado.' },
}

/** Quem concorre: a linha com posição, que sempre traz nota e dimensões. */
type Concorrente = Avaliacao & { posicao: number; nota: number; dimensoes: Record<Dimensao, number> }
const concorre = (l: Avaliacao): l is Concorrente => {
  if (l.posicao === null) return false
  if (l.nota === null || l.dimensoes === null) throw new Error(`deputado ${l.deputadoId} tem posição sem nota: ranking inválido`)
  if (!UFS.has(l.uf)) throw new Error(`deputado ${l.deputadoId} com UF desconhecida: "${l.uf}"`)
  return true
}

/** As 38 categorias: geral, regiões, estados (na ordem das regiões) e dimensões. Categoria sem concorrente sai com pódio vazio. */
export function apurar(linhas: Avaliacao[]): CategoriaPremio[] {
  const todos = linhas.filter(concorre).sort((a, b) => a.posicao - b.posicao)

  const categoria = (c: Pick<CategoriaPremio, 'id' | 'eixo' | 'titulo' | 'descricao' | 'recorte'>, quem: Concorrente[], valor: (l: Concorrente) => number = (l) => l.nota): CategoriaPremio => ({
    ...c,
    concorrentes: quem.length,
    podio: quem.slice(0, LUGARES).map((l, i): Premiado => ({
      lugar: i + 1, deputadoId: l.deputadoId, nome: l.nome, partido: l.partido, uf: l.uf, fotoUrl: l.fotoUrl, emExercicio: l.emExercicio,
      meses: l.meses, nota: l.nota, posicaoGeral: l.posicao, faixa: l.faixa, valor: valor(l),
    })),
  })
  const maior = `Maior nota do ${CONFIG.indiceSigla} entre os concorrentes`

  return [
    categoria({ id: 'geral', eixo: 'geral', titulo: 'Grande Prêmio', descricao: `${maior} de todo o país.`, recorte: null }, todos),
    ...REGIOES.map((r) => {
      const ufs = new Set(r.estados.map(([uf]) => uf))
      return categoria(
        { id: `regiao-${r.sigla.toLowerCase()}`, eixo: 'regiao', titulo: `Destaque ${r.nome}`, descricao: `${maior} da Região ${r.nome}.`, recorte: r.sigla },
        todos.filter((l) => ufs.has(l.uf)),
      )
    }),
    ...REGIOES.flatMap((r) => r.estados).map(([uf, de, nome]) => categoria(
      { id: `estado-${uf.toLowerCase()}`, eixo: 'estado', titulo: `Destaque ${nome}`, descricao: `${maior} ${de} ${nome}.`, recorte: uf },
      todos.filter((l) => l.uf === uf),
    )),
    // Vale a nota da dimensão. No empate, vale a posição geral.
    ...DIMENSOES.map((d) => categoria(
      { id: `dimensao-${d}`, eixo: 'dimensao', ...TEXTO_DIMENSAO[d], recorte: d },
      [...todos].sort((a, b) => b.dimensoes[d] - a.dimensoes[d] || a.posicao - b.posicao),
      (l) => l.dimensoes[d],
    )),
  ]
}
