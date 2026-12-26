/**
 * Segundo e terceiro lugares do Grande Prêmio: emissão complementar, consulta e envio à parte. Nenhum teste fala com o
 * provedor de verdade; nomes, endereços, segredo e chave são inventados.
 */
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import type { Avaliacao } from '../src/contrato'
import { abrirFontes } from '../src/fontes/banco'
import { categoriaComLugar, nomeDoArquivo } from '../src/premio/certificado-dados'
import {
  aprovar, certificadoDivulgado, certificadosDaEdicao, divulgar, emitirPodio, estadoDoSelo, hashDaApuracao, lerEdicao, premioDivulgado, revogar, type Apuracao,
} from '../src/premio/edicoes'
import { montarEmail } from '../src/premio/email'
import { chaveDeIdempotencia, enviarOficiais, enviarProva, planejar, resolverIncerto, type Contexto } from '../src/premio/envio'
import { apurar } from '../src/premio/regras'
import type { DadosCertificado } from '../src/premio/tipos'
import { abrirRankings, type BancoRankings } from '../src/rankings/banco'
import { relatorio } from '../src/runtime/node/premio'
import { textoDaLista, textoDoEstado } from '../src/runtime/node/premio-envio'

const ID = 'L57'
const SEGREDO = 'segredo-inventado-para-teste-0123456789'
const relogio = (iso: string) => ({ ENVIRONMENT: 'development', RELOGIO_SIMULADO: iso })
const APROVACAO = relogio('2026-12-10T12:00:00-03:00')
const PRIMEIRO_ENVIO = relogio('2026-12-10T23:30:00-03:00')
const DEPOIS = relogio('2026-12-11T09:00:00-03:00')
const falso = async (d: DadosCertificado) => Buffer.from(`%PDF-1.7 ${d.codigo} ${d.categoria.id} ${d.premiado.lugar ?? 1}`)

/**
 * O 1 vence o Grande Prêmio, a região, o estado e as dimensões. O 2, segundo no país, vence o Sul e o estado dele, e o 3,
 * terceiro, só o estado: os dois já receberam a mensagem dos primeiros lugares, como na 57ª. O 4 não tem e-mail publicado.
 */
const DEPUTADOS = [
  { id: 1, nome: 'Deputada Um', uf: 'RJ', sexo: 'F', email: 'dep.um@camara.leg.br' },
  { id: 2, nome: 'Fulano Dois', uf: 'RS', sexo: 'M', email: 'dep.dois@camara.leg.br' },
  { id: 3, nome: 'Fulano Três', uf: 'SC', sexo: 'M', email: 'dep.tres@camara.leg.br' },
  { id: 4, nome: 'Fulano Quatro', uf: 'AP', sexo: 'M', email: null },
]

function linha(deputadoId: number, nome: string, uf: string, posicao: number): Avaliacao {
  const nota = 90 - posicao
  return {
    deputadoId, nome, partido: 'P1', uf, fotoUrl: null, condicao: 'Titular', emExercicio: true, primeiroDia: '2023-02-01', ultimoDia: null, meses: 46,
    nota, posicao, faixa: [posicao, posicao + 1],
    dimensoes: { produtividade: nota, efetividade: nota, participacao: nota, fiscalizacao: nota, cota: nota },
    proposicoes: 0, aprovadas: 0, normas: 0, relatorias: 0, presenca: null, votacoes: null, comissoes: null, fiscalizacao: 0, cotaUso: null, cotaGasto: 0, discursos: 0,
  }
}

async function cenario(o: { segredo?: string | null; aprovar?: boolean; divulgar?: boolean; rankings?: BancoRankings } = {}) {
  const fontes = abrirFontes(':memory:')
  const inserir = fontes.prepare(`INSERT INTO deputados (id, nome, partido, uf, sexo, em_exercicio, email) VALUES (?, ?, 'P1', ?, ?, 1, ?)`)
  for (const d of DEPUTADOS) inserir.run(d.id, d.nome, d.uf, d.sexo, d.email)
  const rankings = o.rankings ?? abrirRankings(':memory:')
  const apuracao: Apuracao = {
    titulo: 'Prêmio Observatório da Câmara, 57ª Legislatura', periodo: { inicio: '2023-02-01', fim: '2026-11-30' }, metodologia: 'v1',
    mesesMinReferencia: 12, mesesMinPremio: 24, populacao: { avaliados: 4, referencia: 4, concorrentes: 4 },
    categorias: apurar(DEPUTADOS.map((d, i) => linha(d.id, d.nome, d.uf, i + 1))),
  }
  rankings.prepare(`INSERT INTO premio_edicoes (id, legislatura, status, apuracao, sha256, apurada_em) VALUES (?, 57, 'apurada', ?, ?, ?)`)
    .run(ID, JSON.stringify(apuracao), hashDaApuracao(apuracao), '2026-12-10T14:00:00.000Z')
  const segredo = o.segredo === undefined ? SEGREDO : o.segredo
  if (o.aprovar !== false) await aprovar(rankings, fontes, ID, APROVACAO, falso, { segredo })
  if (o.aprovar !== false && o.divulgar !== false) divulgar(rankings, ID, APROVACAO)
  return { fontes, rankings }
}

/** Tudo o que está gravado da edição e dos certificados, PDF e selo incluídos, menos os códigos de `fora`. */
const retrato = (db: BancoRankings, fora: string[] = []) => JSON.stringify([
  db.prepare(`SELECT * FROM premio_edicoes`).all(),
  (db.prepare(`SELECT rowid, *, hex(pdf) AS pdf FROM premio_certificados ORDER BY rowid`).all() as { codigo: string }[]).filter((c) => !fora.includes(c.codigo)),
])
const total = (db: BancoRankings) => certificadosDaEdicao(db, ID).length

async function provedorFalso(t: TestContext) {
  const pedidos: { chave: string; para: string[]; assunto: string; texto: string; html: string; anexos: string[]; pdfs: string[] }[] = []
  const roteiro: number[] = []
  const servidor = createServer((req, res) => {
    const partes: Buffer[] = []
    req.on('data', (b: Buffer) => partes.push(b))
    req.on('end', () => {
      const c = JSON.parse(Buffer.concat(partes).toString('utf8')) as { to: string[]; subject: string; text: string; html: string; attachments: { filename: string; content: string }[] }
      pedidos.push({
        chave: String(req.headers['idempotency-key']), para: c.to, assunto: c.subject, texto: c.text, html: c.html,
        anexos: c.attachments.map((a) => a.filename), pdfs: c.attachments.map((a) => Buffer.from(a.content, 'base64').toString('utf8')),
      })
      res.writeHead(roteiro.shift() ?? 200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ id: `falso-${pedidos.length}` }))
    })
  })
  await new Promise<void>((ok) => { servidor.listen(0, '127.0.0.1', ok) })
  t.after(() => new Promise<void>((ok) => { servidor.closeAllConnections(); servidor.close(() => ok()) }))
  return { url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`, pedidos, roteiro }
}
const contexto = (c: Awaited<ReturnType<typeof cenario>>, url: string, o: Partial<Contexto> = {}): Contexto => ({
  rankings: c.rankings, fontes: c.fontes, edicaoId: ID, relogio: DEPOIS, provedor: { url, chave: 'chave-inventada-0123456789', prazoMs: 2000 }, esperar: async () => undefined, ...o,
})

test('pódio: emite o segundo e o terceiro do Grande Prêmio, selados, sem mudar a edição nem os certificados que existem', async () => {
  const c = await cenario()
  const antes = retrato(c.rankings)
  const n = total(c.rankings)
  const novos = await emitirPodio(c.rankings, c.fontes, ID, DEPOIS, falso, { segredo: SEGREDO })
  assert.deepEqual(novos.map((x) => [x.dados.categoria.id, x.dados.premiado.lugar, x.dados.premiado.deputadoId, x.dados.premiado.valor]), [['geral', 2, 2, 88], ['geral', 3, 3, 87]])
  for (const x of novos) assert.match(x.codigo, /^OC57-[0-9A-HJKMNP-TV-Z]{8}$/)
  assert.ok(novos.every((x) => x.dados.emitidoEm === '2026-12-11T12:00:00.000Z' && x.dados.cargo.startsWith('Deputado Federal')))
  assert.equal(total(c.rankings), n + 2)
  assert.equal(retrato(c.rankings, novos.map((x) => x.codigo)), antes, 'apuração, códigos, PDFs, hashes e selos de antes')
  assert.deepEqual(estadoDoSelo(c.rankings, ID, SEGREDO), { total: n + 2, semSelo: 0, divergem: [] })
  assert.equal(hashDaApuracao(lerEdicao(c.rankings, ID)!), lerEdicao(c.rankings, ID)!.sha256)

  const depois = retrato(c.rankings)
  assert.deepEqual(await emitirPodio(c.rankings, c.fontes, ID, relogio('2026-12-12T09:00:00-03:00'), falso, { segredo: SEGREDO }), [], 'rodar de novo não emite')
  assert.equal(retrato(c.rankings), depois)

  const linhaGeral = relatorio(lerEdicao(c.rankings, ID)!, certificadosDaEdicao(c.rankings, ID)).split('\n').find((l) => l.startsWith('Grande Prêmio:'))!
  assert.match(linhaGeral, /\[OC57-\w{8}\] \[OC57-\w{8}, 2º lugar\] \[OC57-\w{8}, 3º lugar\]$/)
})

test('pódio: a consulta diz o lugar, e a revogação do segundo não atinge o primeiro nem abre vaga para outro', async () => {
  const c = await cenario()
  const [segundo, terceiro] = await emitirPodio(c.rankings, c.fontes, ID, DEPOIS, falso, { segredo: SEGREDO })
  const primeiro = certificadosDaEdicao(c.rankings, ID)[0]
  assert.deepEqual([primeiro, segundo, terceiro].map((x) => {
    const r = certificadoDivulgado(c.rankings, x.codigo, SEGREDO)!
    return [r.situacao, r.categoria.titulo, r.lugar, r.premiado.nome]
  }), [['valido', 'Grande Prêmio', 1, 'Deputada Um'], ['valido', 'Grande Prêmio', 2, 'Fulano Dois'], ['valido', 'Grande Prêmio', 3, 'Fulano Três']])
  revogar(c.rankings, segundo.codigo, 'Nome trocado', DEPOIS)
  assert.deepEqual(premioDivulgado(c.rankings, 57)!.revogados.map((r) => [r.categoria, r.lugar, r.codigo]), [['geral', 2, segundo.codigo]])
  assert.equal(certificadoDivulgado(c.rankings, primeiro.codigo, SEGREDO)!.situacao, 'valido')
  assert.deepEqual(await emitirPodio(c.rankings, c.fontes, ID, DEPOIS, falso, { segredo: SEGREDO }), [])
})

test('pódio: recusa edição não aprovada, apuração adulterada, falta do segredo e segredo errado; PDF que falha não grava nada', async () => {
  const apurada = await cenario({ aprovar: false })
  await assert.rejects(emitirPodio(apurada.rankings, apurada.fontes, ID, DEPOIS, falso), /depois da aprovação/)
  await assert.rejects(emitirPodio(abrirRankings(':memory:'), apurada.fontes, ID, DEPOIS, falso), /não foi apurada/)

  const c = await cenario()
  const antes = retrato(c.rankings)
  await assert.rejects(emitirPodio(c.rankings, c.fontes, ID, DEPOIS, falso), /segredo não foi informado/)
  await assert.rejects(emitirPodio(c.rankings, c.fontes, ID, DEPOIS, falso, { segredo: `${SEGREDO}-outro` }), /não confere com o segredo em uso/)
  await assert.rejects(emitirPodio(c.rankings, c.fontes, ID, DEPOIS, async (d) => (d.premiado.lugar === 3 ? Buffer.from('erro') : falso(d)), { segredo: SEGREDO }), /não saiu em PDF/)
  assert.equal(retrato(c.rankings), antes)
  // Dois comandos ao mesmo tempo: o segundo encontra os lugares ocupados na hora de gravar.
  const [a, b] = await Promise.allSettled([1, 2].map(() => emitirPodio(c.rankings, c.fontes, ID, DEPOIS, falso, { segredo: SEGREDO })))
  assert.deepEqual([a.status, b.status], ['fulfilled', 'rejected'])
  assert.equal(certificadosDaEdicao(c.rankings, ID).filter((x) => x.dados.premiado.lugar).length, 2)

  c.rankings.prepare(`UPDATE premio_edicoes SET apuracao = replace(apuracao, 'Fulano Dois', 'Outro Nome')`).run()
  await assert.rejects(emitirPodio(c.rankings, c.fontes, ID, DEPOIS, falso, { segredo: SEGREDO }), /não bate com o SHA-256/)

  const semSelo = await cenario({ segredo: null, divulgar: false })
  assert.equal((await emitirPodio(semSelo.rankings, semSelo.fontes, ID, DEPOIS, falso)).length, 2, 'edição sem selo e só aprovada também emite')
})

test('pódio: banco da versão anterior ganha as colunas ao abrir, com as linhas iguais, e a versão anterior ainda o abre', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'podio-'))
  try {
    const arquivo = join(pasta, 'rankings.db')
    const c = await cenario({ rankings: abrirRankings(arquivo) })
    c.rankings.prepare(`INSERT INTO premio_envios (edicao_id, deputado_id, destinatario, tipo, status, iniciado_em, concluido_em) VALUES (?, 2, 'dep.dois@camara.leg.br', 'oficial', 'aceito', 'x', 'y')`).run(ID)
    const INDICES_ANTIGOS = `
      CREATE UNIQUE INDEX IF NOT EXISTS idx_premio_certificado_valido ON premio_certificados(edicao_id, categoria_id) WHERE revogado_em IS NULL;
      CREATE UNIQUE INDEX IF NOT EXISTS idx_premio_envio_oficial ON premio_envios(edicao_id, deputado_id) WHERE tipo = 'oficial' AND status IN ('enviando', 'aceito');`
    c.rankings.exec(`DROP INDEX idx_premio_certificado_valido; DROP INDEX idx_premio_envio_oficial;
      ALTER TABLE premio_certificados DROP COLUMN lugar; ALTER TABLE premio_envios DROP COLUMN remessa; ${INDICES_ANTIGOS}`)
    const linhas = (db: Database.Database) => JSON.stringify([
      db.prepare(`SELECT rowid, codigo, edicao_id, categoria_id, deputado_id, pdf_sha256, emitido_em, revogado_em, motivo, selo, dados, hex(pdf) FROM premio_certificados ORDER BY rowid`).all(),
      db.prepare(`SELECT id, edicao_id, deputado_id, destinatario, tipo, status, provedor_id, erro, iniciado_em, concluido_em FROM premio_envios ORDER BY id`).all(),
    ])
    const antes = linhas(c.rankings)
    c.rankings.close()

    // Só leitura não completa o esquema: o envio antigo vale como da remessa dos primeiros lugares.
    const leitura = abrirRankings(arquivo, { somenteLeitura: true })
    assert.equal(planejar(leitura, c.fontes, ID).gabinetes.find((g) => g.deputadoId === 2)!.situacao, 'enviado')
    leitura.close()

    const novo = abrirRankings(arquivo)
    assert.equal(linhas(novo), antes)
    assert.deepEqual(novo.prepare(`SELECT DISTINCT lugar FROM premio_certificados`).pluck().all(), [1])
    assert.deepEqual(novo.prepare(`SELECT DISTINCT remessa FROM premio_envios`).pluck().all(), ['vencedores'])
    assert.equal((await emitirPodio(novo, c.fontes, ID, DEPOIS, falso, { segredo: SEGREDO })).length, 2)
    novo.close()
    abrirRankings(arquivo).close()

    const anterior = new Database(arquivo)
    assert.doesNotThrow(() => anterior.exec(INDICES_ANTIGOS), 'o esquema antigo roda sobre o banco com os dois certificados a mais')
    anterior.close()
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('envio do pódio: só os dois certificados novos saem, uma vez; quem já foi servido não recebe nada de novo', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const primeira = await enviarOficiais(contexto(c, p.url, { relogio: PRIMEIRO_ENVIO }), { confirmar: 3 })
  assert.equal(primeira.aceitos, 3)
  const antigos = certificadosDaEdicao(c.rankings, ID).map((x) => x.codigo)
  const listaAntes = textoDaLista(planejar(c.rankings, c.fontes, ID), 0)
  p.pedidos.length = 0

  const novos = await emitirPodio(c.rankings, c.fontes, ID, DEPOIS, falso, { segredo: SEGREDO })
  // A remessa dos primeiros lugares fica como estava: ninguém volta à fila, e a confirmação de 2 não a move.
  assert.equal(textoDaLista(planejar(c.rankings, c.fontes, ID), 0), listaAntes)
  await assert.rejects(enviarOficiais(contexto(c, p.url), { confirmar: 2 }), /há 0 gabinetes na fila/)
  assert.equal((await enviarOficiais(contexto(c, p.url), { confirmar: 0 })).aceitos, 0)
  assert.equal(p.pedidos.length, 0)

  const plano = planejar(c.rankings, c.fontes, ID, 'podio')
  assert.deepEqual(plano.gabinetes.map((g) => [g.deputadoId, g.situacao, g.certificados.map((x) => x.codigo)]), [[2, 'pendente', [novos[0].codigo]], [3, 'pendente', [novos[1].codigo]]])
  assert.match(textoDaLista(plano, 0), /premio-envio enviar --remessa=podio --confirmar=2/)

  // Prova antes: não ocupa a vaga do envio oficial.
  assert.equal((await enviarProva(contexto(c, p.url, { remessa: 'podio' }), 2, 'conferencia@exemplo.test')).tipo, 'aceito')
  assert.match(p.pedidos.shift()!.assunto, /^\[PROVA\]/)

  const r = await enviarOficiais(contexto(c, p.url, { remessa: 'podio' }), { confirmar: 2 })
  assert.deepEqual([r.aceitos, r.falhas, r.incertos], [2, 0, 0])
  assert.deepEqual(p.pedidos.map((x) => [x.para, x.chave, x.anexos]), [
    [['dep.dois@camara.leg.br'], 'premio-camara/L57/oficial/2/podio', ['certificado-premio-camara-57-grande-premio-2-lugar-fulano-dois.pdf']],
    [['dep.tres@camara.leg.br'], 'premio-camara/L57/oficial/3/podio', ['certificado-premio-camara-57-grande-premio-3-lugar-fulano-tres.pdf']],
  ])
  assert.notEqual(chaveDeIdempotencia(ID, 2), chaveDeIdempotencia(ID, 2, 'podio'))
  for (const [i, x] of p.pedidos.entries()) {
    assert.ok(x.pdfs[0].includes(novos[i].codigo))
    for (const codigo of antigos) assert.ok(![x.texto, x.html, ...x.pdfs].some((s) => s.includes(codigo)), 'nenhum certificado já entregue vai de novo')
  }

  assert.match(textoDoEstado(planejar(c.rankings, c.fontes, ID, 'podio')), /enviados: 2; pendentes: 0; incertos: 0/)
  assert.equal(textoDaLista(planejar(c.rankings, c.fontes, ID), 0), listaAntes)
  p.pedidos.length = 0
  assert.equal((await enviarOficiais(contexto(c, p.url, { remessa: 'podio' }), { confirmar: 0 })).naFila, 0)
  assert.equal(p.pedidos.length, 0, 'rodar de novo não repete')
})

test('envio do pódio: o incerto de uma remessa não se fecha nem se repete pela outra', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  await enviarOficiais(contexto(c, p.url, { relogio: PRIMEIRO_ENVIO }), { confirmar: 3 })
  await emitirPodio(c.rankings, c.fontes, ID, DEPOIS, falso, { segredo: SEGREDO })
  p.roteiro.push(500)
  const r = await enviarOficiais(contexto(c, p.url, { remessa: 'podio' }), { confirmar: 2 })
  assert.deepEqual([r.aceitos, r.incertos], [0, 1])
  assert.throws(() => resolverIncerto(c.rankings, ID, 2, 'aceito', DEPOIS), /não há envio incerto/)
  resolverIncerto(c.rankings, ID, 2, 'falhou', DEPOIS, null, 'podio')
  assert.deepEqual(planejar(c.rankings, c.fontes, ID, 'podio').gabinetes.map((g) => g.situacao), ['pendente', 'pendente'])
  assert.deepEqual(planejar(c.rankings, c.fontes, ID).gabinetes.map((g) => [g.deputadoId, g.situacao]), [[1, 'enviado'], [4, 'sem-endereco'], [2, 'enviado'], [3, 'enviado']])
})

test('e-mail do pódio: diz o lugar no assunto e no corpo, não fala em primeiro lugar e explica a segunda mensagem', async () => {
  const c = await cenario()
  const [segundo, terceiro] = (await emitirPodio(c.rankings, c.fontes, ID, DEPOIS, falso, { segredo: SEGREDO })).map((x) => x.dados)
  // 23h30 de Brasília já é o dia seguinte em UTC: vale o dia de Brasília.
  const e = montarEmail([segundo], { anterior: '2026-12-11T02:30:00.000Z' })
  assert.equal(e.assunto, 'Prêmio Observatório da Câmara: certificado de 2º lugar de Fulano Dois no Grande Prêmio')
  const html = e.html.replace(/<style>[\s\S]*?<\/style>/, '').replace(/<[^>]+>/g, '')
  for (const corpo of [e.texto, html]) {
    for (const s of [
      'Excelentíssimo Senhor Deputado Fulano Dois,', 'Vossa Excelência obteve o segundo lugar na categoria Grande Prêmio do Prêmio Observatório da Câmara, 57ª Legislatura,',
      'Grande Prêmio, 2º lugar', 'Segundo lugar entre 4 concorrentes, com nota 88,0 no IDDep.',
      'Esta mensagem complementa a que enviamos em 10/12/2026, que continua válida, e traz só o certificado de segundo lugar.', 'O prêmio não tem custo nem contrapartida.', 'Respeitosamente,',
    ]) assert.ok(corpo.includes(s), s)
    assert.doesNotMatch(corpo, /primeiro lugar|1º lugar|única mensagem|venc|—/i)
  }
  assert.match(montarEmail([terceiro]).texto, /obteve o terceiro lugar[\s\S]*Terceiro lugar entre 4[\s\S]*esta é a única mensagem desta edição\./)
  assert.throws(() => montarEmail([segundo, { ...segundo, premiado: { ...segundo.premiado, lugar: undefined } }]), /lugares diferentes/)
  assert.equal(categoriaComLugar(terceiro), 'Grande Prêmio, 3º lugar')
  assert.equal(nomeDoArquivo(terceiro), 'certificado-premio-camara-57-grande-premio-3-lugar-fulano-tres.pdf')
})
