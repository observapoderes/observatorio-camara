import { test } from 'node:test'
import assert from 'node:assert/strict'
import { colunasDados, type ContextoDados } from './dados'
import { DIMENSOES } from './dimensoes'

const plena: ContextoDados = { legislatura: 57, fase: 'plena', mesesMinPosicao: 24 }
const registros: ContextoDados = { legislatura: 58, fase: 'registros', mesesMinPosicao: null }
const por = (c: ContextoDados, chave: string) => colunasDados(c).find((x) => x.chave === chave)?.descricao

test('o dicionário tem uma coluna por dimensão, com o peso, e nomes sem repetição', () => {
  const chaves = colunasDados(plena).map((c) => c.chave)
  assert.equal(new Set(chaves).size, chaves.length)
  for (const d of DIMENSOES) assert.match(por(plena, `nota_${d.chave}`)!, new RegExp(`peso ${d.peso}%`))
  assert.equal(DIMENSOES.reduce((t, d) => t + d.peso, 0), 100)
})

test('as descrições que variam dizem a legislatura e a fase', () => {
  assert.match(por(registros, 'nota')!, /vazia nos primeiros 6 meses da 58ª Legislatura/)
  assert.match(por(plena, 'posicao')!, /ao menos 24 meses de exercício na 57ª Legislatura/)
  assert.equal(por(plena, 'meses_exercicio'), 'Meses de exercício na 57ª Legislatura.')
})
