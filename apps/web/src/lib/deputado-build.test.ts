import { test } from 'node:test'
import assert from 'node:assert/strict'
import { conferirRanking } from './deputado-build'
import type { RespostaRanking } from './types'

const linha = (i: number, posicao: number | null = i + 1, nota: number | null = 50) => ({ deputadoId: i, nota, posicao }) as never
const ranking = (n: number, extra: Partial<RespostaRanking> = {}, fabrica = linha): RespostaRanking => ({ total: n, data: Array.from({ length: n }, (_, i) => fabrica(i)), ...extra }) as RespostaRanking

const plena = { numero: 57, publicaNota: true, mesesMinPosicao: 24 }
const registros = { numero: 58, publicaNota: false, mesesMinPosicao: null }
const parcial = { numero: 58, publicaNota: true, mesesMinPosicao: 6 }

test('fase com nota: a guarda de sempre continua valendo', () => {
  assert.doesNotThrow(() => conferirRanking(ranking(513, { comPosicao: 81 }), plena))
  assert.throws(() => conferirRanking(ranking(10, { comPosicao: 5 }), plena), /veio com 10 deputados/)
  assert.throws(() => conferirRanking(ranking(513, { comPosicao: 0 }), plena), /sem as posições/)
  assert.throws(() => conferirRanking(ranking(513, { comPosicao: 81 }, (i) => linha(i, null)), plena), /sem as posições/)
  assert.throws(() => conferirRanking(ranking(513, { comPosicao: 81 }, (i) => linha(i, i + 1, null)), plena), /sem nota para ninguém/)
})

test('fase de registros: não exige nota, posição nem comPosicao, e basta uma linha', () => {
  const vazia = (i: number) => linha(i, null, null)
  assert.doesNotThrow(() => conferirRanking(ranking(27, { comPosicao: 0, legislatura: 58, fase: 'registros' }, vazia), registros))
  assert.doesNotThrow(() => conferirRanking(ranking(1, { comPosicao: 0 }, vazia), registros))
  assert.throws(() => conferirRanking(ranking(0), registros), /veio com 0 deputados/)
})

test('fase parcial: exige nota e piso de linhas, e posição porque a régua existe', () => {
  assert.doesNotThrow(() => conferirRanking(ranking(500, { comPosicao: 70 }), parcial))
  assert.throws(() => conferirRanking(ranking(500, { comPosicao: 0 }), parcial), /sem as posições/)
})

test('o ranking de outra legislatura que a do build não passa', () => {
  assert.throws(() => conferirRanking(ranking(27, { legislatura: 57 }, (i) => linha(i, null, null)), registros), /é da 57ª Legislatura e o site foi montado para a 58ª/)
})
