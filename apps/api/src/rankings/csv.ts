/** Planilha do ranking: um deputado por linha, para abrir direto no Excel em português. */
import type { Avaliacao, Dimensao } from '../contrato'

interface Contexto { calculadoEm: string; dadosAte: string; metodologia: string; legislatura: number }
type Celula = string | number | boolean | null | undefined

const nota = (d: Dimensao) => (a: Avaliacao): Celula => a.dimensoes?.[d]
/** Colunas na ordem do arquivo. A descrição de cada uma está na página de dados do site (apps/web/src/lib/dados.ts); um teste confere que as listas são iguais. */
export const COLUNAS: { chave: string; valor: (a: Avaliacao, c: Contexto) => Celula }[] = [
  { chave: 'posicao', valor: (a) => a.posicao },
  { chave: 'posicao_melhor', valor: (a) => a.faixa?.[0] },
  { chave: 'posicao_pior', valor: (a) => a.faixa?.[1] },
  { chave: 'nome', valor: (a) => a.nome },
  { chave: 'partido', valor: (a) => a.partido },
  { chave: 'uf', valor: (a) => a.uf },
  { chave: 'codigo', valor: (a) => a.deputadoId },
  { chave: 'nota', valor: (a) => a.nota },
  { chave: 'nota_produtividade', valor: nota('produtividade') },
  { chave: 'nota_efetividade', valor: nota('efetividade') },
  { chave: 'nota_participacao', valor: nota('participacao') },
  { chave: 'nota_fiscalizacao', valor: nota('fiscalizacao') },
  { chave: 'nota_cota', valor: nota('cota') },
  { chave: 'condicao', valor: (a) => a.condicao },
  { chave: 'em_exercicio', valor: (a) => a.emExercicio },
  { chave: 'primeiro_dia', valor: (a) => a.primeiroDia },
  { chave: 'ultimo_dia', valor: (a) => a.ultimoDia },
  { chave: 'meses_exercicio', valor: (a) => a.meses },
  { chave: 'proposicoes', valor: (a) => a.proposicoes },
  { chave: 'aprovadas', valor: (a) => a.aprovadas },
  { chave: 'normas', valor: (a) => a.normas },
  { chave: 'relatorias', valor: (a) => a.relatorias },
  { chave: 'presenca_pct', valor: (a) => a.presenca },
  { chave: 'votacoes_pct', valor: (a) => a.votacoes },
  { chave: 'comissoes_pct', valor: (a) => a.comissoes },
  { chave: 'fiscalizacao', valor: (a) => a.fiscalizacao },
  { chave: 'cota_uso_pct', valor: (a) => a.cotaUso },
  { chave: 'cota_gasto_reais', valor: (a) => a.cotaGasto },
  { chave: 'discursos', valor: (a) => a.discursos },
  { chave: 'dados_ate', valor: (_a, c) => c.dadosAte },
  { chave: 'calculado_em', valor: (_a, c) => c.calculadoEm },
  { chave: 'metodologia', valor: (_a, c) => c.metodologia },
]

/** Texto que a planilha tomaria por fórmula ganha um apóstrofo na frente. */
export const protegerFormula = (t: string): string => (/^[=+\-@\t\r]/.test(t) ? `'${t}` : t)

function celula(v: Celula): string {
  if (v === null || v === undefined) return ''
  if (typeof v === 'boolean') return v ? 'sim' : 'nao'
  const t = typeof v === 'number' ? String(v).replace('.', ',') : protegerFormula(v)
  return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}

/** UTF-8 com BOM, separador `;` e vírgula decimal. Quem tem posição vem primeiro, na ordem dela. */
export function montarCsv(linhas: Avaliacao[], c: Contexto): string {
  const ordem = [...linhas].sort((a, b) => (a.posicao ?? Infinity) - (b.posicao ?? Infinity) || a.nome.localeCompare(b.nome, 'pt-BR'))
  return `\uFEFF${[COLUNAS.map((x) => x.chave).join(';'), ...ordem.map((a) => COLUNAS.map((x) => celula(x.valor(a, c))).join(';'))].join('\r\n')}\r\n`
}
