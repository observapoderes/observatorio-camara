import test from 'node:test'
import assert from 'node:assert/strict'
import { criarApp } from '../src/api/app'
import type { RespostaDeputado, RespostaLegislatura, RespostaRanking } from '../src/contrato'
import { abrirRankings, rankingVigente, sha256 } from '../src/rankings/banco'
import { calcularEGravar, montarRanking } from '../src/rankings/calcular'
import { registrarFechamento } from '../src/rankings/fechamento'
import { pendentes } from '../src/runtime/node/rotina'
import { hojeBrasilia, legislatura } from '../src/services/legislatura'
import { bancoFicticio } from './apoio'

const L57 = legislatura(57)
const L58 = legislatura(58)
const relogio = (dia: string) => ({ ENVIRONMENT: 'development', RELOGIO_SIMULADO: `${dia}T12:00:00-03:00` })
const numeros = (l: { numero: number }[]) => l.map((x) => x.numero)

test('virada: a 57ª é recalculada até congelar, a 58ª abre sem nota e o congelado não muda mais', async () => {
  const fontes = bancoFicticio()
  const rankings = abrirRankings(':memory:')
  const passo = (dia: string) => {
    const r = calcularEGravar(fontes, rankings, L57, relogio(dia), { simulacoes: 20 })
    return hojeBrasilia(relogio(dia)) > L57.fim ? registrarFechamento(rankings, L57, r, hojeBrasilia(relogio(dia))) : null
  }
  assert.equal(passo('2027-01-31'), null)
  assert.throws(() => registrarFechamento(rankings, L57, rankingVigente(rankings, 57)!, '2027-01-31'), /só termina/)
  assert.deepEqual(numeros(pendentes(rankings, relogio('2027-02-01'), { temFontes: (n) => n === 57 })), [57, 58])
  assert.deepEqual(passo('2027-02-01'), { acao: 'aguardando' })
  assert.deepEqual(passo('2027-02-02'), { acao: 'aguardando' }, 'iguais, mas antes do 15º dia')
  assert.deepEqual(passo('2027-02-15'), { acao: 'aguardando' }, 'sem cálculo na véspera')
  fontes.prepare(`UPDATE despesas SET documento = documento + 500 WHERE deputado_id = 4`).run()
  assert.deepEqual(passo('2027-02-16'), { acao: 'aguardando' }, 'a fonte mudou de um dia para o outro')
  assert.deepEqual(passo('2027-02-17'), { acao: 'encerrada', motivo: 'duas-coletas-iguais' })
  assert.deepEqual(passo('2027-02-18'), { acao: 'ja-encerrada' })

  const app = criarApp({ rankings, fontes: (n) => (n === 57 ? fontes : null), relogio: relogio('2027-02-20') })
  const json = async <T>(c: string) => await (await app.request(c)).json() as T
  const r = await json<RespostaRanking>('/api/ranking?legislatura=57')
  assert.equal(r.arquivo?.status, 'encerrada')
  assert.equal(r.dadosAte, '2027-01-31')
  assert.equal(r.calculadoEm?.slice(0, 10), '2027-02-17', 'vale o cálculo congelado, não o do dia seguinte')
  const csv = await (await app.request('/api/ranking.csv?legislatura=57')).arrayBuffer()
  assert.equal(sha256(Buffer.from(csv).toString('utf8')), r.arquivo?.csvSha256)
  const d = await json<RespostaDeputado>('/api/deputado/5?legislatura=57')
  assert.equal(d.arquivo?.status, 'encerrada')
  const l = await json<RespostaLegislatura>('/api/legislatura')
  assert.deepEqual([l.corrente.numero, l.corrente.fase, l.arquivadas.map((a) => a.numero)], [58, 'registros', [57]])
  assert.equal((await json<RespostaRanking>('/api/ranking')).total, 0)
})

test('fechamento: no 30º dia congela mesmo com a fonte mudando', () => {
  const fontes = bancoFicticio()
  const rankings = abrirRankings(':memory:')
  const passo = (dia: string) => {
    fontes.prepare(`UPDATE despesas SET documento = documento + 1`).run()
    return registrarFechamento(rankings, L57, calcularEGravar(fontes, rankings, L57, relogio(dia), { simulacoes: 5 }), dia)
  }
  assert.deepEqual(passo('2027-03-01'), { acao: 'aguardando' })
  assert.deepEqual(passo('2027-03-02'), { acao: 'encerrada', motivo: 'limite-de-dias' })
})

test('58ª: registros, depois nota parcial em agosto de 2027 se houver limite da cota conferido', () => {
  const db = bancoFicticio(12, { inicio: '2027-02-01', ano: 2027 })
  const abertura = montarRanking(db, L58, relogio('2027-02-20'))
  assert.ok(abertura.linhas.every((l) => l.avaliacao.nota === null && l.avaliacao.cotaUso === null))
  assert.throws(() => montarRanking(db, L58, relogio('2027-08-02'), { simulacoes: 5 }), /limite da cota/)
})

test('rotina: semanal na rotina, diária na abertura e enquanto a anterior não fecha', () => {
  const rankings = abrirRankings(':memory:')
  const fontes = bancoFicticio()
  const alvos = (dia: string, tem: number[] = [], agora = false) => numeros(pendentes(rankings, relogio(dia), { agora, temFontes: (n) => tem.includes(n) }))
  assert.deepEqual(alvos('2026-12-24'), [57], 'nunca houve ranking')
  calcularEGravar(fontes, rankings, L57, relogio('2026-12-24'), { simulacoes: 5 })
  assert.deepEqual(alvos('2026-12-27'), [])
  assert.deepEqual(alvos('2026-12-27', [], true), [57])
  assert.deepEqual(alvos('2026-12-31'), [57])
  assert.deepEqual(alvos('2027-02-05', [57]), [57, 58])
})
