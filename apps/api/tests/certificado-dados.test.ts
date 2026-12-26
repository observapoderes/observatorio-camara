/**
 * O que o código público sabe do certificado do prêmio sem o desenho dele: linha de cargo, tratamento, endereço de verificação,
 * nome do arquivo e o carregamento do gerador do PDF na aprovação.
 */
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { enderecoDeVerificacao, linhaDeCargo, nomeDoArquivo, nomeDoEstado, peloEstado, tratamentoForaDoExercicio } from '../src/premio/certificado-dados'
import type { DadosCertificado } from '../src/premio/tipos'
import { geradorDeCertificado } from '../src/runtime/node/premio'

const temDesenho = existsSync(fileURLToPath(new URL('../src/premio/certificado.ts', import.meta.url)))

/** Certificado fictício; `mudar` ajusta o caso. */
function dados(mudar: (d: DadosCertificado) => void = () => {}): DadosCertificado {
  const d: DadosCertificado = {
    codigo: 'CAM57-TEST-0001',
    edicao: { id: '57', legislatura: 57, titulo: 'Prêmio Observatório da Câmara, 57ª Legislatura', periodo: { inicio: '2023-02-01', fim: '2026-11-30' } },
    categoria: { id: 'estado-ac', eixo: 'estado', titulo: 'Destaque Acre', recorte: 'AC', concorrentes: 7 },
    premiado: { deputadoId: 1, nome: 'Fulana de Tal', partido: 'ABC', uf: 'AC', meses: 46, nota: 67.6, valor: 67.6 },
    cargo: 'Deputada Federal pelo Acre, ABC',
    metodologia: 'v1',
    apuracao: '3f9a1c7be204',
    emitidoEm: '2026-12-24T12:00:00-03:00',
  }
  mudar(d)
  return d
}

test('linha de cargo: deputada, deputado, fora do exercício e sem o campo de sexo na fonte', () => {
  const emExercicio = { legislatura: 57, emExercicio: true }
  const fora = { legislatura: 57, emExercicio: false }
  assert.equal(linhaDeCargo({ ...emExercicio, uf: 'RJ', partido: 'PSD', sexo: 'F' }), 'Deputada Federal pelo Rio de Janeiro, PSD')
  assert.equal(linhaDeCargo({ ...emExercicio, uf: 'AC', partido: 'REPUBLICANOS', sexo: 'M' }), 'Deputado Federal pelo Acre, REPUBLICANOS')
  for (const sexo of ['F', 'M', null]) {
    assert.equal(linhaDeCargo({ ...fora, uf: 'AP', partido: 'MDB', sexo }), 'Exerceu o mandato pelo Amapá na 57ª Legislatura, MDB')
  }
  for (const sexo of [null, undefined, '', 'X']) {
    assert.equal(linhaDeCargo({ ...emExercicio, uf: 'AP', partido: 'MDB', sexo }), 'Mandato pelo Amapá na 57ª Legislatura, MDB')
  }
  assert.equal(linhaDeCargo({ ...emExercicio, uf: 'AL', partido: 'P1', sexo: ' f ' }), 'Deputada Federal por Alagoas, P1')
  assert.equal(linhaDeCargo({ ...fora, uf: 'BA', partido: 'P1', sexo: 'M' }), 'Exerceu o mandato pela Bahia na 57ª Legislatura, P1')
  // Fora do exercício com o mandato em curso: a linha não vai para o passado. Mandato encerrado continua como era.
  assert.equal(linhaDeCargo({ ...fora, uf: 'CE', partido: 'P1', sexo: 'M', tratamento: 'Deputado licenciado' }), 'Deputado Federal licenciado pelo Ceará, P1')
  assert.equal(linhaDeCargo({ ...fora, uf: 'AL', partido: 'P1', sexo: 'F', tratamento: 'Deputada licenciada' }), 'Deputada Federal licenciada por Alagoas, P1')
  assert.equal(linhaDeCargo({ ...fora, uf: 'BA', partido: 'P1', sexo: 'F', tratamento: 'Deputada afastada' }), 'Deputada Federal afastada pela Bahia, P1')
  for (const tratamento of ['Deputado entre 2023 e 2025', 'Deputada em 2023', 'Deputado', '', null, undefined]) {
    assert.equal(linhaDeCargo({ ...fora, uf: 'BA', partido: 'P1', sexo: 'M', tratamento }), 'Exerceu o mandato pela Bahia na 57ª Legislatura, P1')
  }
  // De quem estava em exercício a linha não olha o tratamento.
  assert.equal(linhaDeCargo({ ...emExercicio, uf: 'AL', partido: 'P1', sexo: 'F', tratamento: 'Deputada licenciada' }), 'Deputada Federal por Alagoas, P1')
  assert.deepEqual(['AC', 'AL', 'BA', 'XX'].map(peloEstado), ['pelo Acre', 'por Alagoas', 'pela Bahia', 'por XX'])
  assert.deepEqual(['RN', 'DF', 'XX'].map(nomeDoEstado), ['Rio Grande do Norte', 'Distrito Federal', 'XX'])
})

/** Histórico de situação inventado, no formato da fonte: [data e hora, situação]. Registro sem situação é troca de nome ou de partido. */
const historico = (...r: [string, string | null][]) => r.map(([data_hora, situacao]) => ({ data_hora, situacao }))
const PERIODO = { inicio: '2023-02-01', fim: '2026-11-30' }
const tratamento = (sexo: string | null, ...r: [string, string | null][]) => tratamentoForaDoExercicio(historico(...r), { sexo, periodo: PERIODO })

test('tratamento de quem teve o mandato encerrado: os anos do primeiro e do último dia no período da edição', () => {
  // Titular que passou a suplente.
  assert.equal(tratamento('M', ['2023-02-01T00:00', null], ['2023-02-01T12:05', 'Exercício'], ['2025-07-30T19:43', 'SUPLENCIA']), 'Deputado entre 2023 e 2025')
  // Licença no meio não interrompe: quem se licencia segue com o mandato. Suplência antes da posse não conta.
  assert.equal(tratamento('F', ['2023-01-19T13:30', 'SUPLENCIA'], ['2023-02-01T12:05', 'Exercício'], ['2026-02-02T22:00', 'Licença'], ['2026-06-03T00:00', 'Exercício'], ['2026-07-09T00:00', 'SUPLENCIA']),
    'Deputada entre 2023 e 2026')
  // Mandato que acabou durante a licença: vale o dia em que acabou, não o da licença.
  assert.equal(tratamento('F', ['2023-02-01T12:05', 'Exercício'], ['2024-12-20T10:00', 'Licença'], ['2025-01-10T10:00', 'VACANCIA']), 'Deputada entre 2023 e 2025')
  // Suplente que saiu e voltou em poucos dias, e que também exerceu na legislatura anterior.
  assert.equal(tratamento('M',
    ['2022-06-08T16:05', 'Exercício'], ['2022-10-09T00:00', 'SUPLENCIA'], ['2023-02-07T16:42', 'CONVOCADO'], ['2023-02-07T16:54', 'Exercício'], ['2023-11-22T09:24', 'SUPLENCIA'],
    ['2023-11-24T17:58', 'CONVOCADO'], ['2023-11-24T18:00', 'Exercício'], ['2025-03-19T08:54', 'SUPLENCIA']), 'Deputado entre 2023 e 2025')
  // O último dia é a véspera do registro de saída, como no índice; no fim de mandato, o próprio dia.
  assert.equal(tratamento('M', ['2023-02-01T12:05', 'Exercício'], ['2025-01-01T00:00', 'SUPLENCIA']), 'Deputado entre 2023 e 2024')
  assert.equal(tratamento('M', ['2023-02-01T12:05', 'Exercício'], ['2025-01-01T23:59', 'FIM_MANDATO']), 'Deputado entre 2023 e 2025')
  assert.equal(tratamento('F', ['2023-02-01T12:05', 'Exercício'], ['2023-09-01T10:00', 'VACANCIA']), 'Deputada em 2023')
})

test('tratamento de quem segue com o mandato: licenciado ou afastado, nunca "entre"', () => {
  const titular: [string, string | null][] = [
    ['2019-02-01T11:45', 'Exercício'], ['2023-01-31T23:59', 'FIM_MANDATO'], ['2023-02-01T00:00', null], ['2023-02-01T12:05', 'Exercício'],
    ['2026-04-14T16:02', 'Licença'], ['2026-11-23T16:18', 'Exercício'], ['2026-11-25T00:00', 'Licença'],
  ]
  assert.equal(tratamento('M', ...titular), 'Deputado licenciado')
  assert.equal(tratamento(' f ', ...titular), 'Deputada licenciada')
  assert.equal(tratamento('F', ['2023-02-01T12:05', 'Exercício'], ['2026-10-01T10:00', 'Afastado']), 'Deputada afastada')
  // O que a fonte registra depois da data oficial não muda o que valia nela.
  assert.equal(tratamento('M', ...titular, ['2026-12-10T10:00', 'VACANCIA']), 'Deputado licenciado')
  assert.equal(tratamento('M', ...titular, ['2026-12-10T10:00', 'Exercício']), 'Deputado licenciado')
})

test('tratamento: sem base para afirmar, não sai nada e o certificado fica com a linha de cargo', () => {
  const encerrado: [string, string | null][] = [['2023-02-01T12:05', 'Exercício'], ['2025-07-30T19:43', 'SUPLENCIA']]
  for (const sexo of [null, '', 'X']) assert.equal(tratamento(sexo, ...encerrado), null, 'sem o campo de sexo não se supõe gênero')
  assert.equal(tratamento('M'), null, 'sem histórico')
  assert.equal(tratamento('M', ['2023-01-19T13:30', 'SUPLENCIA']), null, 'nunca exerceu o mandato no período')
  assert.equal(tratamento('M', ['2023-02-01T12:05', 'Exercício']), null, 'estava em exercício na data')
  assert.equal(tratamento('M', ['2023-02-01T12:05', 'Exercício'], ['2026-10-01T10:00', 'SUSPENSO']), null, 'situação que o código não sabe nomear')
  assert.equal(tratamento('M', ['2023-02-01T12:05', 'Exercício'], ['2026-10-01T10:00', 'Licença'], ['2026-11-01T10:00', 'CONVOCADO']), null, 'convocação depois da licença')
  // Duas passagens separadas por anos: "entre 2023 e 2026" passaria por mandato contínuo.
  assert.equal(tratamento('M', ['2023-02-01T12:05', 'Exercício'], ['2023-08-01T10:00', 'SUPLENCIA'], ['2026-03-01T10:00', 'Exercício'], ['2026-09-01T10:00', 'SUPLENCIA']), null)
})

test('o endereço de verificação é o do site oficial, com o código escapado', () => {
  assert.equal(enderecoDeVerificacao('OC57-ABCD1234'), 'https://observacamara.org/premiacao/verificar/?codigo=OC57-ABCD1234')
  assert.equal(enderecoDeVerificacao('A B&C'), 'https://observacamara.org/premiacao/verificar/?codigo=A%20B%26C')
})

test('o nome do arquivo não tem acento, espaço nem maiúscula', () => {
  assert.equal(nomeDoArquivo(dados()), 'certificado-premio-camara-57-destaque-acre-fulana-de-tal.pdf')
  const dificil = nomeDoArquivo(dados((d) => { d.premiado.nome = ' José Antônio D’Ávila Ção/../x '; d.categoria.titulo = 'Destaque Rio Grande do Norte' }))
  assert.equal(dificil, 'certificado-premio-camara-57-destaque-rio-grande-do-norte-jose-antonio-d-avila-cao-x.pdf')
  assert.match(nomeDoArquivo(dados((d) => { d.premiado.nome = '···' })), /^[a-z0-9]+(?:-[a-z0-9]+)*\.pdf$/)
})

test('sem o desenho do certificado, a aprovação para com aviso antes de gravar', async () => {
  await assert.rejects(geradorDeCertificado('../../premio/desenho-que-nao-existe'), /não traz o desenho do certificado do prêmio.*não há como aprovar/)
  // Módulo presente sem o gerador também não serve.
  await assert.rejects(geradorDeCertificado('../../premio/certificado-dados'), /não traz o gerador do certificado/)
})

test('com o desenho presente, a aprovação recebe o gerador do PDF', { skip: !temDesenho && 'pacote sem o desenho do certificado' }, async () => {
  assert.equal(typeof (await geradorDeCertificado()), 'function')
})
