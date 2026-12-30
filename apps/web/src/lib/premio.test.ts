import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  agrupar, distribuicaoPartidaria, urlDaPlanilha, caminhoDaConferencia, caminhoDoPremiado, dataOficialDoPremio, diaEMes, getCertificado, getPremio, legislaturaDoCodigo, legislaturasDoPremio,
  lerCodigo, normalizarCodigo, posicaoGeral, revogacaoDaCategoria, rotuloDoValor, textoConcorrentes, textoDaRevogacao, versaoPorExtenso,
} from './premio'
import type { CategoriaPremio, CertificadoRevogado } from './types'

const LEGISLATURAS = {
  corrente: { numero: 57, inicio: '2023-02-01', fim: '2027-01-31' },
  arquivadas: [{ numero: 56, inicio: '2019-02-01', fim: '2023-01-31' }],
} as unknown as Parameters<typeof legislaturasDoPremio>[0]

test('a data oficial é 30 de novembro do quarto ano da legislatura', () => {
  assert.equal(dataOficialDoPremio({ inicio: '2023-02-01' }), '2026-11-30')
  assert.equal(dataOficialDoPremio({ inicio: '2027-02-01' }), '2030-11-30')
  assert.equal(diaEMes('2026-11-30'), '30/11')
})

test('o código aceita minúsculas, espaços e hífen fora do lugar, como na API', () => {
  assert.equal(normalizarCodigo('  oc57 4f8k-2m9q '), 'OC57-4F8K2M9Q')
  assert.equal(normalizarCodigo('OC574F8K2M9Q'), 'OC57-4F8K2M9Q')
  assert.equal(normalizarCodigo('0c57-ol1i0000'), 'OC57-01110000', 'O vale zero; I e L valem um')
  assert.equal(normalizarCodigo('OC57-ABCDEFGU'), null, 'o alfabeto não tem U')
  assert.equal(normalizarCodigo('OC57-1234567'), null)
  assert.equal(normalizarCodigo('OC57-123456789'), null)
  assert.equal(normalizarCodigo(''), null)
  assert.equal(normalizarCodigo('certificado'), null)
  assert.equal(legislaturaDoCodigo('OC57-4F8K2M9Q'), 57)
})

test('o endereço que o QR traz vale como código', () => {
  assert.equal(lerCodigo('https://exemplo.test/premiacao/verificar/?codigo=OC57-4F8K2M9Q'), 'OC57-4F8K2M9Q')
  assert.equal(lerCodigo('exemplo.test/premiacao/verificar/?a=1&codigo=oc57%2D4f8k2m9q#x'), 'OC57-4F8K2M9Q')
  assert.equal(lerCodigo('oc57 4f8k 2m9q'), 'OC57-4F8K2M9Q')
  assert.equal(lerCodigo('https://exemplo.test/premiacao/verificar/'), null)
})

test('as categorias saem pelos quatro eixos, na ordem recebida', () => {
  const c = (id: string, eixo: CategoriaPremio['eixo']): CategoriaPremio => ({ id, eixo, titulo: id, descricao: '', recorte: null, concorrentes: 0, podio: [] })
  const g = agrupar([c('geral', 'geral'), c('regiao-n', 'regiao'), c('estado-ac', 'estado'), c('estado-ap', 'estado'), c('dimensao-cota', 'dimensao')])
  assert.equal(g.geral?.id, 'geral')
  assert.deepEqual(g.estados.map((x) => x.id), ['estado-ac', 'estado-ap'])
  assert.equal(g.regioes.length, 1)
  assert.equal(g.dimensoes.length, 1)
  assert.equal(agrupar([]).geral, null)
})

test('a posição geral sai com o total de concorrentes e a faixa', () => {
  assert.equal(posicaoGeral({ posicaoGeral: 3, faixa: [3, 9], meses: 46 }, 505), '3º de 505, entre 3º e 9º')
  assert.equal(posicaoGeral({ posicaoGeral: 1, faixa: [1, 1], meses: 46 }, 505), '1º de 505, faixa: só 1º')
  assert.equal(posicaoGeral({ posicaoGeral: 7, faixa: null, meses: 46 }, 505), '7º de 505, faixa não calculada')
  assert.equal(textoConcorrentes(1), '1 concorrente')
  assert.equal(textoConcorrentes(505), '505 concorrentes')
})

test('o rótulo do valor diz se é a nota do índice ou a de uma dimensão', () => {
  assert.equal(rotuloDoValor({ id: 'dimensao-cota', titulo: 'Menor uso da cota' }), 'Nota em uso da cota')
  assert.equal(rotuloDoValor({ id: 'dimensao-efetividade', titulo: 'Efetividade' }), 'Nota em efetividade')
  assert.equal(rotuloDoValor({ id: 'dimensao-nova', titulo: 'Outra Dimensão' }), 'Nota em outra dimensão', 'dimensão que o site não conhece: vale o título')
  assert.match(rotuloDoValor({ id: 'estado-sp', titulo: 'Destaque São Paulo' }), /^Nota do /)
})

test('a categoria com certificado revogado leva a marca com a data e o motivo; sem revogação, nada', () => {
  const revogados: CertificadoRevogado[] = [
    { categoria: 'dimensao-cota', codigo: 'OC57-7T3X5B1N', revogadoEm: '2027-01-05T15:00:00.000Z', motivo: 'Nome da categoria grafado com erro' },
  ]
  assert.equal(revogacaoDaCategoria([], 'dimensao-cota'), null)
  assert.equal(revogacaoDaCategoria(undefined, 'dimensao-cota'), null, 'resposta de API anterior ao campo')
  assert.equal(revogacaoDaCategoria(revogados, 'geral'), null, 'só a categoria atingida leva a marca')
  assert.equal(revogacaoDaCategoria(revogados, 'dimensao-cota', 2), null, 'revogação sem lugar é do primeiro')
  const segundo = { ...revogados[0], categoria: 'geral', lugar: 2 }
  assert.equal(revogacaoDaCategoria([segundo], 'geral'), null, 'a revogação do segundo lugar não marca o primeiro')
  assert.equal(revogacaoDaCategoria([segundo], 'geral', 2), segundo)
  const r = revogacaoDaCategoria(revogados, 'dimensao-cota')
  assert.equal(r?.codigo, 'OC57-7T3X5B1N')
  assert.equal(textoDaRevogacao(r!), 'Certificado revogado em 05/01/2027. Motivo: Nome da categoria grafado com erro.')
  assert.equal(
    textoDaRevogacao({ revogadoEm: '2027-01-06T01:30:00.000Z', motivo: ' Emitido em duplicidade. ' }),
    'Certificado revogado em 05/01/2027. Motivo: Emitido em duplicidade.',
    'a data é a de Brasília',
  )
  assert.equal(textoDaRevogacao({ revogadoEm: '2027-01-05T15:00:00.000Z', motivo: '' }), 'Certificado revogado em 05/01/2027. Motivo: não informado.')
  assert.equal(caminhoDaConferencia('OC57-7T3X5B1N'), '/premiacao/verificar/?codigo=OC57-7T3X5B1N')
})

test('a versão da metodologia sai por extenso', () => {
  assert.equal(versaoPorExtenso('v1'), 'Versão 1')
  assert.equal(versaoPorExtenso('v1.1'), 'Versão 1.1')
  assert.equal(versaoPorExtenso('revisão 2027'), 'revisão 2027')
})

test('o perfil do premiado é o da legislatura do build ou o do arquivo; fora disso, não há página', () => {
  assert.equal(caminhoDoPremiado(10, 57, LEGISLATURAS), '/deputado/10/')
  assert.equal(caminhoDoPremiado(10, 56, LEGISLATURAS), '/legislatura/56/deputado/10/')
  assert.equal(caminhoDoPremiado(10, 58, LEGISLATURAS), null)
  assert.deepEqual(legislaturasDoPremio(LEGISLATURAS), [57, 56])
})

test('404 é "não divulgado" e "não encontrado"; outra falha sobe como erro', async () => {
  const original = globalThis.fetch
  const pedidos: string[] = []
  let responder: (url: string) => Response = () => new Response('{}', { status: 404 })
  globalThis.fetch = (async (url: RequestInfo | URL) => {
    pedidos.push(String(url))
    return responder(String(url))
  }) as typeof fetch
  try {
    assert.equal(await getPremio([57, 56]), null)
    assert.deepEqual(pedidos.map((u) => u.replace(/^.*\/api\//, '/api/')), ['/api/premio?legislatura=57', '/api/premio?legislatura=56'])

    const premio = { legislatura: 56, categorias: [], populacao: { avaliados: 1, referencia: 1, concorrentes: 1 }, periodo: { inicio: '2019-02-01', fim: '2022-11-30' }, revogados: [] }
    responder = (url) => (url.endsWith('=56') ? new Response(JSON.stringify(premio), { status: 200 }) : new Response('{}', { status: 404 }))
    assert.equal((await getPremio([57, 56]))?.legislatura, 56)

    responder = () => new Response('{}', { status: 500 })
    await assert.rejects(getPremio([57, 56]))
    await assert.rejects(getCertificado('OC57-4F8K2M9Q'))

    responder = () => new Response(JSON.stringify({ sem: 'contrato' }), { status: 200 })
    await assert.rejects(getPremio([57]))

    responder = () => new Response('{}', { status: 404 })
    assert.equal(await getCertificado('OC57-00000000'), null)
  } finally {
    globalThis.fetch = original
  }
})

test('premiados por partido: só o primeiro lugar conta, e cada deputado conta uma vez', () => {
  const p = (lugar: number, deputadoId: number, partido: string) => ({ lugar, deputadoId, partido }) as unknown as CategoriaPremio['podio'][number]
  const linhas = distribuicaoPartidaria([
    { podio: [p(1, 1, 'ABC'), p(2, 9, 'XYZ')] },
    { podio: [p(1, 1, 'ABC')] },
    { podio: [p(1, 2, 'DEF')] },
    { podio: [p(1, 3, 'DEF')] },
    { podio: [p(1, 4, '')] },
    { podio: [p(1, 5, 'S.PART.')] },
    { podio: [] },
  ])
  assert.deepEqual(linhas, [
    { partido: 'DEF', premiados: 2, categorias: 2 },
    { partido: 'Sem partido', premiados: 2, categorias: 2 },
    { partido: 'ABC', premiados: 1, categorias: 2 },
  ])
  assert.deepEqual(distribuicaoPartidaria([]), [])
  assert.match(urlDaPlanilha(57), /\/api\/premio\.csv\?legislatura=57$/)
})
