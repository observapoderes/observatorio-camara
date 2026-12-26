import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { calcularBrutos, presidentesDaCamara } from '../src/calculo/brutos'
import { criarApp } from '../src/api/app'
import { enderecoDaCamara } from '../src/api/consultas'
import { criarLimitePorJanela, criarMemoria, redeDoIp } from '../src/api/limite'
import type { Lista, RespostaDeputado, RespostaDespesas, RespostaFontes, RespostaLegislatura, RespostaRanking, RespostaVotacoes } from '../src/contrato'
import { abrirRankings } from '../src/rankings/banco'
import { calcularEGravar, montarRanking } from '../src/rankings/calcular'
import { COLUNAS, montarCsv, protegerFormula } from '../src/rankings/csv'
import { copiarBanco } from '../src/runtime/node/copiar-banco'
import { pendentes } from '../src/runtime/node/rotina'
import { legislatura } from '../src/services/legislatura'
import { bancoFicticio } from './apoio'

const L57 = legislatura(57)
const relogio = (dia: string) => ({ ENVIRONMENT: 'development', RELOGIO_SIMULADO: `${dia}T12:00:00-03:00` })

function cenario(dia = '2024-06-10', limitePorMinuto = 10_000) {
  const fontes = bancoFicticio()
  const rankings = abrirRankings(':memory:')
  calcularEGravar(fontes, rankings, L57, relogio(dia), { simulacoes: 50 })
  const app = criarApp({ rankings, fontes: (n) => (n === 57 ? fontes : null), relogio: relogio(dia), limitePorMinuto })
  const pedir = async <T>(caminho: string, status = 200): Promise<T> => {
    const r = await app.request(caminho)
    assert.equal(r.status, status, `${caminho}: ${await r.clone().text().then((t) => t.slice(0, 200))}`)
    return await r.json() as T
  }
  return { fontes, rankings, app, pedir }
}

test('ranking: envelope, ordem por posição e as contagens fictícias', async () => {
  const { pedir } = cenario()
  const r = await pedir<RespostaRanking>('/api/ranking')
  assert.equal(r.legislatura, 57)
  assert.equal(r.fase, 'plena')
  assert.equal(r.arquivo, null)
  assert.equal(r.total, 12)
  assert.equal(r.comPosicao, 12)
  assert.equal(r.dadosAte, '2024-06-10')
  assert.deepEqual(r.data.map((l) => l.posicao), Array.from({ length: 12 }, (_, i) => i + 1))
  const d3 = r.data.find((l) => l.deputadoId === 3)!
  assert.equal(d3.proposicoes, 3)
  assert.equal(d3.normas, 1)
  assert.equal(d3.aprovadas, 1)
  assert.equal(d3.relatorias, 2, 'matéria do lote e matéria antiga contam; requerimento, não')
  assert.equal(d3.fiscalizacao, 3)
  assert.equal(d3.presenca, 89.5, '17 de 19 dias: o justificado sai da conta')
  assert.equal(d3.votacoes, 89.5)
  assert.equal(d3.comissoes, 50)
  assert.ok(d3.faixa![0] <= d3.posicao! && d3.posicao! <= d3.faixa![1])
})

test('perfil: o total de cada lista bate com a contagem do ranking', async () => {
  const { pedir } = cenario()
  for (const id of [1, 5, 12]) {
    const d = await pedir<RespostaDeputado>(`/api/deputado/${id}`)
    const l = <T>(nome: string) => pedir<T>(`/api/deputado/${id}/${nome}`)
    assert.equal((await l<Lista<unknown>>('proposicoes')).total, d.proposicoes)
    assert.equal((await l<Lista<unknown>>('relatorias')).total, d.relatorias)
    assert.equal((await l<Lista<unknown>>('fiscalizacao')).total, d.fiscalizacao)
    assert.equal((await l<Lista<unknown>>('discursos?ano=2023')).total, d.discursos)
    const normas = await l<Lista<unknown>>('proposicoes?etapa=4')
    assert.equal(normas.total, d.normas)
    const v = await l<RespostaVotacoes>('votacoes?ano=2023')
    const p = d.detalhe.participacao
    assert.equal(v.total - (v.resumo.Justificada ?? 0), p.votacoes)
    assert.equal(v.total - (v.resumo.Justificada ?? 0) - (v.resumo['Sem registro de voto'] ?? 0), p.votou)
    assert.equal(v.resumo.Presidiu, 1)
    assert.equal(v.resumo['Voto secreto'], 1)
    const g = await l<RespostaDespesas>('despesas?ano=2023')
    assert.equal(g.resumo.gasto, d.cotaGasto)
    assert.equal(g.resumo.gasto, 4 * (id * 1000 - 10))
  }
  const d1 = await pedir<RespostaDeputado>('/api/deputado/1')
  assert.deepEqual(d1.detalhe.cargos.map((c) => c.cargo), ['Presidente'])
  assert.equal(d1.perfil.paginaOficial, 'https://www.camara.leg.br/deputados/1')
  assert.ok(d1.medias)
})

test('pedidos sem sentido recebem 400 ou 404, sem detalhe interno', async () => {
  const { pedir } = cenario()
  for (const c of ['/api/deputado/abc', '/api/deputado/1/proposicoes?tipo=REQ', '/api/deputado/1/proposicoes?porPagina=1000', '/api/deputado/1/votacoes?ano=1999', '/api/deputado/1/despesas?pagina=-1', "/api/deputado/1/proposicoes?tipo='%20OR%201=1"]) {
    assert.ok((await pedir<{ erro: string }>(c, 400)).erro)
  }
  for (const c of ['/api/deputado/999', '/api/ranking?legislatura=58', '/api/ranking?legislatura=12', '/api/ranking?legislatura=abc', '/api/nada']) await pedir(c, 404)
  // O painel fica em /api/admin: sem configuração, responde 503 em qualquer caminho e não conta o que existe.
  await pedir('/api/admin/recalcular', 503)
})

test('cabeçalhos: só o site lê pelo navegador, com cache curto e ETag', async () => {
  const { app } = cenario()
  const r = await app.request('/api/ranking', { headers: { Origin: 'https://observacamara.org' } })
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://observacamara.org')
  assert.equal(r.headers.get('cache-control'), 'public, max-age=300')
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff')
  assert.equal((await app.request('/api/ranking', { headers: { 'If-None-Match': r.headers.get('etag')! } })).status, 304)
  const outro = await app.request('/api/ranking', { headers: { Origin: 'https://exemplo.test' } })
  assert.equal(outro.headers.get('access-control-allow-origin'), null)
})

test('limite de pedidos por visitante; /health fica de fora', async () => {
  const { app } = cenario('2024-06-10', 3)
  const r = async (ip: string, c = '/api/legislatura') => (await app.request(c, { headers: { 'cf-connecting-ip': ip } })).status
  assert.deepEqual([await r('192.0.2.1'), await r('192.0.2.1'), await r('192.0.2.1'), await r('192.0.2.1')], [200, 200, 200, 429])
  assert.equal(await r('192.0.2.2'), 200)
  assert.equal(await r('192.0.2.1', '/health'), 200)
  assert.equal(redeDoIp('2001:db8:1:2:aaaa::1'), redeDoIp('2001:db8:1:2:bbbb::9'))
  assert.equal(redeDoIp('2001:db8:1:2::1'), redeDoIp('2001:db8:1:ff::1'), 'o mesmo assinante pode ter um /56')
  assert.notEqual(redeDoIp('2001:db8:1:2::1'), redeDoIp('2001:db8:1:102::1'))
  const permitir = criarLimitePorJanela(1, 1000)
  assert.deepEqual([permitir('a', 0), permitir('a', 10), permitir('a', 2000)], [true, false, true])
})

test('pergunta repetida sai da memória; o teto geral protege o banco; recálculo renova a resposta', async () => {
  const { fontes, rankings } = cenario()
  const app = criarApp({ rankings, fontes: () => fontes, relogio: relogio('2024-06-10'), limiteGeral: 2 })
  const pedir = async (c: string) => app.request(c)
  const a = await pedir('/api/deputado/3/relatorias')
  const b = await pedir('/api/deputado/3/relatorias?lixo=1')
  assert.deepEqual([a.status, b.status, await a.text(), a.headers.get('etag')], [200, 200, await b.text(), b.headers.get('etag')])
  assert.equal(b.headers.get('content-type'), a.headers.get('content-type'))
  const planilha = await pedir('/api/ranking.csv')
  const deNovo = await pedir('/api/ranking.csv')
  assert.deepEqual(Buffer.from(await deNovo.arrayBuffer()), Buffer.from(await planilha.arrayBuffer()), 'com o BOM')
  assert.equal(deNovo.headers.get('content-disposition'), planilha.headers.get('content-disposition'))
  const cheio = await pedir('/api/deputado/4/relatorias')
  assert.deepEqual([cheio.status, cheio.headers.get('retry-after')], [503, '30'])
  assert.equal((await pedir('/api/deputado/3/relatorias')).status, 200, 'o que está na memória continua saindo')
  calcularEGravar(fontes, rankings, L57, relogio('2024-06-10'), { simulacoes: 5 })
  assert.equal((await pedir('/api/deputado/3/relatorias')).status, 503, 'ranking novo não usa a cópia antiga')
})

test('memória: prazo, teto de bytes e saída da menos pedida', () => {
  const m = criarMemoria(1000, 40)
  const r = (n: number) => ({ corpo: new Uint8Array(n), cabecalhos: {} })
  for (const k of ['a', 'b', 'c', 'd']) m.guardar(k, r(10), 0)
  assert.ok(m.ler('a', 1))
  m.guardar('e', r(10), 1)
  assert.deepEqual(['a', 'b', 'c', 'd', 'e'].map((k) => m.ler(k, 2) !== null), [true, false, true, true, true])
  assert.equal(m.ler('a', 1000), null)
  m.guardar('grande', r(11), 0)
  assert.equal(m.ler('grande', 1), null)
})

test('sem ranking ainda: site recebe lista vazia, não erro', async () => {
  const app = criarApp({ rankings: abrirRankings(':memory:'), fontes: () => null, relogio: relogio('2027-02-01') })
  const r = await (await app.request('/api/ranking')).json() as RespostaRanking
  assert.deepEqual([r.legislatura, r.fase, r.publicaNota, r.total, r.calculadoEm], [58, 'registros', false, 0, null])
  const h = await (await app.request('/health')).json() as { ok: boolean; atrasado: boolean }
  assert.deepEqual([h.ok, h.atrasado], [true, true])
  assert.equal((await app.request('/api/ranking.csv')).status, 404)
  assert.deepEqual((await (await app.request('/api/fontes')).json() as RespostaFontes).data, [])
  assert.equal((await (await app.request('/api/legislatura')).json() as RespostaLegislatura).corrente.notaAPartirDe, '2027-08-01')
})

test('planilha: BOM, ponto e vírgula, vírgula decimal e fórmula neutralizada', async () => {
  const { app, pedir } = cenario()
  const r = await app.request('/api/ranking.csv')
  assert.match(r.headers.get('content-disposition')!, /observatorio-da-camara-L57-2024-06-10\.csv/)
  const bytes = new Uint8Array(await r.arrayBuffer())
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf])
  const linhas = new TextDecoder().decode(bytes).trim().split('\r\n')
  assert.equal(linhas.length, 13)
  assert.equal(linhas[0].split(';').length, COLUNAS.length)
  assert.match(linhas[1], /^1;/)
  assert.equal(protegerFormula('=1+1'), "'=1+1")
  const { data } = await pedir<RespostaRanking>('/api/ranking')
  const csv = montarCsv([{ ...data[0], nome: '@A;B "C"', nota: 51.5 }], { calculadoEm: 'x', dadosAte: 'y', metodologia: 'v1', legislatura: 57 })
  assert.ok(csv.includes(`"'@A;B ""C"""`) && csv.includes(';51,5;'))
})

test('cálculo: mesma base, mesmo resultado; fonte que falta interrompe', () => {
  const db = bancoFicticio()
  const a = montarRanking(db, L57, relogio('2024-06-10'), { simulacoes: 50 })
  const b = montarRanking(db, L57, relogio('2024-06-10'), { simulacoes: 50 })
  assert.deepEqual(a, b)
  db.prepare(`DELETE FROM coletas WHERE fonte = 'discursos'`).run()
  assert.throws(() => montarRanking(db, L57, relogio('2024-06-10')), /falta coletar discursos/)
  const semSigepa = bancoFicticio()
  semSigepa.prepare(`UPDATE despesas SET tipo = 'TELEFONIA'`).run()
  assert.throws(() => montarRanking(semSigepa, L57, relogio('2024-06-10')), /SIGEPA/)
  const pelaMetade = bancoFicticio()
  pelaMetade.prepare(`DELETE FROM coletas WHERE fonte = 'despesas' AND chave IN ('3:2024', '4:2024')`).run()
  assert.throws(() => montarRanking(pelaMetade, L57, relogio('2024-06-10')), /cota incompleta, faltam 2/)
  const semDia = bancoFicticio()
  semDia.prepare(`INSERT INTO eventos (id, arquivo_ano, inicio, situacao, tipo) VALUES (1, 2024, '2024-05-07T14:00', 'Encerrada', 'Sessão Deliberativa')`).run()
  semDia.prepare(`INSERT INTO evento_orgaos (evento_id, arquivo_ano, orgao_id) VALUES (1, 2024, 180)`).run()
  assert.throws(() => montarRanking(semDia, L57, relogio('2024-06-10')), /presença de 1 dias/)
  assert.doesNotThrow(() => montarRanking(semDia, L57, relogio('2024-05-10'), { simulacoes: 5 }), 'lista de dias recentes pode ainda não existir')
})

test('prova de etapa fica guardada depois de andamento posterior; correção da fonte a apaga', () => {
  const db = bancoFicticio()
  const calcular = (dia: string) => montarRanking(db, L57, relogio(dia), { simulacoes: 0 }).linhas.find((l) => l.avaliacao.deputadoId === 1)!.avaliacao.normas
  assert.equal(calcular('2027-01-31'), 1)
  db.prepare(`UPDATE proposicoes SET status_em = '2027-02-10T10:00' WHERE id = 1000`).run()
  assert.equal(calcular('2027-02-11'), 1, 'ofício depois do fim da legislatura não tira a norma')
  db.prepare(`UPDATE proposicoes SET situacao_id = 923 WHERE id = 1000`).run()
  assert.equal(calcular('2027-02-12'), 1)

  const outro = bancoFicticio()
  const ver = () => montarRanking(outro, L57, relogio('2025-06-10'), { simulacoes: 0 }).linhas.find((l) => l.avaliacao.deputadoId === 1)!.avaliacao.normas
  assert.equal(ver(), 1)
  outro.prepare(`UPDATE proposicoes SET situacao_id = 923 WHERE id = 1000`).run()
  assert.equal(ver(), 0, 'mesma data, situação corrigida')
})

test('norma de depois do fim da legislatura não conta para ela', () => {
  const db = bancoFicticio()
  db.prepare(`UPDATE proposicoes SET status_em = '2027-02-10T10:00' WHERE id = 1000`).run()
  assert.equal(montarRanking(db, L57, relogio('2027-02-11'), { simulacoes: 0 }).linhas.find((l) => l.avaliacao.deputadoId === 1)!.avaliacao.normas, 0)
})

test('comissões: reunião encerrada com termo, sem quórum, não conta', () => {
  const db = bancoFicticio()
  const reunioes = () => montarRanking(db, L57, relogio('2024-06-10'), { simulacoes: 0 }).linhas[0].detalhe.participacao.reunioes
  assert.equal(reunioes(), 6)
  db.prepare(`UPDATE eventos SET situacao = 'Encerrada (Termo)' WHERE id = 700`).run()
  assert.equal(reunioes(), 5)
})

test('nos seis primeiros meses saem as contagens, sem nota nem posição', async () => {
  const { pedir } = cenario('2023-05-10')
  const r = await pedir<RespostaRanking>('/api/ranking')
  assert.deepEqual([r.fase, r.publicaNota, r.comPosicao], ['registros', false, 0])
  assert.ok(r.data.every((l) => l.nota === null && l.dimensoes === null && l.faixa === null && l.proposicoes > 0))
})

test('virada de fase: até o recálculo o site mostra a fase do ranking que está no ar', async () => {
  const { fontes, rankings } = cenario('2023-07-28')
  const app = criarApp({ rankings, fontes: () => fontes, relogio: relogio('2023-08-01') })
  const antes = await (await app.request('/api/ranking')).json() as RespostaRanking
  assert.deepEqual([antes.fase, antes.publicaNota], ['registros', false])
  assert.equal((await (await app.request('/api/legislatura')).json() as RespostaLegislatura).corrente.publicaNota, false)
  assert.deepEqual(pendentes(rankings, relogio('2023-08-01'), { temFontes: () => false }).map((l) => l.numero), [57], 'a régua mudou: recalcula sem esperar a semana')
  calcularEGravar(fontes, rankings, L57, relogio('2023-08-01'), { simulacoes: 5 })
  const depois = await (await app.request('/api/ranking')).json() as RespostaRanking
  assert.deepEqual([depois.fase, depois.publicaNota, depois.comPosicao], ['parcial', true, 12])
  assert.deepEqual(pendentes(rankings, relogio('2023-08-02'), { temFontes: () => false }), [])
})

test('links de terceiros da fonte não passam', () => {
  assert.equal(enderecoDaCamara('http://imagem.camara.gov.br/x.asp?a=1'), 'https://imagem.camara.gov.br/x.asp?a=1')
  for (const v of ['javascript:alert(1)', 'https://camara.leg.br.exemplo.test/', 'https://exemplo.test/', '', null]) assert.equal(enderecoDaCamara(v), null)
})

test('presidente da Câmara: votação em que não podia votar sai da conta, só no período do cargo', async () => {
  const { fontes, pedir } = cenario()
  const janela = { inicio: L57.inicio, fim: '2024-06-10' }
  const de = (id: number) => calcularBrutos(fontes, janela, '2024-06-10').find((b) => b.id === id)!
  const antes = de(5).participacao
  const dias = (fontes.prepare(`SELECT data FROM votacoes ORDER BY data`).all() as { data: string }[]).map((v) => v.data)
  // O deputado 5 falta com justificativa no dia 0 e sem ela nos dias 1 a 4. Presidiu até o dia 2.
  assert.deepEqual([antes.votacoes, antes.votou], [19, 15])
  fontes.prepare(`INSERT INTO membros (orgao_id, orgao, orgao_nome, deputado_id, cargo, inicio, fim) VALUES (4, 'MESA', 'Comissão Diretora', 5, 'Presidente', ?, ?)`).run(dias[0], dias[2])
  const depois = de(5).participacao
  assert.deepEqual([depois.votacoes, depois.votou, depois.dias], [17, 15, antes.dias], 'a presença por dia não muda')
  assert.deepEqual(de(6).participacao.votacoes, 19, 'o cargo de um não mexe na conta de outro')
  const v = await pedir<RespostaVotacoes>('/api/deputado/5/votacoes?ano=2023')
  assert.equal(v.resumo['Impedido (art. 17)'], 2)
  assert.equal(v.resumo['Sem registro de voto'], 2)
})

test('condição: vale a do último exercício, não a que o cadastro mostra depois da saída', () => {
  const { fontes } = cenario()
  fontes.prepare(`UPDATE deputados SET condicao = 'Não Eleito' WHERE id = 5`).run()
  fontes.prepare(`UPDATE historico SET condicao = 'EFETIVADO' WHERE deputado_id = 6`).run()
  const brutos = calcularBrutos(fontes, { inicio: L57.inicio, fim: '2024-06-10' }, '2024-06-10')
  assert.equal(brutos.find((b) => b.id === 5)!.condicao, 'Titular')
  assert.equal(brutos.find((b) => b.id === 6)!.condicao, 'Efetivado')
})

test('presidente da Câmara: na troca de fevereiro de 2025, cada um é dispensado só no próprio período', () => {
  const { fontes } = cenario()
  const mesa = fontes.prepare(`INSERT INTO membros (orgao_id, orgao, orgao_nome, deputado_id, cargo, inicio, fim) VALUES (4, 'MESA', 'Comissão Diretora', ?, 'Presidente', ?, ?)`)
  mesa.run(5, '2023-02-01T00:00', '2025-02-01T00:00')
  mesa.run(6, '2025-02-01T00:00', null)
  const preside = presidentesDaCamara(fontes)
  assert.deepEqual(['2023-02-01', '2025-01-31', '2025-02-02'].map((d) => preside(5, d)), [true, true, false])
  assert.deepEqual(['2023-02-01', '2025-01-31', '2025-02-02', '2026-12-24'].map((d) => preside(6, d)), [false, false, true, true])
  assert.equal(preside(7, '2025-02-02'), false)
})

test('cota: conta o que a Câmara pagou, com o sinal do documento', () => {
  const { fontes } = cenario()
  fontes.exec(`DELETE FROM despesas WHERE deputado_id = 5`)
  const por = fontes.prepare(`INSERT INTO despesas (deputado_id, ano, mes, tipo, documento, glosa, liquido_fonte) VALUES (5, 2023, 4, 'X', ?, ?, ?)`)
  por.run(100, 10, -90) // líquido com sinal trocado
  por.run(200, 0, 50) // passou do limite: só 50 foram pagos
  por.run(300, 0, 0) // nada pago
  por.run(-40, 0, -40) // devolução
  assert.equal(calcularBrutos(fontes, { inicio: L57.inicio, fim: '2024-06-10' }, '2024-06-10').find((b) => b.id === 5)!.cota.gasto, 100)
})

test('relatoria: parecer de Plenário conta, e o da mesma matéria em comissão não soma de novo', () => {
  const { fontes } = cenario()
  const de = () => calcularBrutos(fontes, { inicio: L57.inicio, fim: '2024-06-10' }, '2024-06-10').find((b) => b.id === 4)!.relatorias.total
  const antes = de()
  const parecer = (id: number, sigla: string, principal: number) => {
    fontes.prepare(`INSERT INTO proposicoes (id, arquivo_ano, sigla, ementa, apresentacao, principal_id) VALUES (?, 2023, ?, 'Parecer', '2023-05-10T09:00', ?)`).run(id, sigla, principal)
    fontes.prepare(`INSERT INTO autores (proposicao_id, arquivo_ano, deputado_id, ordem, proponente) VALUES (?, 2023, 4, 1, 1)`).run(id)
  }
  parecer(900_001, 'PRLP', 1000) // já relatou em comissão
  assert.equal(de(), antes)
  parecer(900_002, 'PPP', 77) // matéria antiga, só no Plenário
  parecer(900_003, 'PRO', 1010) // plano de trabalho
  assert.equal(de(), antes + 1)
})

test('só leitura: outro método recebe 405, mesmo com a resposta já em memória; HEAD não estraga a cópia', async () => {
  const { app } = cenario()
  assert.equal(await (await app.request('/api/ranking', { method: 'HEAD' })).text(), '')
  const corpo = await (await app.request('/api/ranking')).text()
  assert.ok(corpo.length > 1000)
  for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
    const r = await app.request('/api/ranking', { method })
    assert.equal(r.status, 405)
    assert.equal(r.headers.get('allow'), 'GET, HEAD, OPTIONS')
  }
  assert.equal((await app.request('/api/ranking', { method: 'OPTIONS' })).status, 204)
})

test('cópia de segurança: sai inteira com o banco em uso e falha se a origem não existe', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'copia-'))
  try {
    const origem = join(pasta, 'a.db')
    const db = abrirRankings(origem)
    db.exec(`INSERT INTO legislaturas (numero, status, coletas) VALUES (57, 'fechando', 1)`)
    await copiarBanco(origem, join(pasta, 'b.db'))
    db.close()
    const copia = abrirRankings(join(pasta, 'b.db'))
    assert.equal((copia.prepare(`SELECT numero FROM legislaturas`).get() as { numero: number }).numero, 57)
    copia.close()
    await assert.rejects(copiarBanco(join(pasta, 'nada.db'), join(pasta, 'c.db')), /não encontrado/)
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})
