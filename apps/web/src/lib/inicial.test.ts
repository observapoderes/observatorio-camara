import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FILTROS_INICIAIS, buscar, lerEndereco, listar, montarEndereco, ordenar, porPartido, porUf } from './inicial'
import type { Avaliacao } from './types'

const d = (nome: string, extra: Partial<Avaliacao> = {}): Avaliacao =>
  ({ deputadoId: nome.length, nome, partido: 'PAA', uf: 'SP', emExercicio: true, nota: 50, dimensoes: null, ...extra }) as Avaliacao

const lista = [
  d('José da Ponte', { nota: 70 }),
  d('Ana Árvore', { nota: null, partido: 'PBB', uf: 'RJ' }),
  d('Beto Lima', { nota: 40, emExercicio: false }),
]

test('busca sem acento pelo começo das palavras', () => {
  assert.deepEqual(buscar(lista, 'jose pon').map((s) => s.nome), ['José da Ponte'])
  assert.deepEqual(buscar(lista, 'arvore').map((s) => s.nome), ['Ana Árvore'])
  assert.deepEqual(buscar(lista, ''), [])
})

test('ordem por nota deixa quem não tem nota no fim, nos dois sentidos', () => {
  assert.equal(ordenar(lista, 'nota', 'desc').at(-1)!.nome, 'Ana Árvore')
  assert.equal(ordenar(lista, 'nota', 'asc').at(-1)!.nome, 'Ana Árvore')
  assert.equal(ordenar(lista, 'produtividade', 'desc')[0].nome, 'José da Ponte', 'sem dimensões, vale o desempate pela nota')
})

test('filtros de situação, estado, partido e nome se somam', () => {
  assert.equal(listar(lista, FILTROS_INICIAIS).length, 2)
  assert.equal(listar(lista, { ...FILTROS_INICIAIS, ver: 'fora' })[0].nome, 'Beto Lima')
  assert.equal(listar(lista, { ...FILTROS_INICIAIS, ver: 'todos', uf: 'SP', q: 'beto' }).length, 1)
  assert.equal(listar(lista, { ...FILTROS_INICIAIS, partido: 'PBB' })[0].nome, 'Ana Árvore')
})

test('o endereço guarda só o que difere do padrão e ignora o que não reconhece', () => {
  assert.equal(montarEndereco(FILTROS_INICIAIS), '')
  const f = { ...FILTROS_INICIAIS, uf: 'BA', ver: 'todos' as const, q: 'ana', ordenar: 'cota' as const, sentido: 'asc' as const }
  assert.deepEqual(lerEndereco(montarEndereco(f)), f)
  assert.deepEqual(lerEndereco('?uf=ZZ&ver=premio&ordenar=ids'), FILTROS_INICIAIS)
})

test('bancada: só quem está em exercício, agrupável por partido do maior para o menor', () => {
  assert.equal(porUf(lista).get('SP')!.length, 1)
  assert.deepEqual(porPartido(lista).map((g) => [g.partido, g.deputados.length]), [['PAA', 2], ['PBB', 1]])
})
