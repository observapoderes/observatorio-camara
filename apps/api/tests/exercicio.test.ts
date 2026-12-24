import assert from 'node:assert/strict'
import { test } from 'node:test'
import { diasDe, estavaEmExercicio, intervalosDeExercicio, mesesDe } from '../src/calculo/exercicio'
import { historicoSemSaude, semMotivoDeSaude } from '../src/fontes/api-camara'
import { lerPresencaDoDia, semJustificativa } from '../src/fontes/presenca'

const janela = { inicio: '2023-02-01', fim: '2026-12-24' }
const r = (data_hora: string, situacao: string | null) => ({ data_hora, situacao })

test('titular sem interrupção conta a janela inteira, com os dois extremos', () => {
  const i = intervalosDeExercicio([r('2023-02-01T10:00', 'Exercício'), r('2023-02-01T12:00', null)], janela)
  assert.deepEqual(i, [{ de: '2023-02-01', ate: '2026-12-24', aberto: true }])
  assert.equal(diasDe(i), 1423)
  assert.ok(Math.abs(mesesDe(i) - 46.75) < 0.01)
})

test('mandato que vem da legislatura anterior é cortado no início da janela', () => {
  const i = intervalosDeExercicio([r('2019-02-01T10:00', 'Exercício')], janela)
  assert.equal(i[0].de, '2023-02-01')
})

test('licença tira o dia da saída e devolve o da volta', () => {
  const i = intervalosDeExercicio([r('2023-02-01T10:00', 'Exercício'), r('2024-03-10T09:00', 'Licença'), r('2024-07-10T09:00', 'Exercício')], janela)
  assert.deepEqual(i.map((x) => [x.de, x.ate]), [['2023-02-01', '2024-03-09'], ['2024-07-10', '2026-12-24']])
  assert.equal(estavaEmExercicio(i, '2024-03-10T18:00'), false)
  assert.equal(estavaEmExercicio(i, '2024-07-10'), true)
})

test('empate de horário segue a ordem da fonte: convocação antes da reassunção', () => {
  const i = intervalosDeExercicio([r('2023-12-06T17:20', 'CONVOCADO'), r('2023-12-06T17:20', 'Exercício')], janela)
  assert.deepEqual(i, [{ de: '2023-12-06', ate: '2026-12-24', aberto: true }])
})

test('registros fora de ordem são ordenados por data', () => {
  const i = intervalosDeExercicio([r('2024-01-10T09:00', 'SUPLENCIA'), r('2023-05-02T09:00', 'Exercício')], janela)
  assert.deepEqual(i, [{ de: '2023-05-02', ate: '2024-01-09', aberto: false }])
})

test('sair e voltar no mesmo dia é um período só', () => {
  const i = intervalosDeExercicio([r('2023-02-01T10:00', 'Exercício'), r('2024-12-31T09:00', 'Licença'), r('2024-12-31T15:00', 'Exercício')], janela)
  assert.equal(i.length, 1)
  assert.equal(diasDe(i), 1423)
})

test('fim de mandato às 23h59: o último dia conta e o deputado termina a legislatura em exercício', () => {
  const l57 = { inicio: '2023-02-01', fim: '2027-01-31' }
  const reeleito = [r('2023-02-01T12:05', 'Exercício'), r('2027-01-31T23:59', 'FIM_MANDATO'), r('2027-02-01T12:05', 'Exercício')]
  assert.deepEqual(intervalosDeExercicio(reeleito, l57), [{ de: '2023-02-01', ate: '2027-01-31', aberto: true }])
  assert.deepEqual(intervalosDeExercicio(reeleito, { inicio: '2027-02-01', fim: '2027-08-01' }), [{ de: '2027-02-01', ate: '2027-08-01', aberto: true }])
  assert.equal(intervalosDeExercicio([r('2023-02-01T12:05', 'Exercício'), r('2027-01-20T09:00', 'VACANCIA')], l57)[0].aberto, false)
})

test('quem nunca exerceu na janela não tem intervalo', () => {
  assert.deepEqual(intervalosDeExercicio([r('2023-03-01T10:00', 'SUPLENCIA'), r('2020-01-01T10:00', null)], janela), [])
})

test('motivo de saúde não passa para o banco', () => {
  assert.equal(semMotivoDeSaude('Saída - Afastamento com prazo determinado - Licença para Tratamento de Saúde'), 'Saída - Afastamento com prazo determinado')
  assert.equal(semMotivoDeSaude('Entrada - Reassunção'), 'Entrada - Reassunção')
})

test('nem para o cache em disco: histórico e presença saem limpos e legíveis', () => {
  const h = historicoSemSaude('{"dados":[{"situacao":"Licença","descricaoStatus":"Saída - Licença para Tratamento de Saúde (\\"x\\")"},{"descricaoStatus":"Entrada - Reassunção"},{"descricaoStatus":null}]}')
  assert.deepEqual(JSON.parse(h).dados.map((d: { descricaoStatus: string }) => d.descricaoStatus), ['Saída - Afastamento com prazo determinado', 'Entrada - Reassunção', null])
  const xml = semJustificativa('<parlamentar><carteiraParlamentar>7</carteiraParlamentar><nomeParlamentar>Fulana-ABC/SP</nomeParlamentar><siglaUF>SP</siglaUF><descricaoFrequenciaDia>Ausência justificada</descricaoFrequenciaDia><justificativa>Licença para Tratamento de Saúde</justificativa></parlamentar>')
  assert.ok(!/Sa[úu]de/.test(xml))
  assert.equal(lerPresencaDoDia(xml)[0].frequencia, 'justificada')
})
