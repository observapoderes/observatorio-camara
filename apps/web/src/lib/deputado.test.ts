import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lerAba, lerSelecao, linkContestacao, montarCitacao, montarSelecao, textoPosicao, textoSituacao, descricaoDaPagina } from './deputado'
import type { Avaliacao } from './types'

const s = { deputadoId: 7, nome: 'Fulana Teste', partido: 'PAA', uf: 'BA', nota: 61.5, posicao: 12, faixa: [8, 21], meses: 40, emExercicio: true, ultimoDia: null } as Avaliacao

test('a posição sai com o total e a faixa', () => {
  assert.equal(textoPosicao(s, 506, 24), '12º de 506, entre 8º e 21º')
  assert.equal(textoPosicao({ ...s, faixa: [12, 12] }, 506, 24), '12º de 506, faixa: só 12º')
})

test('sem posição, o motivo', () => {
  assert.match(textoPosicao({ ...s, posicao: null, meses: 10 }, 506, 24), /ao menos 24 meses/)
  assert.match(textoPosicao({ ...s, posicao: null }, 506, 24), /indisponível/)
  assert.match(textoPosicao({ ...s, posicao: null }, 0, null), /nesta fase/)
})

test('situação, citação e descrição', () => {
  assert.equal(textoSituacao(s), '40 meses de exercício na legislatura. Em exercício hoje.')
  assert.match(textoSituacao({ ...s, meses: 46.8 }), /^46,8 meses de exercício/)
  assert.equal(textoSituacao({ ...s, emExercicio: false, ultimoDia: '2026-10-03', meses: 1 }), '1 mês de exercício na legislatura. Último dia: 03/10/2026.')
  assert.match(montarCitacao(s, 506, '2026-12-20', 24), /nota 61,5 de 100.*12º de 506, entre 8º e 21º\..*dados até 20\/12\/2026/)
  assert.match(montarCitacao({ ...s, nota: null, posicao: null }, 0, null, null), /ainda sem nota/)
  assert.match(descricaoDaPagina(s, 506, '2026-12-20', 24), /Nota 61,5 de 100, 12º de 506/)
  assert.match(decodeURIComponent(linkContestacao(s, '2026-12-20T12:00:00Z')), /código 7/)
})

test('comparar aceita até três códigos sem repetição', () => {
  assert.deepEqual(lerSelecao('?s=1,2,2,abc,3,4'), [1, 2, 3])
  assert.equal(montarSelecao([1, 2, 3, 4]), '?s=1,2,3')
  assert.equal(montarSelecao([]), '')
})

test('aba desconhecida abre Proposições', () => {
  assert.equal(lerAba('?aba=cota'), 'cota')
  assert.equal(lerAba('?aba=biografia'), 'proposicoes')
})
