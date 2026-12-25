/** Etapa pela tramitação oficial na apuração com corte anterior ao dia do cálculo. Propostas e eventos inventados; nada vai à rede. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { andamentos, etapaDoEvento, EVENTOS_DE_ETAPA, precisamDeTramitacao } from '../src/calculo/etapas'
import { API_URL, clienteUmPorVez, coletarTramitacoes, MAXIMO_DE_TRAMITACOES } from '../src/fontes/api-camara'
import { abrirFontes, caminhoFontes, type BancoFontes } from '../src/fontes/banco'
import { FonteIndisponivel } from '../src/fontes/http'
import { aprovar, divulgar, hashDaApuracao, idDaEdicao, lerEdicao, premioDivulgado } from '../src/premio/edicoes'
import type { DadosCertificado } from '../src/premio/tipos'
import { abrirRankings, linhasDoRanking } from '../src/rankings/banco'
import { calcularEGravar, montarRanking } from '../src/rankings/calcular'
import { caminhoRankings } from '../src/runtime/node/ambiente'
import { apurarPremio, relatorio } from '../src/runtime/node/premio'
import { legislatura } from '../src/services/legislatura'
import { bancoFicticio } from './apoio'

const L57 = legislatura(57)
const ID = idDaEdicao(L57)
const CORTE = '2026-11-30'
const JANELA = { inicio: L57.inicio, fim: CORTE }
const relogio = (dia: string) => ({ ENVIRONMENT: 'development', RELOGIO_SIMULADO: `${dia}T12:00:00-03:00` })
const DEPOIS = relogio('2026-12-10')
const falso = async (d: DadosCertificado) => Buffer.from(`%PDF-1.7 ${d.codigo} ${d.categoria.id}`)

interface Evento { dataHora: string; tipo: number; nome: string; orgao: string }
interface Ficticia { id: number; situacao: [number, string]; orgao: string; statusEm: string; eventos: Evento[]; semDeputado?: true }

const ev = (dataHora: string, tipo: number, nome: string, orgao = 'MESA'): Evento => ({ dataHora, tipo, nome, orgao })
const APRESENTACAO = ev('2025-03-10T10:00', 100, 'Apresentação de Proposição')
const NORMA: [number, string] = [1140, 'Transformado em Norma Jurídica']
const NO_SENADO: [number, string] = [926, 'Aguardando Apreciação pelo Senado Federal']

/** Todas apresentadas em 10/03/2025 pelo deputado 1 e com o último andamento depois do corte de 30/11/2026. */
const P = {
  normaAntiga: {
    id: 700001, situacao: NORMA, orgao: 'MESA', statusEm: '2026-12-08T21:23:45',
    eventos: [APRESENTACAO, ev('2025-07-25T00:00', 1012, 'Transformado em Norma Jurídica com Veto Parcial'), ev('2026-12-08T21:23', 100, 'Apresentação de Proposição')],
  },
  normaDeDezembro: { id: 700002, situacao: NORMA, orgao: 'MESA', statusEm: '2026-12-08T17:34:23', eventos: [APRESENTACAO, ev('2026-12-05T00:00', 251, 'Transformação em Norma Jurídica')] },
  // O evento diz norma, a situação de hoje só prova a etapa 2: vale o teto.
  noSenado: { id: 700003, situacao: NO_SENADO, orgao: 'MESA', statusEm: '2026-12-09T10:00:00', eventos: [APRESENTACAO, ev('2026-10-01T00:00', 251, 'Transformação em Norma Jurídica')] },
  urgencia: {
    id: 700004, situacao: [924, 'Pronta para Pauta'], orgao: 'PLEN', statusEm: '2026-12-01T18:39:56',
    eventos: [APRESENTACAO, ev('2026-10-13T13:55', 196, 'Aprovação de Urgência (154, 155 ou 64 CF)', 'PLEN'), ev('2026-12-01T18:39', 501, 'Recebimento - Relator(a)')],
  },
  apensada: { id: 700005, situacao: [925, 'Tramitando em Conjunto'], orgao: 'PLEN', statusEm: '2026-12-05T10:00:00', eventos: [APRESENTACAO, ev('2026-10-13T13:55', 251, 'Transformação em Norma Jurídica')] },
  conclusiva: {
    id: 700006, situacao: NO_SENADO, orgao: 'MESA', statusEm: '2026-12-08T17:34:23',
    eventos: [APRESENTACAO, ev('2026-08-20T10:00', 600, 'Encerramento de Prazo', 'CCJC'), ev('2026-09-01T22:56', 600, 'Encerramento de Prazo'), ev('2026-12-08T00:00', 190, 'Expedição de Documento')],
  },
  doExecutivo: { id: 700007, situacao: NORMA, orgao: 'MESA', statusEm: '2026-12-08T10:00:00', eventos: [APRESENTACAO, ev('2025-07-25T00:00', 251, 'Transformação em Norma Jurídica')], semDeputado: true },
} satisfies Record<string, Ficticia>
const TODAS: Ficticia[] = Object.values(P)
/** As que pedem consulta: situação de prova datada depois do corte, acima da etapa contada, com deputado como primeiro autor. */
const PEDIDAS = [700001, 700002, 700003, 700004, 700006]
const urlDe = (id: number) => `${API_URL}/proposicoes/${id}/tramitacoes`

function banco(): BancoFontes {
  const db = bancoFicticio()
  for (const p of TODAS) {
    db.prepare(
      `INSERT INTO proposicoes (id, arquivo_ano, sigla, cod_tipo, numero, ano, ementa, apresentacao, orgao, situacao_id, situacao, status_em) VALUES (?, 2025, 'PL', 139, ?, 2025, 'Projeto fictício', ?, ?, ?, ?, ?)`,
    ).run(p.id, p.id, APRESENTACAO.dataHora, p.orgao, p.situacao[0], p.situacao[1], p.statusEm)
    db.prepare(`INSERT INTO autores (proposicao_id, arquivo_ano, deputado_id, tipo_autor, nome, ordem, proponente) VALUES (?, 2025, ?, ?, ?, 1, 1)`)
      .run(p.id, p.semDeputado ? null : 1, p.semDeputado ? 'Órgão do Poder Executivo' : 'Deputado(a)', p.semDeputado ? 'Poder Executivo' : 'Deputado 01')
  }
  return db
}

/** A fonte de mentira: responde a lista de cada proposta como a API, com os campos que a apuração não guarda. */
function fonte(o: { status?: number; corpo?: (p: Ficticia) => unknown } = {}) {
  const pedidos: string[] = []
  const pausas: number[] = []
  let abertos = 0
  let simultaneos = 0
  const buscar = (async (entrada: Parameters<typeof fetch>[0]) => {
    const url = String(entrada)
    pedidos.push(url)
    simultaneos = Math.max(simultaneos, ++abertos)
    await new Promise((r) => setImmediate(r))
    abertos--
    if (o.status) return new Response('recusado', { status: o.status })
    const p = TODAS.find((x) => urlDe(x.id) === url)
    if (!p) return new Response('{}', { status: 404 })
    const corpo = o.corpo?.(p) ?? {
      dados: p.eventos.map((e, i) => ({
        dataHora: e.dataHora, sequencia: i + 1, siglaOrgao: e.orgao, uriOrgao: 'https://exemplo.test/orgao', regime: 'Ordinário', descricaoTramitacao: e.nome,
        codTipoTramitacao: String(e.tipo), descricaoSituacao: p.situacao[1], codSituacao: p.situacao[0], despacho: 'Despacho que cita Fulano de Tal', ambito: 'Regimental',
      })),
      links: [{ rel: 'self', href: url }],
    }
    return new Response(JSON.stringify(corpo), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as typeof fetch
  const semEspera = async () => {}
  const cliente = (pastaCache?: string) => clienteUmPorVez({ buscar, esperar: semEspera, pastaCache })
  return { cliente, pedidos, pausas, esperar: async (ms: number) => { pausas.push(ms) }, simultaneos: () => simultaneos }
}

const etapas = (m: ReturnType<typeof andamentos>) => Object.fromEntries(TODAS.map((p) => [p.id, m.get(p.id)!.etapa]))

test('tabela de eventos: só os tipos medidos com 95% de acerto e 10 casos', () => {
  assert.deepEqual(EVENTOS_DE_ETAPA.map((r) => [r.tipo, r.orgao ?? null, r.etapa]), [[251, null, 4], [1012, null, 4], [600, 'MESA', 2]])
  assert.equal(etapaDoEvento(251, 'MESA'), 4)
  assert.equal(etapaDoEvento(1012, 'SERAU(SGM)'), 4)
  assert.equal(etapaDoEvento(600, 'MESA'), 2)
  assert.equal(etapaDoEvento(600, 'CCJC'), null, 'prazo encerrado em comissão é o de emendas')
  for (const [tipo, orgao] of [[196, 'PLEN'], [128, 'MESA'], [1013, 'MESA'], [190, 'MESA'], [113, 'MESA'], [239, 'CCJC']] as const) assert.equal(etapaDoEvento(tipo, orgao), null, `${tipo} ficou de fora`)
  assert.equal(etapaDoEvento(null, null), null)
})

test('corte anterior ao dia do cálculo: a etapa sai do evento datado, com teto na situação de hoje', async () => {
  const db = banco()
  const zeradas = { 700001: 0, 700002: 0, 700003: 0, 700004: 0, 700005: 0, 700006: 0, 700007: 0 }
  assert.deepEqual(etapas(andamentos(db, JANELA)), zeradas, 'sem a tramitação, o andamento de dezembro apaga a prova da norma de 2025')
  assert.deepEqual(precisamDeTramitacao(db, JANELA), PEDIDAS, 'a apensada e a que não é de deputado não pedem consulta')
  assert.throws(() => andamentos(db, JANELA, { pelaTramitacao: true }), /apuração interrompida: falta a tramitação oficial de 5 proposta\(s\) \(700001, 700002, 700003, 700004, 700006\)/)

  const f = fonte()
  const r = await coletarTramitacoes(db, f.cliente(), PEDIDAS, 0, { esperar: f.esperar })
  assert.deepEqual(r, { propostas: 5, daRede: 5, doDisco: 0 })
  assert.deepEqual(f.pedidos, PEDIDAS.map(urlDe), 'uma consulta por proposta, na ordem')
  assert.equal(f.simultaneos(), 1, 'um pedido por vez')
  assert.deepEqual(f.pausas, [1000, 1000, 1000, 1000, 1000], 'um segundo depois de cada ida à fonte')
  // A apensada não é consultada; mesmo com a lista no banco, não ganha etapa: só conta a etapa própria.
  db.prepare(`INSERT INTO tramitacoes (proposicao_id, sequencia, data_hora, orgao, tipo_id, tipo) VALUES (700005, 2, '2026-10-13T13:55', 'MESA', 251, 'Transformação em Norma Jurídica')`).run()

  const m = andamentos(db, JANELA, { pelaTramitacao: true })
  assert.deepEqual(etapas(m), { 700001: 4, 700002: 0, 700003: 2, 700004: 0, 700005: 0, 700006: 2, 700007: 0 })
  assert.deepEqual(m.get(700001)!.evidencias, [{ etapa: 4, data: '2025-07-25', origem: 'tramitacao', descricao: 'Tramitação oficial, MESA: Transformado em Norma Jurídica com Veto Parcial' }])
  assert.deepEqual(m.get(700002)!.evidencias, [], 'norma de 05/12: evento depois do corte não conta')
  assert.deepEqual(m.get(700003)!.evidencias.map((e) => [e.etapa, e.data]), [[2, '2026-10-01']], 'a etapa não passa da que a situação de hoje prova')
  assert.deepEqual(m.get(700004)!.evidencias, [], 'aprovação de urgência não entrou na tabela')
  assert.deepEqual(m.get(700006)!.evidencias.map((e) => [e.etapa, e.data, e.descricao]), [[2, '2026-09-01', 'Tramitação oficial, MESA: Encerramento de Prazo']])
  assert.deepEqual(etapas(andamentos(db, JANELA)), zeradas, 'sem a opção, a lista coletada não muda nada')

  const calculo = montarRanking(db, L57, DEPOIS, { simulacoes: 20, corte: CORTE })
  assert.deepEqual(calculo.etapasPelaTramitacao?.map((p) => [p.id, p.sigla, p.numero, p.ano, p.antes, p.etapa, p.data]), [
    [700001, 'PL', 700001, 2025, 0, 4, '2025-07-25'], [700003, 'PL', 700003, 2025, 0, 2, '2026-10-01'], [700006, 'PL', 700006, 2025, 0, 2, '2026-09-01'],
  ])
  const dep1 = calculo.linhas.find((l) => l.avaliacao.deputadoId === 1)!.avaliacao
  assert.deepEqual([dep1.normas, dep1.aprovadas], [2, 4], 'a norma do banco fictício e a 700001; mais as duas aprovadas')
  assert.deepEqual(db.prepare(`SELECT etapa, evidencia_data, evidencia FROM andamentos WHERE proposicao_id = 700001`).get(),
    { etapa: 4, evidencia_data: '2025-07-25', evidencia: 'Tramitação oficial, MESA: Transformado em Norma Jurídica com Veto Parcial' })
})

test('sem corte, ou com corte no dia do cálculo, o caminho é o do site: nada depende da tramitação', () => {
  const db = banco()
  const semCorte = montarRanking(db, L57, DEPOIS, { simulacoes: 20 })
  assert.deepEqual(Object.keys(semCorte), ['linhas', 'dadosAte'])
  assert.equal(JSON.stringify(montarRanking(db, L57, DEPOIS, { simulacoes: 20, corte: '2026-12-10' })), JSON.stringify(semCorte))
  assert.deepEqual(db.prepare(`SELECT etapa, evidencia FROM andamentos WHERE proposicao_id = 700001`).get(), { etapa: 4, evidencia: 'Transformada em norma jurídica' })
  assert.equal((db.prepare(`SELECT count(*) AS n FROM tramitacoes`).get() as { n: number }).n, 0)
  assert.throws(() => montarRanking(db, L57, DEPOIS, { simulacoes: 20, corte: CORTE }), /falta a tramitação oficial de 5 proposta/, 'com corte anterior, sem a coleta o cálculo para')
})

test('falha da fonte interrompe a coleta: recusa sem nova tentativa, erro de servidor, lista quebrada e teto', async () => {
  for (const status of [429, 403]) {
    const db = banco()
    const f = fonte({ status })
    await assert.rejects(coletarTramitacoes(db, f.cliente(), PEDIDAS, 0, { esperar: f.esperar }),
      (err: unknown) => err instanceof FonteIndisponivel && new RegExp(`HTTP ${status}\\) na proposta 700001: coleta interrompida`).test(err.message))
    assert.deepEqual(f.pedidos, [urlDe(700001)], `${status}: um pedido só, sem repetir nem seguir para a próxima`)
    assert.equal((db.prepare(`SELECT count(*) AS n FROM coletas WHERE fonte = 'tramitacoes'`).get() as { n: number }).n, 0)
  }
  const quebrada = fonte({ status: 500 })
  await assert.rejects(coletarTramitacoes(banco(), quebrada.cliente(), PEDIDAS, 0, { esperar: quebrada.esperar }), /tramitação da proposta 700001: .*HTTP 500 depois de 3 tentativas/)
  assert.equal(quebrada.pedidos.length, 3)

  const db = banco()
  const vazia = fonte({ corpo: (p) => ({ dados: p.id === 700002 ? [] : p.eventos.map((e, i) => ({ dataHora: e.dataHora, sequencia: i + 1, siglaOrgao: e.orgao, codTipoTramitacao: String(e.tipo), descricaoTramitacao: e.nome })) }) })
  await assert.rejects(coletarTramitacoes(db, vazia.cliente(), PEDIDAS, 0, { esperar: vazia.esperar }), /tramitação da proposta 700002: lista vazia/)
  assert.throws(() => andamentos(db, JANELA, { pelaTramitacao: true }), /falta a tramitação oficial de 4 proposta/, 'a que veio antes da falha não basta')

  const muitas = fonte()
  await assert.rejects(coletarTramitacoes(db, muitas.cliente(), Array.from({ length: MAXIMO_DE_TRAMITACOES + 1 }, (_, i) => i + 1), 0), /acima do teto de 300/)
  assert.deepEqual(muitas.pedidos, [])
})

test('apuração inteira: fonte recusada não grava edição; depois a lista fica na edição, o cache evita nova consulta e a resposta pública não muda', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'tramitacoes-'))
  const digerir = (b: Buffer) => createHash('sha256').update(b).digest('hex')
  try {
    mkdirSync(join(raiz, 'dados'))
    const arquivo = caminhoFontes(raiz, 57)
    writeFileSync(arquivo, banco().serialize())
    const antes = digerir(readFileSync(arquivo))
    const rankings = abrirRankings(caminhoRankings(raiz))
    const site = calcularEGravar(banco(), rankings, L57, DEPOIS, { simulacoes: 20 })
    const doSite = linhasDoRanking(rankings, site.id)

    const recusada = fonte({ status: 429 })
    await assert.rejects(apurarPremio(raiz, rankings, L57, DEPOIS, { simulacoes: 20, cliente: recusada.cliente(), esperar: recusada.esperar }), FonteIndisponivel)
    assert.equal(lerEdicao(rankings, ID), null, 'não se apura com buraco')
    assert.deepEqual(readdirSync(join(raiz, 'tmp')), [])

    const f = fonte()
    const pasta = join(raiz, 'cache', 'api')
    const avisos: string[] = []
    const e = await apurarPremio(raiz, rankings, L57, DEPOIS, { simulacoes: 20, cliente: f.cliente(pasta), esperar: f.esperar, log: (m) => avisos.push(m) })
    assert.deepEqual(avisos, ['tramitação oficial de 5 propostas: 5 pedidos à fonte, 0 respostas do disco'])
    assert.deepEqual(e.etapasPelaTramitacao, [
      { id: 700001, sigla: 'PL', numero: 700001, ano: 2025, antes: 0, etapa: 4, data: '2025-07-25', evento: 'Tramitação oficial, MESA: Transformado em Norma Jurídica com Veto Parcial' },
      { id: 700003, sigla: 'PL', numero: 700003, ano: 2025, antes: 0, etapa: 2, data: '2026-10-01', evento: 'Tramitação oficial, MESA: Transformação em Norma Jurídica' },
      { id: 700006, sigla: 'PL', numero: 700006, ano: 2025, antes: 0, etapa: 2, data: '2026-09-01', evento: 'Tramitação oficial, MESA: Encerramento de Prazo' },
    ])
    assert.equal(hashDaApuracao(e), e.sha256)
    assert.match(relatorio(e), /etapa provada pela tramitação oficial em 3 propostas:\n {2}PL 700001\/2025 \(700001\): da etapa 0 para a 4 em 2025-07-25; Tramitação oficial, MESA: Transformado/)
    assert.equal(digerir(readFileSync(arquivo)), antes, 'o banco das fontes ficou igual, byte a byte: a lista só entra na cópia')
    assert.deepEqual(linhasDoRanking(rankings, site.id), doSite, 'o ranking do site não mudou')
    assert.deepEqual(readdirSync(join(raiz, 'tmp')), [])

    // No cache em disco fica só o que a apuração usa.
    const guardado = readdirSync(pasta, { recursive: true }).map(String).filter((n) => n.endsWith('.gz')).map((n) => gunzipSync(readFileSync(join(pasta, n))).toString('utf8'))
    assert.equal(guardado.length, 5)
    for (const texto of guardado) assert.ok(!/Fulano|despacho|codSituacao|descricaoSituacao/.test(texto) && /codTipoTramitacao/.test(texto), texto.slice(0, 200))

    const outra = await apurarPremio(raiz, rankings, L57, DEPOIS, { simulacoes: 20, cliente: f.cliente(pasta), esperar: f.esperar, log: (m) => avisos.push(m) })
    assert.equal(avisos[1], 'tramitação oficial de 5 propostas: 0 pedidos à fonte, 5 respostas do disco')
    assert.equal(f.pedidos.length, 5, 'a segunda apuração não voltou à fonte')
    assert.equal(outra.sha256, e.sha256)

    const leitura = abrirFontes(arquivo, { somenteLeitura: true })
    await aprovar(rankings, leitura, ID, DEPOIS, falso)
    leitura.close()
    divulgar(rankings, ID, DEPOIS)
    const publico = premioDivulgado(rankings, 57)!
    assert.ok(!('etapasPelaTramitacao' in publico), 'a lista de auditoria não vai para a resposta pública')
    assert.equal(publico.sha256, e.sha256)
    rankings.close()
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})
