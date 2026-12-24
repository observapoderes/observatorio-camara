import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Brutos } from '../src/calculo/brutos'
import { calcularIndice, PESOS, taxaDeParticipacao } from '../src/calculo/indice'
import { encolher, percentis, spearman } from '../src/calculo/estatistica'
import { etapaDaSituacao, etapaDaVotacao, parecerFavoravel } from '../src/calculo/etapas'
import { limiteDoMes, limiteNoDia, mesesFechados } from '../src/calculo/limites-cota'

/** Deputado fictício; `v` de 0 a 1 diz o quanto ele faz. */
function ficticio(id: number, v: number, extra: Partial<Brutos> = {}): Brutos {
  return {
    id, nome: `Deputado ${String(id).padStart(3, '0')}`, partido: 'ABC', uf: 'SP', foto: null, condicao: 'Titular',
    exercicio: [{ de: '2023-02-01', ate: '2026-12-24', aberto: true }], meses: 46.75,
    autoria: { total: 10, primeiroAutor: 10, porTipo: { PL: 10 }, pontos: 100 * v, homenagens: 0 },
    relatorias: { total: Math.round(40 * v) },
    efetividade: { propostas: 10, porEtapa: { 0: 10, 1: 0, 2: 0, 3: 0, 4: 0 }, pesoPorEtapa: { 0: 15 * (1 - v), 1: 0, 2: 15 * v, 3: 0, 4: 0 }, peso: 15, pesoQuadrado: 22.5 },
    participacao: { dias: 400, diasPresente: Math.round(400 * v), diasJustificados: 0, votacoes: 1000, votou: Math.round(1000 * v), reunioes: 100, reunioesPresente: Math.round(100 * v) },
    fiscalizacao: { total: 3, pontos: 3 * v, porInstrumento: { ric: 3 } },
    cota: { gasto: 1000 * (1 - v), limite: 1000, divulgacao: 0, porTipo: {}, ultimoMes: '2026-08' },
    tribuna: { total: 0, porTipo: {} },
    ...extra,
  }
}
const cem = Array.from({ length: 100 }, (_, i) => ficticio(i + 1, (i + 0.5) / 100))
const regua = { mesesMinReferencia: 12, mesesMinPosicao: 24, simulacoes: 200 }

test('percentil empírico: abaixo mais metade dos empates', () => {
  assert.deepEqual(percentis([0, 0, 1, 2], [true, true, true, true]), [25, 25, 62.5, 87.5])
  assert.deepEqual(percentis([5, 1, 2], [false, true, true]), [100, 25, 75])
  assert.throws(() => percentis([1], [false]))
})

test('encolhimento: sem observação vale a média, com muita observação vale o próprio', () => {
  assert.equal(encolher(9, 0, 1, 12), 1)
  assert.equal(encolher(4, 12, 2, 12), 3)
})

test('spearman: ordem igual dá 1, invertida dá -1', () => {
  assert.equal(spearman([1, 2, 3], [10, 20, 30]), 1)
  assert.equal(spearman([1, 2, 3], [3, 2, 1]), -1)
})

test('pesos somam 1', () => {
  assert.ok(Math.abs(Object.values(PESOS).reduce((a, b) => a + b, 0) - 1) < 1e-9)
})

test('quem faz mais em tudo e gasta menos fica em primeiro, com faixa em volta da posição', () => {
  const r = calcularIndice(cem, regua)
  const melhor = r.find((x) => x.id === 100)!
  assert.equal(melhor.posicao, 1)
  assert.equal(r.find((x) => x.id === 1)!.posicao, 100)
  assert.ok(melhor.nota > 98 && r.find((x) => x.id === 1)!.nota < 2)
  for (const x of r) assert.ok(x.faixa![0] <= x.posicao! && x.posicao! <= x.faixa![1], `${x.id}: ${x.faixa} ${x.posicao}`)
})

test('seis meses de calendário bastam para a referência de seis meses', () => {
  const agosto = cem.map((b) => ({ ...b, meses: 182 / 30.4375 })) // de 1º de fevereiro a 1º de agosto
  assert.equal(calcularIndice(agosto, { mesesMinReferencia: 6, mesesMinPosicao: 6, simulacoes: 0 }).filter((x) => x.posicao).length, 100)
  assert.throws(() => calcularIndice(cem.map((b) => ({ ...b, meses: 5.9 })), { mesesMinReferencia: 6, mesesMinPosicao: 6, simulacoes: 0 }), /referência/)
})

test('a mesma entrada dá a mesma saída, em qualquer ordem', () => {
  const a = calcularIndice(cem, regua)
  const b = calcularIndice([...cem].reverse(), regua)
  for (const x of a) assert.deepEqual({ ...b.find((y) => y.id === x.id), faixa: null }, { ...x, faixa: null })
  assert.deepEqual(calcularIndice(cem, regua), a)
})

test('mandato curto é puxado para a média e fica sem posição', () => {
  const curto = ficticio(999, 0.995, { meses: 1 })
  const r = calcularIndice([...cem, curto], regua).find((x) => x.id === 999)!
  assert.equal(r.posicao, null)
  assert.equal(r.naReferencia, false)
  assert.ok(r.dimensoes.participacao < 60, `participação ${r.dimensoes.participacao}`)
})

test('sem proposta apresentada, a efetividade é zero e não mexe na dos outros', () => {
  const sem = ficticio(500, 0.5, { efetividade: { propostas: 0, porEtapa: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 }, pesoPorEtapa: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 }, peso: 0, pesoQuadrado: 0 } })
  const r = calcularIndice([...cem, sem], regua)
  assert.equal(r.find((x) => x.id === 500)!.dimensoes.efetividade, 0)
  assert.equal(r.find((x) => x.id === 100)!.dimensoes.efetividade, calcularIndice(cem, regua).find((x) => x.id === 100)!.dimensoes.efetividade)
})

test('fonte vazia derruba o cálculo em vez de publicar nota', () => {
  const semFiscalizacao = cem.map((b) => ({ ...b, fiscalizacao: { total: 0, pontos: 0, porInstrumento: {} } }))
  assert.throws(() => calcularIndice(semFiscalizacao, regua), /fiscalizacao: 100%/)
})

test('sem régua de posição ninguém tem posição', () => {
  assert.ok(calcularIndice(cem, { ...regua, mesesMinPosicao: null }).every((x) => x.posicao === null && x.faixa === null))
})

test('participação: com menos de 5 reuniões valem Plenário e votação, 4 para 3', () => {
  const base = { dias: 10, diasPresente: 10, diasJustificados: 0, votacoes: 10, votou: 3, reunioes: 4, reunioesPresente: 0 }
  assert.ok(Math.abs(taxaDeParticipacao(base)! - (0.4 * 1 + 0.3 * 0.3) / 0.7) < 1e-9)
  assert.ok(Math.abs(taxaDeParticipacao({ ...base, reunioes: 10, reunioesPresente: 5 })! - (0.4 + 0.09 + 0.15)) < 1e-9)
  assert.equal(taxaDeParticipacao({ ...base, dias: 0, votacoes: 0 }), null)
})

test('parecer: só o favorável dá etapa 1', () => {
  assert.equal(parecerFavoravel('Parecer do Relator, pela aprovação deste e pela rejeição do apensado'), true)
  assert.equal(parecerFavoravel('Parecer pela rejeição'), false)
  assert.equal(parecerFavoravel('Parecer pela inconstitucionalidade'), false)
  assert.equal(parecerFavoravel('Parecer do Relator'), null)
  assert.equal(etapaDaVotacao('CCJC', 'Aprovado o Parecer.', 'pela constitucionalidade, juridicidade e técnica legislativa'), 1)
  assert.equal(etapaDaVotacao('CCJC', 'Aprovado o Parecer.', 'pela rejeição'), 0)
})

test('votação: redação final e texto no Plenário são aprovação; urgência e requerimento não', () => {
  assert.equal(etapaDaVotacao('CCJC', 'Aprovada a Redação Final.', ''), 2)
  assert.equal(etapaDaVotacao('PLEN', 'Aprovada a Subemenda Substitutiva Global ao Projeto de Lei', ''), 2)
  assert.equal(etapaDaVotacao('PLEN', 'Aprovada, em primeiro turno, a Proposta de Emenda', ''), 0, 'emenda à Constituição pede os dois turnos')
  assert.equal(etapaDaVotacao('PLEN', 'Aprovado, em primeiro turno, o Substitutivo à Proposta de Emenda', ''), 0)
  assert.equal(etapaDaVotacao('PLEN', 'Aprovada, em segundo turno, a Proposta de Emenda', ''), 2)
  assert.equal(etapaDaVotacao('PLEN', 'Aprovado o Requerimento de Urgência (Art. 155 do RICD).', ''), 0)
  assert.equal(etapaDaVotacao('CE', 'Aprovado o projeto', ''), 0)
})

test('situação: pronta para pauta só vale no Plenário', () => {
  assert.equal(etapaDaSituacao(924, 'CCJC'), null)
  assert.equal(etapaDaSituacao(924, 'PLEN')?.etapa, 1)
  assert.equal(etapaDaSituacao(1140, null)?.etapa, 4)
  assert.equal(etapaDaSituacao(907, null), null)
  assert.equal(etapaDaSituacao(null, null), null)
})

test('cota: valores dos dois atos, mês da troca e proporção de exercício', () => {
  assert.equal(limiteNoDia('DF', '2025-12-31'), 36582.46)
  assert.equal(limiteNoDia('DF', '2026-02-20'), 41612.55)
  assert.throws(() => limiteNoDia('DF', '2022-12-31'))
  const inteiro = [{ de: '2023-02-01', ate: '2026-12-24', aberto: true }]
  assert.ok(Math.abs(limiteDoMes('SP', { ano: 2025, mes: 4 }, inteiro) - 42837.33) < 0.01)
  assert.ok(Math.abs(limiteDoMes('SP', { ano: 2026, mes: 2 }, inteiro) - (19 * 42837.33 + 9 * 48727.46) / 28) < 0.01)
  assert.ok(Math.abs(limiteDoMes('SP', { ano: 2025, mes: 4 }, [{ de: '2025-04-16', ate: '2025-08-01', aberto: false }]) - 42837.33 / 2) < 0.01)
  assert.equal(limiteDoMes('SP', { ano: 2025, mes: 1 }, [{ de: '2025-04-16', ate: '2025-08-01', aberto: false }]), 0)
})

test('cota: só meses com o prazo de 90 dias vencido', () => {
  const m = mesesFechados('2023-02-01', '2026-12-24', '2026-12-24')
  assert.deepEqual(m[0], { ano: 2023, mes: 2 })
  assert.deepEqual(m[m.length - 1], { ano: 2026, mes: 8 })
  assert.deepEqual(mesesFechados('2027-02-01', '2027-03-10', '2027-03-10'), [])
  // Legislatura encerrada: com o prazo vencido entra janeiro do último ano, e nada depois dele.
  const fechada = mesesFechados('2023-02-01', '2027-01-31', '2027-06-01')
  assert.deepEqual(fechada[fechada.length - 1], { ano: 2027, mes: 1 })
})
