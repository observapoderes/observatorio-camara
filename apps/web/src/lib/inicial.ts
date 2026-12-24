// Regras da página inicial: filtros, busca, ordem, agrupamento e endereço.
// Funções puras, sem React, com teste em inicial.test.ts.
import { NOME_UF } from './ufs'
import { semAcento } from './formato'
import { DIMENSOES } from './dimensoes'
import type { Avaliacao, Dimensao } from './types'

export type Situacao = 'exercicio' | 'fora' | 'todos'

export const SITUACOES: { id: Situacao; rotulo: string }[] = [
  { id: 'exercicio', rotulo: 'Em exercício' },
  { id: 'fora', rotulo: 'Fora de exercício' },
  { id: 'todos', rotulo: 'Todos' },
]

export type ChaveOrdem = 'nota' | 'nome' | 'partido' | 'uf' | Dimensao
export type Sentido = 'asc' | 'desc'

export interface Filtros {
  uf: string
  ver: Situacao
  partido: string
  q: string
  ordenar: ChaveOrdem
  sentido: Sentido
}

export const FILTROS_INICIAIS: Filtros = { uf: '', ver: 'exercicio', partido: '', q: '', ordenar: 'nota', sentido: 'desc' }

/** Quantos nomes a lista mostra de cada vez. */
export const POR_VEZ = 50

const CHAVES_ORDEM: ChaveOrdem[] = ['nota', 'nome', 'partido', 'uf', ...DIMENSOES.map((d) => d.chave)]

export const ORDENS: { valor: `${ChaveOrdem}:${Sentido}`; rotulo: string }[] = [
  { valor: 'nota:desc', rotulo: 'Maior nota' },
  { valor: 'nota:asc', rotulo: 'Menor nota' },
  { valor: 'nome:asc', rotulo: 'Nome, de A a Z' },
  { valor: 'partido:asc', rotulo: 'Partido' },
  { valor: 'uf:asc', rotulo: 'Estado' },
  ...DIMENSOES.map((d) => ({ valor: `${d.chave}:desc` as const, rotulo: `Nota em ${d.nome.toLowerCase()}` })),
]

/** Lê `?uf=SP&ver=todos&q=ana` e ignora o que não reconhece. */
export function lerEndereco(busca: string, padrao: Filtros = FILTROS_INICIAIS): Filtros {
  const p = new URLSearchParams(busca)
  const uf = (p.get('uf') ?? '').toUpperCase()
  const ver = p.get('ver') as Situacao | null
  const pedida = p.get('ordenar') as ChaveOrdem | null
  const ordenar = pedida && CHAVES_ORDEM.includes(pedida) ? pedida : null
  const sentido = p.get('sentido')
  return {
    uf: NOME_UF[uf] ? uf : '',
    ver: SITUACOES.some((r) => r.id === ver) ? (ver as Situacao) : padrao.ver,
    partido: (p.get('partido') ?? '').slice(0, 20),
    q: (p.get('q') ?? '').slice(0, 60),
    ordenar: ordenar ?? padrao.ordenar,
    sentido: sentido === 'asc' || sentido === 'desc' ? sentido : ordenar && ordenar !== 'nota' ? 'asc' : padrao.sentido,
  }
}

/** Monta a busca do endereço só com o que difere do padrão. Vazio quando tudo é padrão. */
export function montarEndereco(f: Filtros, padrao: Filtros = FILTROS_INICIAIS): string {
  const p = new URLSearchParams()
  if (f.uf) p.set('uf', f.uf)
  if (f.ver !== padrao.ver) p.set('ver', f.ver)
  if (f.partido) p.set('partido', f.partido)
  if (f.q) p.set('q', f.q)
  if (f.ordenar !== padrao.ordenar || f.sentido !== padrao.sentido) {
    p.set('ordenar', f.ordenar)
    p.set('sentido', f.sentido)
  }
  const s = p.toString()
  return s ? `?${s}` : ''
}

export const naSituacao = (s: Pick<Avaliacao, 'emExercicio'>, ver: Situacao): boolean => ver === 'todos' || s.emExercicio === (ver === 'exercicio')

const valor = (s: Avaliacao, chave: ChaveOrdem): string | number | null =>
  chave === 'nota' || chave === 'nome' || chave === 'partido' || chave === 'uf' ? s[chave] : (s.dimensoes?.[chave] ?? null)

export function ordenar(lista: Avaliacao[], chave: ChaveOrdem, sentido: Sentido): Avaliacao[] {
  const k = sentido === 'asc' ? 1 : -1
  return lista.slice().sort((a, b) => {
    const x = valor(a, chave)
    const y = valor(b, chave)
    // Nulo (sem nota) vai para o fim, nos dois sentidos.
    if ((x === null) !== (y === null)) return x === null ? 1 : -1
    const c = x === null ? 0 : typeof x === 'string' ? x.localeCompare(y as string, 'pt-BR') : x - (y as number)
    return c * k || (b.nota ?? 0) - (a.nota ?? 0) || a.nome.localeCompare(b.nome, 'pt-BR')
  })
}

/** Busca sem acento pelo nome: cada palavra digitada precisa abrir alguma palavra do nome. */
export function buscar<T extends Pick<Avaliacao, 'nome' | 'partido' | 'uf'>>(lista: T[], termo: string): T[] {
  const palavras = semAcento(termo).split(/\s+/).filter(Boolean)
  if (!palavras.length) return []
  return lista.filter((s) => {
    const alvo = semAcento(`${s.nome} ${s.partido} ${s.uf}`).split(/[\s-]+/)
    return palavras.every((p) => alvo.some((a) => a.startsWith(p)))
  })
}

/** Filtros e ordem, nessa ordem. */
export function listar(todos: Avaliacao[], f: Filtros): Avaliacao[] {
  const filtrados = todos.filter((s) => naSituacao(s, f.ver) && (!f.uf || s.uf === f.uf) && (!f.partido || s.partido === f.partido))
  return ordenar(f.q.trim() ? buscar(filtrados, f.q) : filtrados, f.ordenar, f.sentido)
}

/** Os que estão em exercício, por UF. */
export function porUf(todos: Avaliacao[]): Map<string, Avaliacao[]> {
  const m = new Map<string, Avaliacao[]>()
  for (const s of todos) {
    if (!s.emExercicio) continue
    const l = m.get(s.uf)
    if (l) l.push(s)
    else m.set(s.uf, [s])
  }
  return m
}

/** Bancada agrupada por partido, do maior grupo para o menor. A ordem dentro do grupo é a recebida. */
export function porPartido(lista: Avaliacao[]): { partido: string; deputados: Avaliacao[] }[] {
  const m = new Map<string, Avaliacao[]>()
  for (const s of lista) {
    const l = m.get(s.partido)
    if (l) l.push(s)
    else m.set(s.partido, [s])
  }
  return Array.from(m, ([partido, deputados]) => ({ partido, deputados })).sort((a, b) => b.deputados.length - a.deputados.length || a.partido.localeCompare(b.partido, 'pt-BR'))
}
