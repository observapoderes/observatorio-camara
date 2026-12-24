import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  aberturaDoArquivo, anosDoPeriodo, comoCorrente, dataPorExtenso, diaDeBrasilia, diaSeguinte, somarMeses, tituloDoArquivo, topoDeputadoArquivado, intervaloDeAnos, lerRespostaLegislatura, periodoMisto, periodoPorExtenso, rotuloComAnos, rotuloLegislatura,
  textoReguaReferencia,
} from './legislatura'

import {
  avisoArquivoEmFechamento, avisoParcial, caminhoArquivo, caminhoArquivoDeputado, caminhoCsv, dataDoFechamento, divergeDoBuild, fraseCompararVazio,
  fraseDadosPlanilhaFinal, fraseDadosSemNota, fraseSemNotaNoPerfil, fraseSemPosicao, legislaturaAnterior, paragrafoAvisoRegistros, rotuloDoArquivo,
  textoLinkNotaAnterior, tituloAvisoRegistros,
} from './legislatura'

const corrente = { numero: 57, inicio: '2023-02-01', fim: '2027-01-31', anos: [2023, 2024, 2025, 2026, 2027], rotulo: '57ª Legislatura', fase: 'plena', publicaNota: true, mesesMinReferencia: 12, mesesMinPosicao: 24, notaAPartirDe: '2023-08-01' }

test('textos da legislatura saem do contrato', () => {
  assert.equal(rotuloLegislatura(corrente), '57ª Legislatura')
  assert.equal(rotuloComAnos(corrente), '57ª Legislatura (2023–2027)')
  assert.equal(periodoPorExtenso(corrente), '1º de fevereiro de 2023 a 31 de janeiro de 2027')
  assert.equal(periodoMisto(corrente), 'de 1º de fevereiro de 2023 a 31/01/2027')
  assert.equal(intervaloDeAnos(corrente), '2023 a 2027')
  assert.equal(dataPorExtenso('2027-02-01'), '1º de fevereiro de 2027')
  assert.equal(diaSeguinte('2027-01-31'), '2027-02-01')
  assert.equal(diaSeguinte('2027-12-31'), '2028-01-01')
})

test('a próxima legislatura usa o próprio número e os próprios anos', () => {
  const l58 = { ...corrente, numero: 58, inicio: '2027-02-01', fim: '2031-01-31', anos: [2027, 2028, 2029, 2030, 2031] }
  assert.equal(rotuloComAnos(l58), '58ª Legislatura (2027–2031)')
  assert.equal(intervaloDeAnos(l58), '2027 a 2031')
})

test('régua de referência nula vira texto neutro, sem quebrar', () => {
  assert.equal(textoReguaReferencia({ mesesMinReferencia: 12 }), '12 meses')
  assert.equal(textoReguaReferencia({ mesesMinReferencia: null }), 'o tempo mínimo de exercício da fase atual')
})

test('lerRespostaLegislatura recusa resposta sem número, datas, anos ou fase', () => {
  assert.throws(() => lerRespostaLegislatura({ corrente: { ...corrente, numero: 0 } }), /numero/)
  assert.throws(() => lerRespostaLegislatura({ corrente: { ...corrente, inicio: 'x' } }), /início/)
  assert.throws(() => lerRespostaLegislatura({ corrente: { ...corrente, anos: [] } }), /anos/)
  assert.throws(() => lerRespostaLegislatura({ corrente: { ...corrente, fase: 'x' } }), /fase/)
})

test('lerRespostaLegislatura aceita o contrato e normaliza nulos', () => {
  const r = lerRespostaLegislatura({ corrente: { ...corrente, fase: 'registros', publicaNota: false, mesesMinReferencia: null, mesesMinPosicao: null }, arquivadas: [] })
  assert.equal(r.corrente.numero, 57)
  assert.equal(r.corrente.mesesMinReferencia, null)
  assert.equal(r.corrente.publicaNota, false)
  assert.deepEqual(r.arquivadas, [])
  assert.equal(lerRespostaLegislatura({ corrente: { ...corrente, rotulo: undefined } }).corrente.rotulo, '57ª Legislatura')
})

const l58 = { numero: 58, inicio: '2027-02-01', fim: '2031-01-31', anos: [2027, 2028, 2029, 2030, 2031], rotulo: '58ª Legislatura', fase: 'registros', publicaNota: false, mesesMinReferencia: null, mesesMinPosicao: null, notaAPartirDe: '2027-08-01' }
const a57 = { numero: 57, inicio: '2023-02-01', fim: '2027-01-31', status: 'fechando' as const, fechadaEm: null, rankingSha256: null, csvSha256: null, fechamentoPrevisto: '2027-02-15' }

test('os textos do começo de legislatura saem do contrato, sem número escrito à mão', () => {
  assert.equal(tituloAvisoRegistros(l58), 'Notas da 58ª Legislatura saem em 1º de agosto de 2027')
  assert.match(paragrafoAvisoRegistros(l58), /^A 58ª Legislatura começou em 1º de fevereiro de 2027\. Nos seis primeiros meses/)
  assert.equal(avisoParcial(l58), 'Desde 1º de agosto de 2027, a nota da 58ª Legislatura é publicada como parcial: conta os registros a partir de 1º de fevereiro de 2027 e compara os deputados com 6 meses ou mais de exercício.')
  assert.equal(fraseSemNotaNoPerfil(l58), 'A nota da 58ª Legislatura sai em 1º de agosto de 2027. Até lá, esta página mostra só os registros do mandato: votos, proposições, relatorias, gastos e comissões.')
  assert.equal(textoLinkNotaAnterior(a57), 'Ver a nota na 57ª Legislatura')
  assert.equal(fraseSemPosicao(6), 'Sem posição: entra na ordem só quem tem ao menos 6 meses de exercício nesta legislatura.')
  assert.equal(fraseDadosSemNota(l58), 'Até 1º de agosto de 2027, a planilha da 58ª Legislatura traz só os registros de cada deputado, e as colunas de nota ficam em branco.')
  assert.equal(fraseDadosPlanilhaFinal(a57, '2027-02-16'), 'A planilha final da 57ª Legislatura foi congelada em 16 de fevereiro de 2027 e tem o código SHA-256 abaixo, que muda se qualquer número do arquivo mudar.')
})

test('arquivo em fechamento muda o rótulo do link e o aviso; depois do congelamento vale o resultado final', () => {
  assert.equal(rotuloDoArquivo(a57), 'Ranking da 57ª Legislatura, em fechamento')
  assert.equal(rotuloDoArquivo({ ...a57, status: 'encerrada' }), 'Resultado final da 57ª Legislatura')
  assert.match(fraseCompararVazio(l58, a57), /o ranking da anterior, ainda em fechamento, está no$/)
  assert.match(fraseCompararVazio(l58, { status: 'encerrada' }), /o ranking final da anterior está no$/)
  assert.match(fraseCompararVazio(l58, null), /primeira nota da 58ª Legislatura\.$/)
  assert.equal(dataDoFechamento(a57), '2027-02-15')
  assert.equal(dataDoFechamento({ ...a57, fechadaEm: '2027-02-16' }), '2027-02-16')
  assert.equal(avisoArquivoEmFechamento(a57), 'A 57ª Legislatura terminou em 31 de janeiro de 2027. Os números desta página ainda podem mudar: a Câmara leva alguns dias para lançar os últimos registros. O ranking final é congelado a partir de 15 de fevereiro de 2027.')
})

test('os endereços do arquivo ficam num lugar só', () => {
  assert.equal(caminhoArquivo(57), '/legislatura/57/')
  assert.equal(caminhoArquivoDeputado(57, '345'), '/legislatura/57/deputado/345/')
  assert.equal(caminhoCsv(57), '/api/ranking.csv?legislatura=57')
  assert.equal(caminhoCsv(), '/api/ranking.csv')
})

test('a legislatura anterior é a arquivada mais recente; sem arquivo, nenhuma', () => {
  const r = { corrente: l58 as never, arquivadas: [a57, { ...a57, numero: 56 }] }
  assert.equal(legislaturaAnterior(r)?.numero, 57)
  assert.equal(legislaturaAnterior({ corrente: l58 as never, arquivadas: [] }), null)
})

test('build antigo: diverge quando a resposta é de outra legislatura ou fase', () => {
  const build = { numero: 57, fase: 'plena' as const }
  assert.equal(divergeDoBuild(build, { legislatura: 57, fase: 'plena' }), false)
  assert.equal(divergeDoBuild(build, { legislatura: 58, fase: 'registros' }), true)
  assert.equal(divergeDoBuild(build, { legislatura: 57, fase: 'parcial' }), true)
  assert.equal(divergeDoBuild(build, {}), false, 'API sem envelope não é divergência')
  assert.equal(divergeDoBuild(build, null), false)
})

test('a resposta de /api/legislatura traz o status do arquivo; sem ele, não se dá o ranking por congelado', () => {
  const r = lerRespostaLegislatura({ corrente: l58, arquivadas: [{ numero: 57, inicio: '2023-02-01', fim: '2027-01-31' }, { ...a57, numero: 56, status: 'encerrada' }] })
  assert.equal(r.arquivadas[0].status, 'fechando')
  assert.equal(r.arquivadas[1].status, 'encerrada')
  assert.equal(r.arquivadas[0].fechamentoPrevisto, '')
})

test('fechadaEm vira o dia de Brasília, venha como data ou como instante', () => {
  assert.equal(diaDeBrasilia('2027-02-21'), '2027-02-21')
  assert.equal(diaDeBrasilia('2027-02-21T03:20:00.000Z'), '2027-02-21')
  // 01h UTC ainda é o dia anterior em Brasília (UTC-3).
  assert.equal(diaDeBrasilia('2027-02-21T01:00:00.000Z'), '2027-02-20')
  const r = lerRespostaLegislatura({ corrente: l58, arquivadas: [{ ...a57, status: 'encerrada', fechadaEm: '2027-02-21T03:20:00.000Z', csvSha256: 'abc' }] })
  assert.equal(r.arquivadas[0].fechadaEm, '2027-02-21')
  assert.equal(r.arquivadas[0].csvSha256, 'abc')
})

test('o arquivo vira uma legislatura em fase plena, com os anos que ela toca', () => {
  assert.deepEqual(anosDoPeriodo(a57), [2023, 2024, 2025, 2026, 2027])
  const c = comoCorrente({ ...a57, csvSha256: null })
  assert.equal(c.numero, 57)
  assert.equal(c.fase, 'plena')
  assert.equal(c.publicaNota, true)
  assert.equal(c.mesesMinPosicao, 24)
  assert.equal(somarMeses('2023-02-01', 24), '2025-02-01')
})

test('textos do arquivo: em fechamento não diz "resultado final" nem fala em congelamento já feito', () => {
  assert.equal(tituloDoArquivo({ ...a57, status: 'encerrada' }), '57ª Legislatura (2023–2027): resultado final')
  assert.equal(tituloDoArquivo(a57), '57ª Legislatura (2023–2027): ranking em fechamento')
  assert.doesNotMatch(aberturaDoArquivo(a57), /congelou|não mudam/)
  const feita = aberturaDoArquivo({ ...a57, status: 'encerrada', fechadaEm: '2027-02-21' })
  assert.match(feita, /congelou em 21 de fevereiro de 2027/)
  assert.match(topoDeputadoArquivado(a57, '2027-02-21'), /congelados em 21 de fevereiro de 2027/)
})

test('arquivada sem número, início ou fim para o build em vez de publicar "undefined"', () => {
  const corpo = (arq: object) => ({ corrente: l58, arquivadas: [arq] })
  assert.throws(() => lerRespostaLegislatura(corpo({ ...a57, fim: undefined })), /sem início ou fim/)
  assert.throws(() => lerRespostaLegislatura(corpo({ ...a57, inicio: '1/2/2023' })), /sem início ou fim/)
  assert.throws(() => lerRespostaLegislatura(corpo({ ...a57, numero: undefined })), /sem número/)
  assert.equal(lerRespostaLegislatura(corpo({ ...a57, csvSha256: 'h' })).arquivadas[0].csvSha256, 'h')
})

