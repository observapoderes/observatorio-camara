/** Newsletter: inscrição com confirmação, limites, cancelamento, veto, guarda e limpeza. Endereços fictícios; nenhum teste fala com o provedor de e-mail. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { criarApp } from '../src/api/app'
import { redeDoIp } from '../src/api/limite'
import { CONFIG } from '../src/config'
import { assinarVeto, pseudonimo, verificarVeto } from '../src/newsletter/assinatura'
import { abrirNewsletter, instante, semRastro } from '../src/newsletter/banco'
import { cabecalhosCancelamento, emailDaEdicao, emailDeAviso, emailDeBoasVindas, emailDeConfirmacao, emailDoBoletim, ligacao, MARCA_CANCELAR, moldeEmail, remetente, urlVeto } from '../src/newsletter/email'
import { corpoDoEnvio, type Mensagem, type Transporte } from '../src/newsletter/envio'
import { BALDE_CONFIRMACAO_FALHOU, chaveDoEndereco, contagens, emailValido, excluirInscrito, inscritosAtivos, limpar } from '../src/newsletter/inscricao'
import { paginaAcao, paginaMensagem } from '../src/newsletter/paginas'
import { abrirRankings } from '../src/rankings/banco'
import { comando, lerSegredo, newsletterDoAmbiente, redeDiario, tetoDiario } from '../src/runtime/node/newsletter'

const SEGREDO = 'segredo-de-teste-'.padEnd(40, 'x')
const HORA = 3_600_000
const DIA = 24 * HORA
const INICIO = Date.parse('2026-12-21T12:00:00Z')
const SITE = 'https://observacamara.org'
const VERIFIQUE = { ok: true, mensagem: 'Verifique seu e-mail para confirmar a inscrição.' }
const A = 'a'.repeat(48)
const B = 'b'.repeat(48)
const relogio = { ENVIRONMENT: 'development', RELOGIO_SIMULADO: '2026-12-21T09:00:00-03:00' }

function cenario(o: { ligada?: boolean; segredo?: string | null; semEnvio?: boolean; semBanco?: boolean; tetoDiario?: number; redeDiario?: number } = {}) {
  const banco = o.semBanco ? null : abrirNewsletter(':memory:')
  const enviados: Mensagem[] = []
  const estado = { agora: INICIO, provedorFora: false, semResposta: false, espera: null as Promise<void> | null }
  /** O envio da confirmação termina depois da resposta: os testes esperam por ele com `emSegundoPlano()`. */
  const segundoPlano: Promise<void>[] = []
  const enviar: Transporte = async (m) => {
    if (estado.espera) await estado.espera
    // O erro repete o destinatário, como um provedor pode fazer: o registro não pode guardá-lo.
    if (estado.provedorFora) return { ok: false, erro: `422: endereço recusado ${m.para}` }
    // Erro do servidor: não dá para saber se o e-mail saiu.
    if (estado.semResposta) return { ok: false, erro: '500: erro do servidor', incerto: true }
    enviados.push(m)
    return { ok: true }
  }
  const app = criarApp({
    rankings: abrirRankings(':memory:'), fontes: () => null, relogio, limitePorMinuto: 10_000,
    newsletter: { db: banco, segredo: o.segredo === undefined ? SEGREDO : o.segredo, enviar: o.semEnvio ? null : enviar, ligada: o.ligada ?? true, tetoDiario: o.tetoDiario, redeDiario: o.redeDiario, emSegundoPlano: (envio) => { segundoPlano.push(envio) }, agora: () => estado.agora },
  })
  const db = banco!
  const inscrever = (email: string, ip = '203.0.113.10', extra: Record<string, unknown> = {}) => app.request('/api/newsletter/inscricao', {
    method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': ip, 'user-agent': 'navegador-de-teste' }, body: JSON.stringify({ email, ...extra }),
  })
  const form = (caminho: string, dados: Record<string, string>) => app.request(caminho, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(dados).toString(),
  })
  const linha = (email: string) => db.prepare('SELECT * FROM inscritos WHERE email = ?').get(email) as Record<string, string | null> | undefined
  const total = (tabela: 'inscritos' | 'limite_eventos') => (db.prepare(`SELECT count(*) AS n FROM ${tabela}`).get() as { n: number }).n
  const por = (email: string, status: string, token: string, quando = INICIO) => db.prepare(
    `INSERT INTO inscritos (email, status, token, criado_em, confirmacao_enviada_em) VALUES (?, ?, ?, ?, ?)`,
  ).run(email, status, token, instante(quando), instante(quando))
  return { app, db, enviados, estado, inscrever, form, linha, total, por, emSegundoPlano: () => Promise.all(segundoPlano) }
}

test('duplo opt-in: o pedido grava pendente e manda a confirmação; o GET só mostra o botão; o POST ativa, troca o token e manda as boas-vindas', async () => {
  const c = cenario()
  const r = await c.inscrever('  Ana@Exemplo.Test ')
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), VERIFIQUE)
  assert.equal(r.headers.get('cache-control'), 'no-store')

  const pendente = c.linha('ana@exemplo.test')!
  assert.equal(pendente.status, 'pendente')
  assert.deepEqual(Object.keys(pendente).sort(), ['cancelado_em', 'confirmacao_enviada_em', 'confirmado_em', 'criado_em', 'email', 'id', 'status', 'token'])
  // Nem o IP nem o navegador de quem pediu ficam em tabela alguma.
  const despejo = JSON.stringify([c.db.prepare('SELECT * FROM inscritos').all(), c.db.prepare('SELECT * FROM limite_eventos').all()])
  assert.doesNotMatch(despejo, /203\.0\.113|navegador-de-teste/)

  assert.equal(c.enviados.length, 1)
  const confirmacao = c.enviados[0]!
  assert.equal(confirmacao.de, 'Observatório da Câmara <noreply@observacamara.org>')
  assert.equal(confirmacao.resposta, 'contato@observacamara.org')
  assert.equal(confirmacao.para, 'ana@exemplo.test')
  assert.equal(confirmacao.tipo, 'confirmacao')
  assert.equal(confirmacao.cabecalhos, undefined)
  const link = `${CONFIG.apiUrl}/api/newsletter/confirmar?token=${pendente.token}`
  assert.ok(confirmacao.html.includes(link) && confirmacao.texto.includes(link))

  const get = await c.app.request(`/api/newsletter/confirmar?token=${pendente.token}`)
  assert.equal(get.status, 200)
  assert.match(await get.text(), /<form method="post" action="\/api\/newsletter\/confirmar"/)
  await c.app.request(`/api/newsletter/confirmar?token=${pendente.token}`, { method: 'HEAD' })
  assert.equal(c.linha('ana@exemplo.test')!.status, 'pendente')

  const post = await c.form('/api/newsletter/confirmar', { token: pendente.token! })
  assert.equal(post.status, 200)
  assert.match(await post.text(), /Inscrição confirmada/)
  const ativo = c.linha('ana@exemplo.test')!
  assert.equal(ativo.status, 'ativo')
  assert.equal(ativo.confirmado_em, instante(INICIO))
  assert.notEqual(ativo.token, pendente.token)
  assert.deepEqual(inscritosAtivos(c.db).map((i) => [i.email, i.token]), [['ana@exemplo.test', ativo.token]])

  // As boas-vindas levam o token novo e os cabeçalhos do cancelamento em um clique.
  assert.equal(c.enviados.length, 2)
  const boasVindas = c.enviados[1]!
  assert.equal(boasVindas.tipo, 'boas-vindas')
  assert.equal(boasVindas.de, 'Observatório da Câmara <noreply@observacamara.org>')
  assert.deepEqual(boasVindas.cabecalhos, {
    'List-Unsubscribe': `<${CONFIG.apiUrl}/api/newsletter/cancelar?token=${ativo.token}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  })
  assert.ok(boasVindas.html.includes(`cancelar?token=${ativo.token}`))
  assert.notEqual(boasVindas.idempotencia, confirmacao.idempotencia)
  assert.ok(!boasVindas.idempotencia.includes(ativo.token!))

  // Uso único: o mesmo link não faz mais nada, nem a página dele volta a aparecer.
  assert.equal((await c.form('/api/newsletter/confirmar', { token: pendente.token! })).status, 404)
  assert.equal((await c.app.request(`/api/newsletter/confirmar?token=${pendente.token}`)).status, 404)
  assert.equal(c.enviados.length, 2)
})

test('o link de confirmação vale 7 dias; um novo pedido troca o link', async () => {
  const c = cenario()
  await c.inscrever('velho@exemplo.test')
  const token = c.linha('velho@exemplo.test')!.token!
  c.estado.agora = INICIO + 7 * DIA - 60_000
  assert.equal((await c.app.request(`/api/newsletter/confirmar?token=${token}`)).status, 200)
  c.estado.agora = INICIO + 7 * DIA + 60_000
  assert.equal((await c.app.request(`/api/newsletter/confirmar?token=${token}`)).status, 404)
  assert.equal((await c.form('/api/newsletter/confirmar', { token })).status, 404)
  assert.equal(c.linha('velho@exemplo.test')!.status, 'pendente')

  assert.equal((await c.inscrever('velho@exemplo.test')).status, 200)
  const novo = c.linha('velho@exemplo.test')!.token!
  assert.notEqual(novo, token)
  assert.equal((await c.form('/api/newsletter/confirmar', { token })).status, 404)
  assert.equal((await c.form('/api/newsletter/confirmar', { token: novo })).status, 200)
})

test('quem já está inscrito recebe a mesma resposta de sucesso, sem novo e-mail e sem mudar a inscrição', async () => {
  const c = cenario()
  await c.inscrever('bia@exemplo.test')
  await c.form('/api/newsletter/confirmar', { token: c.linha('bia@exemplo.test')!.token! })
  const antes = c.linha('bia@exemplo.test')
  c.estado.agora += 2 * HORA
  const r = await c.inscrever('bia@exemplo.test')
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), VERIFIQUE)
  assert.equal(c.enviados.length, 2)
  assert.deepEqual(c.linha('bia@exemplo.test'), antes)
})

test('campo isca preenchido: resposta de sucesso, nada gravado e nada enviado', async () => {
  const c = cenario()
  const r = await c.inscrever('robo@exemplo.test', '203.0.113.11', { website: 'https://exemplo.test' })
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), VERIFIQUE)
  assert.equal(c.total('inscritos') + c.total('limite_eventos'), 0)
  assert.equal(c.enviados.length, 0)
})

test('endereço inválido ou corpo que não é JSON: 400, nada gravado', async () => {
  const c = cenario()
  for (const email of ['', 'sem-arroba', 'a@b', 'a b@exemplo.test', 'a@exemplo.test\nbcc: b@exemplo.test', 'Nome <a@exemplo.test>', 'a@exemplo.test,b@exemplo.test', `${'a'.repeat(200)}@exemplo.test`]) {
    assert.equal((await c.inscrever(email)).status, 400, email)
  }
  for (const body of ['não é json', 'null', '[]', '"texto"', '{"email": 7}']) {
    assert.equal((await c.app.request('/api/newsletter/inscricao', { method: 'POST', headers: { 'content-type': 'application/json' }, body })).status, 400, body)
  }
  assert.equal(emailValido('ana.silva+boletim@sub.exemplo.test'), true)
  assert.equal(c.total('inscritos') + c.total('limite_eventos'), 0)
  assert.equal(c.enviados.length, 0)
})

test('limite por rede: a sexta inscrição em uma hora recebe 429; IPv6 conta pela rede, a hora seguinte libera e o balde é pseudônimo', async () => {
  const c = cenario()
  const codigos: number[] = []
  for (let i = 0; i < 6; i++) codigos.push((await c.inscrever(`p${i}@exemplo.test`, `2001:db8:5:5${i}:${i}::1`)).status)
  assert.deepEqual(codigos, [200, 200, 200, 200, 200, 429])
  assert.equal(c.enviados.length, 5)
  assert.equal(c.linha('p5@exemplo.test'), undefined)
  assert.equal((await c.inscrever('q@exemplo.test', '2001:db8:6::1')).status, 200)

  const baldes = (c.db.prepare('SELECT DISTINCT balde FROM limite_eventos').all() as { balde: string }[]).map((b) => b.balde)
  assert.ok(baldes.includes(`rede:${pseudonimo(SEGREDO, redeDoIp('2001:db8:5:50:0::1'))}`))
  assert.ok(baldes.includes(`email:${pseudonimo(SEGREDO, 'p0@exemplo.test')}`))
  assert.ok(baldes.every((b) => b === 'confirmacoes' || /^(rede|email):[0-9a-f]{32}$/.test(b)), baldes.join(' '))
  assert.notEqual(pseudonimo(SEGREDO, 'p0@exemplo.test'), pseudonimo('outro-segredo-'.padEnd(40, 'y'), 'p0@exemplo.test'))

  c.estado.agora += HORA + 1
  assert.equal((await c.inscrever('p5@exemplo.test', '2001:db8:5:55::9')).status, 200)
})

test('limite por endereço: uma confirmação a cada 10 minutos e três por dia; o excesso recebe sucesso, sem e-mail', async () => {
  const c = cenario()
  const pedir = async (ip: string) => {
    const r = await c.inscrever('caixa@exemplo.test', ip)
    assert.deepEqual([r.status, await r.json()], [200, VERIFIQUE])
    return c.enviados.length
  }
  assert.equal(await pedir('203.0.113.1'), 1)
  const primeiro = c.linha('caixa@exemplo.test')!.token
  assert.equal(await pedir('203.0.113.2'), 1)
  assert.equal(c.linha('caixa@exemplo.test')!.token, primeiro)
  c.estado.agora += 10 * 60_000 + 1
  assert.equal(await pedir('203.0.113.3'), 2)
  assert.notEqual(c.linha('caixa@exemplo.test')!.token, primeiro)
  c.estado.agora += 10 * 60_000 + 1
  assert.equal(await pedir('203.0.113.4'), 3)
  c.estado.agora += 10 * 60_000 + 1
  assert.equal(await pedir('203.0.113.5'), 3)
  c.estado.agora = INICIO + DIA + 1
  assert.equal(await pedir('203.0.113.6'), 4)
})

test('teto geral: depois de 60 confirmações em uma hora, a resposta é de sucesso, sem gravar nem enviar', async () => {
  // O teto do dia fica alto para este teste olhar só o da hora.
  const c = cenario({ tetoDiario: 1000 })
  const por = c.db.prepare('INSERT INTO limite_eventos (balde, em) VALUES (?, ?)')
  for (let i = 0; i < 60; i++) por.run('confirmacoes', INICIO - 1000)
  const r = await c.inscrever('teto@exemplo.test')
  assert.deepEqual([r.status, await r.json()], [200, VERIFIQUE])
  assert.equal(c.enviados.length, 0)
  assert.equal(c.total('inscritos'), 0)
  c.estado.agora += HORA
  assert.equal((await c.inscrever('teto@exemplo.test')).status, 200)
  assert.equal(c.enviados.length, 1)
})

test('teto do dia: depois de 40 confirmações em 24 horas, a resposta diz para tentar amanhã, e nada é gravado nem enviado', async () => {
  const c = cenario()
  c.por('ativa@exemplo.test', 'ativo', A)
  const por = c.db.prepare('INSERT INTO limite_eventos (balde, em) VALUES (?, ?)')
  // Fora da última hora: o teto por hora não entra na conta.
  for (let i = 0; i < 40; i++) por.run('confirmacoes', INICIO - 2 * HORA)
  // Quem já está inscrito recebe a mesma resposta: o teto não revela quem está na lista.
  for (const email of ['nova@exemplo.test', 'ativa@exemplo.test']) {
    const r = await c.inscrever(email)
    assert.equal(r.status, 503)
    assert.equal(r.headers.get('retry-after'), '86400')
    const corpo = (await r.json()) as { erro: string; motivo: string }
    assert.equal(corpo.motivo, 'limite-do-dia')
    assert.match(corpo.erro, /Tente de novo amanhã\. Nada foi gravado\./)
  }
  assert.equal(c.total('limite_eventos'), 40)
  assert.equal(c.total('inscritos'), 1)
  assert.equal(c.enviados.length, 0)

  // Com 39 no dia, a inscrição ainda passa.
  c.db.prepare('DELETE FROM limite_eventos WHERE id = (SELECT min(id) FROM limite_eventos)').run()
  assert.equal((await c.inscrever('cabe@exemplo.test')).status, 200)
  assert.equal((await c.inscrever('nova@exemplo.test', '203.0.113.12')).status, 503)
  // Passadas 24 horas das confirmações do dia, a inscrição volta.
  c.estado.agora = INICIO + DIA + 1
  assert.equal((await c.inscrever('nova@exemplo.test')).status, 200)
  assert.equal(c.enviados.length, 2)

  // O número vem da configuração.
  const curto = cenario({ tetoDiario: 2 })
  const codigos: number[] = []
  for (let i = 0; i < 3; i++) codigos.push((await curto.inscrever(`d${i}@exemplo.test`, `203.0.113.${40 + i}`)).status)
  assert.deepEqual(codigos, [200, 200, 503])
  assert.equal(curto.enviados.length, 2)
})

test('o teto do dia conta todo pedido igual, com o provedor aceitando ou recusando: a sonda não distingue inscrito de não inscrito', { timeout: 20_000 }, async () => {
  const sondar = async (sonda: string, provedorFora: boolean) => {
    const c = cenario()
    c.estado.provedorFora = provedorFora
    c.por('ativa@exemplo.test', 'ativo', A)
    const por = c.db.prepare('INSERT INTO limite_eventos (balde, em) VALUES (?, ?)')
    for (let i = 0; i < 36; i++) por.run('confirmacoes', INICIO - 2 * HORA)
    // A sonda, a sonda repetida e três endereços de quem sonda, até o teto de 40. Cada pedido espera o provedor responder ao anterior.
    const codigos: number[] = []
    for (const [i, email] of [sonda, sonda, 'meu1@exemplo.test', 'meu2@exemplo.test', 'meu3@exemplo.test'].entries()) {
      codigos.push((await c.inscrever(email, `203.0.113.${60 + i}`)).status)
      await c.emSegundoPlano()
    }
    const noTeto = (c.db.prepare(`SELECT count(*) AS n FROM limite_eventos WHERE balde = 'confirmacoes'`).get() as { n: number }).n
    return { codigos, noTeto, recebidos: c.enviados.map((m) => m.para), ativa: c.linha('ativa@exemplo.test')!.status }
  }
  const original = console.error
  console.error = () => {}
  try {
    for (const provedorFora of [false, true]) {
      const inscrita = await sondar('ativa@exemplo.test', provedorFora)
      const nova = await sondar('nova@exemplo.test', provedorFora)
      const quando = provedorFora ? 'com o provedor recusando' : 'com o provedor aceitando'
      assert.deepEqual(nova.codigos, [200, 200, 200, 200, 503], quando)
      assert.deepEqual(inscrita.codigos, nova.codigos, `o pedido que estoura o teto é o mesmo nos dois casos, ${quando}`)
      assert.deepEqual([nova.noTeto, inscrita.noTeto], [40, 40], quando)
      // Só o que sai muda: quem já está inscrito não recebe nada, a sonda repetida não manda segundo e-mail, e a inscrição fica como está.
      assert.deepEqual(nova.recebidos, provedorFora ? [] : ['nova@exemplo.test', 'meu1@exemplo.test', 'meu2@exemplo.test'])
      assert.deepEqual(inscrita.recebidos, provedorFora ? [] : ['meu1@exemplo.test', 'meu2@exemplo.test'])
      assert.equal(inscrita.ativa, 'ativo')
    }
  } finally {
    console.error = original
  }
})

test('confirmação recusada pelo provedor: o pedido conta no teto do dia, o limite do endereço volta, e a falha fica contada', { timeout: 10_000 }, async () => {
  const c = cenario()
  const contar = (onde: string) => (c.db.prepare(`SELECT count(*) AS n FROM limite_eventos WHERE ${onde}`).get() as { n: number }).n
  // Teto do dia, limite do endereço, confirmações recusadas e rede.
  const limites = () => [contar(`balde = 'confirmacoes'`), contar(`balde LIKE 'email:%'`), contar(`balde = '${BALDE_CONFIRMACAO_FALHOU}'`), contar(`balde LIKE 'rede:%'`)]
  const original = console.error
  console.error = () => {}
  try {
    c.estado.provedorFora = true
    for (const ip of ['203.0.113.70', '203.0.113.71', '203.0.113.72']) {
      assert.equal((await c.inscrever('nova@exemplo.test', ip)).status, 200)
      await c.emSegundoPlano()
    }
    // Três pedidos recusados: os três contam no teto do dia e como falha; o limite do endereço não ficou com nenhum.
    assert.deepEqual(limites(), [3, 0, 3, 3])
    assert.equal(c.linha('nova@exemplo.test')!.status, 'pendente')
    // Com o provedor de volta, a pessoa pede de novo na hora e recebe.
    c.estado.provedorFora = false
    assert.equal((await c.inscrever('nova@exemplo.test', '203.0.113.73')).status, 200)
    await c.emSegundoPlano()
    assert.deepEqual(c.enviados.map((m) => m.para), ['nova@exemplo.test'])
    assert.deepEqual(limites(), [4, 1, 3, 4])
    // Sem certeza de entrega, o limite do endereço fica: o e-mail pode ter saído.
    c.estado.semResposta = true
    assert.equal((await c.inscrever('outra@exemplo.test', '203.0.113.74')).status, 200)
    await c.emSegundoPlano()
    assert.deepEqual(limites(), [5, 2, 3, 5])
    assert.equal((await c.inscrever('outra@exemplo.test', '203.0.113.75')).status, 200, 'repetido há pouco: sucesso, sem e-mail')
    assert.deepEqual(limites(), [6, 2, 3, 6], 'o pedido repetido também conta no teto do dia')

    // Com o teto em 2, os pedidos recusados pelo provedor fecham o dia como os outros.
    const curto = cenario({ tetoDiario: 2 })
    curto.estado.provedorFora = true
    const codigos: number[] = []
    for (let i = 0; i < 3; i++) {
      codigos.push((await curto.inscrever(`d${i}@exemplo.test`, `203.0.113.${80 + i}`)).status)
      await curto.emSegundoPlano()
    }
    assert.deepEqual(codigos, [200, 200, 503])
  } finally {
    console.error = original
  }
})

test('provedor fora do ar: a resposta é a de sempre, a linha fica, a falha vai só ao registro, e o registro não guarda o endereço', { timeout: 10_000 }, async () => {
  const c = cenario()
  c.por('volta@exemplo.test', 'cancelado', 'c'.repeat(48), INICIO - 90 * DIA)
  const registro: string[] = []
  const original = console.error
  console.error = (...a: unknown[]) => void registro.push(a.join(' '))
  try {
    c.estado.provedorFora = true
    for (const email of ['nova@exemplo.test', 'volta@exemplo.test']) {
      const r = await c.inscrever(email)
      assert.equal(r.status, 200)
      assert.deepEqual(await r.json(), VERIFIQUE)
    }
    await c.emSegundoPlano()
  } finally {
    console.error = original
  }
  // A linha não é desfeita: se o provedor aceitou sem conseguir responder, o link que chegou continua valendo.
  assert.equal(c.linha('nova@exemplo.test')!.status, 'pendente')
  assert.equal(c.linha('volta@exemplo.test')!.status, 'pendente')
  assert.equal((await c.app.request(`/api/newsletter/confirmar?token=${c.linha('nova@exemplo.test')!.token}`)).status, 200)
  assert.equal(c.enviados.length, 0)
  assert.equal(registro.length, 2)
  assert.doesNotMatch(registro.join('\n'), /exemplo\.test/)
  assert.match(registro[0]!, /422: endereço recusado \[endereço\]/)
})

test('a resposta não espera o provedor: endereço novo e endereço já inscrito respondem igual, com o provedor lento', { timeout: 10_000 }, async () => {
  const c = cenario()
  c.por('ativa@exemplo.test', 'ativo', A)
  let soltar = (): void => {}
  c.estado.espera = new Promise<void>((ok) => { soltar = ok })
  // Se a rota esperasse o provedor, o pedido do endereço novo não voltaria enquanto ele não respondesse.
  const nova = await c.inscrever('nova@exemplo.test', '203.0.113.50')
  const ativa = await c.inscrever('ativa@exemplo.test', '203.0.113.51')
  assert.deepEqual([nova.status, await nova.json()], [200, VERIFIQUE])
  assert.deepEqual([ativa.status, await ativa.json()], [200, VERIFIQUE])
  assert.equal(c.enviados.length, 0)
  assert.equal(c.linha('nova@exemplo.test')!.status, 'pendente')
  soltar()
  await c.emSegundoPlano()
  assert.deepEqual(c.enviados.map((m) => [m.para, m.tipo]), [['nova@exemplo.test', 'confirmacao']])
})

test('limite diário por rede: no ritmo permitido por hora, a mesma rede para na oitava inscrição do dia e não fecha a inscrição dos outros', async () => {
  const c = cenario()
  const respostas: Response[] = []
  for (let h = 0; h < 3; h++) {
    c.estado.agora = INICIO + h * (HORA + 1000)
    for (let i = 0; i < 5; i++) respostas.push(await c.inscrever(`r${h}${i}@exemplo.test`))
  }
  assert.deepEqual(respostas.map((r) => r.status), [...Array<number>(8).fill(200), ...Array<number>(7).fill(429)])
  assert.equal(respostas[8]!.headers.get('retry-after'), '86400')
  assert.deepEqual(await respostas[8]!.json(), { erro: 'Muitas inscrições a partir desta conexão hoje. Tente de novo amanhã.', motivo: 'rede-dia' })
  assert.equal(c.enviados.length, 8)
  // Outra rede segue podendo: uma rede sozinha não gasta o teto do dia de todos.
  assert.equal((await c.inscrever('outra@exemplo.test', '198.51.100.7')).status, 200)
  // Passadas 24 horas das primeiras, a rede volta a poder.
  c.estado.agora = INICIO + DIA + 1000
  assert.equal((await c.inscrever('amanha@exemplo.test')).status, 200)

  const curto = cenario({ redeDiario: 2 })
  const codigos: number[] = []
  for (let i = 0; i < 3; i++) codigos.push((await curto.inscrever(`c${i}@exemplo.test`)).status)
  assert.deepEqual(codigos, [200, 200, 429])
  assert.deepEqual([redeDiario({}), redeDiario({ NEWSLETTER_REDE_DIARIO: '3' }), redeDiario({ NEWSLETTER_REDE_DIARIO: 'zero' })], [8, 3, 8])
})

test('limite por endereço: as variações que o Gmail entrega na mesma caixa contam como um endereço só, e o endereço gravado é o que a pessoa escreveu', async () => {
  const c = cenario()
  // Os endereços são montados aqui, e o arquivo não traz endereço inteiro de provedor real. A caixa tem mais de 30
  // caracteres, o que o Gmail não aceita: não é a de ninguém. O transporte é falso, e nada é enviado.
  const noGmail = (caixa: string, dominio = 'gmail.com') => [caixa, dominio].join('@')
  const variacoes = [
    noGmail('caixa.ficticia.do.teste.do.limite.por.endereco'),
    noGmail('caixaficticiadotestedolimiteporendereco'),
    noGmail('c.a.i.x.a.ficticiadotestedolimiteporendereco+aviso'),
    noGmail('caixaficticiadotestedolimiteporendereco+outro', 'googlemail.com'),
  ]
  for (const [i, v] of variacoes.entries()) {
    c.estado.agora = INICIO + i * 11 * 60_000
    assert.equal((await c.inscrever(v, `203.0.113.${60 + i}`)).status, 200)
  }
  // Três confirmações no dia para a mesma caixa; a quarta recebe a resposta de sucesso, sem e-mail e sem registro.
  assert.deepEqual(c.enviados.map((m) => m.para), variacoes.slice(0, 3))
  assert.equal(c.linha(variacoes[2]!)!.status, 'pendente')
  assert.equal(c.linha(variacoes[3]!), undefined)
  assert.equal(chaveDoEndereco(noGmail('a.b+c')), noGmail('ab'))
  assert.equal(chaveDoEndereco(noGmail('a.b+c', 'googlemail.com')), noGmail('ab'))
  assert.equal(chaveDoEndereco('a.b+c@exemplo.test'), 'a.b+c@exemplo.test')
})

test('endereço com caractere de controle ou de formatação é recusado', async () => {
  for (const ruim of ['a\u0000b@exemplo.test', 'a\u0007@exemplo.test', 'a\u200bb@exemplo.test', 'a@exem\u202eplo.test', 'a\u00adb@exemplo.test']) assert.equal(emailValido(ruim), false, JSON.stringify(ruim))
  for (const bom of ['ana@exemplo.test', 'joão.ação+x@exemplo.test']) assert.equal(emailValido(bom), true, bom)
  const c = cenario()
  assert.equal((await c.inscrever('a\u200bb@exemplo.test')).status, 400)
  assert.equal(c.total('inscritos'), 0)
})

test('campo isca com o nome novo: resposta de sucesso, nada gravado e nada enviado', async () => {
  const c = cenario()
  const r = await c.inscrever('robo@exemplo.test', '203.0.113.12', { k7q: 'preenchido' })
  assert.deepEqual([r.status, await r.json()], [200, VERIFIQUE])
  assert.deepEqual([c.total('inscritos'), c.total('limite_eventos'), c.enviados.length], [0, 0, 0])
})

test('exclusão a pedido: o endereço apagado não fica nos bytes do banco nem do arquivo de escrita adiantada', (t) => {
  const pasta = mkdtempSync(join(tmpdir(), 'newsletter-bytes-'))
  const arquivo = join(pasta, 'newsletter.db')
  const db = abrirNewsletter(arquivo)
  t.after(() => { db.close(); rmSync(pasta, { recursive: true, force: true }) })
  const por = db.prepare(`INSERT INTO inscritos (email, status, token, criado_em, confirmado_em) VALUES (?, 'ativo', ?, ?, ?)`)
  for (let i = 0; i < 40; i++) por.run(`fica${i}@exemplo.test`, `${i}`.padStart(48, 'f'), instante(INICIO), instante(INICIO))
  const alvo = 'apagar-este-endereco@exemplo.test'
  const id = Number(por.run(alvo, 'e'.repeat(48), instante(INICIO), instante(INICIO)).lastInsertRowid)
  db.prepare(`INSERT INTO entregas (remessa, inscrito_id, situacao, em) VALUES ('edicao:2026-11', ?, 'enviado', ?)`).run(id, instante(INICIO))
  const bytes = () => Buffer.concat([arquivo, `${arquivo}-wal`, `${arquivo}-shm`].filter((f) => existsSync(f)).map((f) => readFileSync(f)))
  assert.ok(bytes().includes(alvo), 'antes da exclusão o endereço está no arquivo')
  assert.equal(db.pragma('secure_delete', { simple: true }), 1)

  assert.equal(excluirInscrito(db, id), true)
  assert.equal(excluirInscrito(db, id), false)
  assert.ok(!bytes().includes(alvo), 'o endereço sobrou nos bytes')
  assert.ok(bytes().includes('fica39@exemplo.test'))
  assert.equal((db.prepare(`SELECT count(*) AS n FROM entregas`).get() as { n: number }).n, 0)

  // O pendente que a limpeza apaga também não deixa rastro.
  const velho = 'pendente-antigo@exemplo.test'
  db.prepare(`INSERT INTO inscritos (email, status, token, criado_em, confirmacao_enviada_em) VALUES (?, 'pendente', ?, ?, ?)`).run(velho, 'p'.repeat(48), instante(INICIO - 40 * DIA), instante(INICIO - 40 * DIA))
  assert.ok(bytes().includes(velho))
  assert.equal(limpar(db, INICIO).pendentes, 1)
  assert.ok(!bytes().includes(velho), 'o pendente apagado sobrou nos bytes')
})

test('exclusão com outra conexão lendo: o pedido não fica preso, e a limpeza seguinte tira o endereço do arquivo', (t) => {
  const pasta = mkdtempSync(join(tmpdir(), 'newsletter-leitor-'))
  const arquivo = join(pasta, 'newsletter.db')
  const db = abrirNewsletter(arquivo)
  const leitor = abrirNewsletter(arquivo, { somenteLeitura: true })
  t.after(() => { leitor.close(); db.close(); rmSync(pasta, { recursive: true, force: true }) })
  const por = db.prepare(`INSERT INTO inscritos (email, status, token, criado_em, confirmado_em) VALUES (?, 'ativo', ?, ?, ?)`)
  for (let i = 0; i < 40; i++) por.run(`fica${i}@exemplo.test`, `${i}`.padStart(48, 'f'), instante(INICIO), instante(INICIO))
  const alvo = 'apagar-com-leitor@exemplo.test'
  const id = Number(por.run(alvo, 'e'.repeat(48), instante(INICIO), instante(INICIO)).lastInsertRowid)
  const bytes = () => Buffer.concat([arquivo, `${arquivo}-wal`, `${arquivo}-shm`].filter((f) => existsSync(f)).map((f) => readFileSync(f)))
  // Uma cópia ou um comando no meio de uma leitura.
  leitor.exec('BEGIN')
  assert.equal((leitor.prepare(`SELECT count(*) AS n FROM inscritos`).get() as { n: number }).n, 41)
  const inicio = Date.now()
  assert.equal(excluirInscrito(db, id), true)
  assert.ok(Date.now() - inicio < 3_000, `a exclusão ficou ${Date.now() - inicio} ms esperando o leitor`)
  assert.equal(db.pragma('busy_timeout', { simple: true }), 10_000, 'a espera normal do banco volta depois do checkpoint')
  assert.equal(db.prepare(`SELECT 1 FROM inscritos WHERE id = ?`).get(id), undefined)
  assert.equal(semRastro(db), false, 'com o leitor aberto, o checkpoint diz que não terminou')
  leitor.exec('COMMIT')
  // Sem pendente vencido a apagar, a limpeza diária faz o checkpoint do mesmo jeito.
  assert.deepEqual(limpar(db, INICIO), { pendentes: 0, eventos: 0 })
  assert.ok(!bytes().includes(alvo), 'o endereço sobrou nos bytes')
  assert.ok(bytes().includes('fica39@exemplo.test'))
  assert.equal(semRastro(db), true)
})

test('e-mails: a única imagem é a marca, servida pelo site em https e com texto alternativo; nada mais é buscado na rede e os links são diretos', () => {
  const edicao = { assunto: 'Edição de teste', html: moldeEmail({ titulo: 'Edição de teste', miolo: '<p>Texto.</p>', rodape: ligacao(MARCA_CANCELAR, 'Cancelar inscrição') }), markdown: `Texto. ${MARCA_CANCELAR}` }
  const emails = {
    confirmacao: emailDeConfirmacao(A), boasVindas: emailDeBoasVindas(A), edicao: emailDaEdicao(edicao, A),
    boletim: emailDoBoletim('Aviso de teste', 'Texto com https://observacamara.org/dados/ no meio.', A), aviso: emailDeAviso('Aviso de teste', 'Texto.'),
  }
  assert.match(CONFIG.siteUrl, /^https:\/\//)
  for (const [nome, e] of Object.entries(emails)) {
    const imagens = e.html.match(/<img\b[^>]*>/g) ?? []
    assert.equal(imagens.length, 1, nome)
    assert.ok(imagens[0]!.startsWith(`<img src="${CONFIG.siteUrl}/marca/assinatura-horizontal-branca.png" width="163" height="48" alt="Observatório da Câmara" style="display:block;border:0;`), nome)
    assert.match(imagens[0]!, /font-size:18px;line-height:24px;font-weight:700;color:#ffffff;">$/)
    assert.ok(e.html.includes(`<a href="${CONFIG.siteUrl}" style="display:block;text-decoration:none;color:#ffffff;">${imagens[0]}</a>`), nome)
    // Sem pixel de leitura, folha de estilo, fonte, quadro ou fundo remotos.
    const semMarca = e.html.replace(imagens[0]!, '')
    assert.doesNotMatch(semMarca, /<(img|script|link|iframe|object|embed|video|audio|svg|picture|source|base)\b|\b(src|srcset|background|poster)\s*=|url\(|@import|@font-face/i, nome)
    // Todo link vai direto ao site ou à API do projeto: não há redirecionador que conte clique.
    for (const m of e.html.matchAll(/href="([^"]+)"/g)) assert.ok(m[1]!.startsWith(CONFIG.siteUrl) || m[1]!.startsWith(`${CONFIG.apiUrl}/api/newsletter/`), `${nome}: ${m[1]}`)
    assert.doesNotMatch(e.texto, /assinatura-horizontal|<img/, nome)
  }
  assert.match(emails.confirmacao.texto, /uma edição por mês e avisos ocasionais/)
  assert.match(emails.boasVindas.texto, /uma edição por mês, .* e avisos ocasionais/)
})

test('cancelamento: o GET só mostra o botão; o POST cancela, pelo formulário ou pelo clique único do programa de e-mail', async () => {
  const c = cenario()
  c.por('um@exemplo.test', 'ativo', A)
  c.por('dois@exemplo.test', 'ativo', B)
  const get = await c.app.request(`/api/newsletter/cancelar?token=${A}`)
  assert.equal(get.status, 200)
  assert.match(await get.text(), /<form method="post" action="\/api\/newsletter\/cancelar"/)
  await c.app.request(`/api/newsletter/cancelar?token=${A}`, { method: 'HEAD' })
  assert.equal(c.linha('um@exemplo.test')!.status, 'ativo')

  // RFC 8058: POST com o token no endereço e o corpo List-Unsubscribe=One-Click.
  const umClique = await c.form(`/api/newsletter/cancelar?token=${A}`, { 'List-Unsubscribe': 'One-Click' })
  assert.equal(umClique.status, 200)
  assert.equal(c.linha('um@exemplo.test')!.status, 'cancelado')
  assert.equal(c.linha('um@exemplo.test')!.cancelado_em, instante(INICIO))
  assert.equal(c.linha('dois@exemplo.test')!.status, 'ativo')

  assert.equal((await c.form('/api/newsletter/cancelar', { token: B })).status, 200)
  assert.equal(c.linha('dois@exemplo.test')!.status, 'cancelado')
  assert.deepEqual(inscritosAtivos(c.db), [])

  // De novo: a página diz que já estava cancelada, e a data não muda.
  c.estado.agora += DIA
  const repetido = await c.app.request(`/api/newsletter/cancelar?token=${A}`)
  assert.equal(repetido.status, 200)
  assert.match(await repetido.text(), /já estava cancelada/)
  assert.equal((await c.form('/api/newsletter/cancelar', { token: A })).status, 200)
  assert.equal(c.linha('um@exemplo.test')!.cancelado_em, instante(INICIO))

  const desconhecido = 'd'.repeat(48)
  assert.equal((await c.app.request(`/api/newsletter/cancelar?token=${desconhecido}`)).status, 404)
  assert.equal((await c.form('/api/newsletter/cancelar', { token: desconhecido })).status, 404)
  assert.equal(c.enviados.length, 0)
})

test('quem cancelou pode voltar: novo pedido, nova confirmação, e a data do cancelamento sai', async () => {
  const c = cenario()
  c.por('volta@exemplo.test', 'ativo', A, INICIO - 90 * DIA)
  await c.form('/api/newsletter/cancelar', { token: A })
  assert.equal((await c.inscrever('volta@exemplo.test')).status, 200)
  const pendente = c.linha('volta@exemplo.test')!
  assert.equal(pendente.status, 'pendente')
  assert.notEqual(pendente.token, A)
  assert.equal((await c.form('/api/newsletter/confirmar', { token: pendente.token! })).status, 200)
  const ativo = c.linha('volta@exemplo.test')!
  assert.deepEqual([ativo.status, ativo.cancelado_em], ['ativo', null])
  // O link de cancelamento antigo morreu com a troca do token.
  assert.equal((await c.form('/api/newsletter/cancelar', { token: A })).status, 404)
})

test('token fora do formato: 400, sem tocar no banco e sem devolver o que veio', async () => {
  const c = cenario()
  for (const t of ['%22%3E%3Cscript%3Ealert(1)%3C/script%3E', 'abc', 'A'.repeat(48), 'a'.repeat(47), 'a'.repeat(49), '']) {
    for (const rota of ['confirmar', 'cancelar']) {
      const r = await c.app.request(`/api/newsletter/${rota}?token=${t}`)
      assert.equal(r.status, 400, `${rota} ${t}`)
      assert.doesNotMatch(await r.text(), /<script>|alert\(1\)/)
      assert.equal((await c.form(`/api/newsletter/${rota}`, { token: decodeURIComponent(t) })).status, 400)
    }
  }
})

test('veto: só o link assinado abre a página; o GET não veta e o POST veta uma vez', async () => {
  const c = cenario()
  c.db.prepare(`INSERT INTO edicoes (edicao, assunto, html, markdown, gerada_em) VALUES ('2026-11', 'Assunto <b>da</b> semana', '<p>x</p>', 'x', ?)`).run(instante(INICIO))
  const situacao = () => (c.db.prepare(`SELECT status, vetada_em AS vetadaEm FROM edicoes WHERE edicao = '2026-11'`).get() as { status: string; vetadaEm: string | null })
  const sig = assinarVeto(SEGREDO, '2026-11')
  assert.equal(urlVeto(SEGREDO, '2026-11'), `${CONFIG.apiUrl}/api/newsletter/veto?edicao=2026-11&sig=${sig}`)
  assert.equal(verificarVeto(SEGREDO, '2026-11', sig), true)

  // Assinatura de outra edição, de outro segredo, inventada ou ausente.
  for (const ruim of [assinarVeto(SEGREDO, '2026-10'), assinarVeto('outro-segredo-'.padEnd(40, 'y'), '2026-11'), 'f'.repeat(64), sig.toUpperCase(), 'xyz', '']) {
    assert.equal((await c.app.request(`/api/newsletter/veto?edicao=2026-11&sig=${ruim}`)).status, 400, ruim)
    assert.equal((await c.form('/api/newsletter/veto', { edicao: '2026-11', sig: ruim })).status, 400, ruim)
  }
  assert.equal((await c.app.request(`/api/newsletter/veto?edicao=2026-52&sig=${sig}`)).status, 400)

  const get = await c.app.request(`/api/newsletter/veto?edicao=2026-11&sig=${sig}`)
  assert.equal(get.status, 200)
  const pagina = await get.text()
  assert.match(pagina, /Vetar esta edição/)
  assert.match(pagina, /Assunto &#60;b&#62;da/)
  assert.doesNotMatch(pagina, /<b>da/)
  assert.equal(situacao().status, 'previa')

  assert.equal((await c.form('/api/newsletter/veto', { edicao: '2026-11', sig })).status, 200)
  assert.deepEqual(situacao(), { status: 'vetada', vetadaEm: instante(INICIO) })
  assert.equal((await c.form('/api/newsletter/veto', { edicao: '2026-11', sig })).status, 409)
  const depois = await c.app.request(`/api/newsletter/veto?edicao=2026-11&sig=${sig}`)
  assert.equal(depois.status, 200)
  assert.match(await depois.text(), /já foi vetada/)

  const outra = assinarVeto(SEGREDO, '2026-12')
  assert.equal((await c.app.request(`/api/newsletter/veto?edicao=2026-12&sig=${outra}`)).status, 404)
  assert.equal((await c.form('/api/newsletter/veto', { edicao: '2026-12', sig: outra })).status, 404)
})

test('inscrição desligada, sem segredo, sem provedor ou sem banco: 503 e nada é gravado', async () => {
  for (const o of [{ ligada: false }, { segredo: null }, { semEnvio: true }]) {
    const c = cenario(o)
    for (const extra of [{}, { website: 'x' }]) {
      const r = await c.inscrever('cedo@exemplo.test', '203.0.113.20', extra)
      assert.equal(r.status, 503, JSON.stringify(o))
      assert.deepEqual(await r.json(), { erro: 'A inscrição na newsletter não está aberta no momento.', motivo: 'fechada' })
    }
    assert.equal((await c.inscrever('inválido')).status, 503)
    assert.equal(c.total('inscritos') + c.total('limite_eventos'), 0)
    assert.equal(c.enviados.length, 0)
  }

  const semBanco = cenario({ semBanco: true })
  assert.equal((await semBanco.inscrever('cedo@exemplo.test')).status, 503)
  for (const caminho of [`/api/newsletter/confirmar?token=${A}`, `/api/newsletter/cancelar?token=${A}`, `/api/newsletter/veto?edicao=2026-11&sig=${assinarVeto(SEGREDO, '2026-11')}`]) {
    const r = await semBanco.app.request(caminho)
    assert.equal(r.status, 503, caminho)
    assert.match(await r.text(), /Newsletter fora do ar/)
  }
  assert.equal((await semBanco.form('/api/newsletter/confirmar', { token: A })).status, 503)
  assert.equal((await semBanco.form('/api/newsletter/cancelar', { token: A })).status, 503)

  // API montada sem a newsletter, como nos outros testes.
  const app = criarApp({ rankings: abrirRankings(':memory:'), fontes: () => null, relogio })
  const r = await app.request('/api/newsletter/inscricao', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: 'cedo@exemplo.test' }) })
  assert.equal(r.status, 503)
})

test('com a inscrição desligada, quem já está no banco ainda confirma e cancela; sem segredo, o veto responde 503', async () => {
  const c = cenario({ ligada: false, semEnvio: true })
  c.por('fica@exemplo.test', 'pendente', A)
  assert.equal((await c.form('/api/newsletter/confirmar', { token: A })).status, 200)
  const ativo = c.linha('fica@exemplo.test')!
  assert.equal(ativo.status, 'ativo')
  assert.equal((await c.form('/api/newsletter/cancelar', { token: ativo.token! })).status, 200)
  assert.equal(c.linha('fica@exemplo.test')!.status, 'cancelado')

  const semSegredo = cenario({ segredo: null })
  assert.equal((await semSegredo.app.request(`/api/newsletter/veto?edicao=2026-11&sig=${assinarVeto(SEGREDO, '2026-11')}`)).status, 503)
})

test('limpeza: saem os pendentes com mais de 30 dias e os eventos de limite com mais de 24 horas; o resto fica', () => {
  const db = abrirNewsletter(':memory:')
  const por = db.prepare(`INSERT INTO inscritos (email, status, token, criado_em, confirmacao_enviada_em) VALUES (?, ?, ?, ?, ?)`)
  const ha = (dias: number) => instante(INICIO - dias * DIA)
  por.run('pendente-velho@exemplo.test', 'pendente', '1'.repeat(48), ha(40), ha(31))
  // Pediu de novo há 29 dias: o prazo conta do último e-mail de confirmação.
  por.run('pendente-novo@exemplo.test', 'pendente', '2'.repeat(48), ha(40), ha(29))
  por.run('pendente-sem-envio@exemplo.test', 'pendente', '3'.repeat(48), ha(31), null)
  por.run('ativo-velho@exemplo.test', 'ativo', '4'.repeat(48), ha(400), ha(400))
  por.run('cancelado-velho@exemplo.test', 'cancelado', '5'.repeat(48), ha(400), ha(400))
  const evento = db.prepare('INSERT INTO limite_eventos (balde, em) VALUES (?, ?)')
  evento.run('confirmacoes', INICIO - 25 * HORA)
  evento.run('confirmacoes', INICIO - 23 * HORA)

  assert.deepEqual(limpar(db, INICIO), { pendentes: 2, eventos: 1 })
  assert.deepEqual(contagens(db), { ativos: 1, pendentes: 1, cancelados: 1, edicoes: 0 })
  assert.deepEqual((db.prepare(`SELECT email FROM inscritos WHERE status = 'pendente'`).all() as { email: string }[]).map((l) => l.email), ['pendente-novo@exemplo.test'])
  assert.deepEqual(limpar(db, INICIO), { pendentes: 0, eventos: 0 })
})

test('banco em arquivo próprio: permissão 600, esquema completo na abertura, e reabrir não perde nem refaz nada', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'newsletter-'))
  try {
    const arquivo = join(pasta, 'dados', 'newsletter.db')
    const a = abrirNewsletter(arquivo)
    a.prepare(`INSERT INTO inscritos (email, status, token, criado_em) VALUES ('guardado@exemplo.test', 'ativo', ?, ?)`).run(A, instante(INICIO))
    assert.equal(statSync(arquivo).mode & 0o777, 0o600)
    assert.equal(statSync(`${arquivo}-wal`).mode & 0o777, 0o600)
    assert.throws(() => a.prepare(`INSERT INTO inscritos (email, status, token, criado_em) VALUES ('x@exemplo.test', 'outro', ?, ?)`).run(B, instante(INICIO)), /CHECK/)
    a.close()

    const b = abrirNewsletter(arquivo)
    assert.equal(b.pragma('user_version', { simple: true }), 6)
    assert.deepEqual(contagens(b), { ativos: 1, pendentes: 0, cancelados: 0, edicoes: 0 })
    const tabelas = (b.prepare(`SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`).all() as { name: string }[]).map((t) => t.name)
    assert.deepEqual(tabelas, ['admin_desafios', 'admin_passkeys', 'admin_sessoes', 'boletins', 'edicoes', 'entregas', 'inscritos', 'limite_eventos', 'travas'])
    const colunas = (b.prepare(`SELECT name FROM pragma_table_info('inscritos')`).all() as { name: string }[]).map((c) => c.name).join(' ')
    assert.doesNotMatch(colunas, /ip|agent|navegador/)
    b.close()

    const leitura = abrirNewsletter(arquivo, { somenteLeitura: true })
    assert.equal(contagens(leitura).ativos, 1)
    assert.throws(() => leitura.prepare('DELETE FROM inscritos').run(), /readonly/)
    leitura.close()
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('ambiente: desligada por padrão e sem criar banco; ligada, pede segredo e chave em arquivo de permissão 600, sem derrubar a API', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'newsletter-'))
  try {
    const arquivo = join(pasta, 'dados', 'newsletter.db')
    const desligada = newsletterDoAmbiente(pasta, {})
    assert.deepEqual([desligada.contexto.ligada, desligada.contexto.db, desligada.contexto.segredo, desligada.contexto.enviar], [false, null, null, null])
    assert.match(desligada.situacao, /desligada/)
    assert.equal(desligada.contexto.tetoDiario, 40)
    assert.equal(newsletterDoAmbiente(pasta, { NEWSLETTER_TETO_DIARIO: ' 15 ' }).contexto.tetoDiario, 15)
    for (const ruim of ['', '0', '-3', '2.5', 'muitos', '100000']) assert.equal(tetoDiario({ NEWSLETTER_TETO_DIARIO: ruim }), 40, ruim)
    assert.equal(existsSync(arquivo), false)

    const segredo = join(pasta, 'segredo')
    const chave = join(pasta, 'chave')
    writeFileSync(segredo, `${'s'.repeat(64)}\n`, { mode: 0o600 })
    writeFileSync(chave, 'chave-ficticia-de-teste\n', { mode: 0o600 })

    const semChave = newsletterDoAmbiente(pasta, { NEWSLETTER_LIGADA: '1', NEWSLETTER_SEGREDO_ARQUIVO: segredo })
    assert.deepEqual([semChave.contexto.ligada, semChave.contexto.segredo, semChave.contexto.enviar], [true, 's'.repeat(64), null])
    assert.match(semChave.situacao, /responde 503: RESEND_CHAVE_ARQUIVO não definida/)
    assert.equal(existsSync(arquivo), true)
    semChave.contexto.db?.close()

    // O endereço do provedor aponta para a própria máquina: nada daqui alcança o provedor de verdade, e o envio nem é chamado.
    const pronta = newsletterDoAmbiente(pasta, { NEWSLETTER_LIGADA: 'sim', NEWSLETTER_SEGREDO_ARQUIVO: segredo, RESEND_CHAVE_ARQUIVO: chave, RESEND_URL: 'http://127.0.0.1:9' })
    assert.equal(pronta.situacao, 'inscrição ligada')
    assert.equal(typeof pronta.contexto.enviar, 'function')
    pronta.contexto.db?.close()

    // Desligada depois de ter existido: o banco continua aberto para confirmar e cancelar.
    const depois = newsletterDoAmbiente(pasta, {})
    assert.equal(depois.contexto.ligada, false)
    assert.ok(depois.contexto.db)
    depois.contexto.db?.close()

    const outro = join(pasta, 'outro', 'lista.db')
    newsletterDoAmbiente(pasta, { NEWSLETTER_LIGADA: '1', NEWSLETTER_BANCO: outro }).contexto.db?.close()
    assert.equal(existsSync(outro), true)

    chmodSync(segredo, 0o644)
    assert.throws(() => lerSegredo(segredo), /permissão 644/)
    const aberto = newsletterDoAmbiente(pasta, { NEWSLETTER_LIGADA: '1', NEWSLETTER_SEGREDO_ARQUIVO: segredo, RESEND_CHAVE_ARQUIVO: chave })
    assert.equal(aberto.contexto.segredo, null)
    assert.match(aberto.situacao, /responde 503: o arquivo do segredo tem permissão 644/)
    assert.doesNotMatch(aberto.situacao, /s{64}|chave-ficticia|newsletter-/)
    aberto.contexto.db?.close()
    chmodSync(segredo, 0o600)
    writeFileSync(segredo, 'curto')
    assert.throws(() => lerSegredo(segredo), /32 caracteres/)
    assert.throws(() => lerSegredo(undefined), /NEWSLETTER_SEGREDO_ARQUIVO não definida/)
    assert.throws(() => lerSegredo(join(pasta, 'nao-existe')), /não existe/)
    assert.throws(() => lerSegredo(pasta), /não aponta para um arquivo/)
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('comandos: estado traz só contagens, e limpar não cria banco', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'newsletter-'))
  try {
    const arquivo = join(pasta, 'dados', 'newsletter.db')
    assert.deepEqual(comando('limpar', pasta, {}, INICIO), ['banco ainda não existe: nada a limpar'])
    assert.match(comando('estado', pasta, {}, INICIO).join('\n'), /inscrição: desligada[\s\S]*banco ainda não existe/)
    assert.equal(existsSync(arquivo), false)

    const db = abrirNewsletter(arquivo)
    const por = db.prepare(`INSERT INTO inscritos (email, status, token, criado_em, confirmacao_enviada_em) VALUES (?, ?, ?, ?, ?)`)
    por.run('ativa@exemplo.test', 'ativo', A, instante(INICIO), instante(INICIO))
    por.run('esquecida@exemplo.test', 'pendente', B, instante(INICIO - 31 * DIA), instante(INICIO - 31 * DIA))
    db.close()

    const estado = comando('estado', pasta, {}, INICIO).join('\n')
    assert.match(estado, /inscritos: ativos 1, pendentes 1, cancelados 0/)
    assert.match(estado, /teto diário de confirmações: 40/)
    assert.match(comando('estado', pasta, { NEWSLETTER_TETO_DIARIO: '25' }, INICIO).join('\n'), /teto diário de confirmações: 25/)
    assert.match(estado, /falta: NEWSLETTER_SEGREDO_ARQUIVO não definida/)
    assert.doesNotMatch(estado, /@|exemplo/)
    assert.deepEqual(comando('limpar', pasta, {}, INICIO), ['pendentes apagados: 1; eventos de limite apagados: 0'])
    assert.match(comando('estado', pasta, {}, INICIO).join('\n'), /ativos 1, pendentes 0, cancelados 0/)
    assert.throws(() => comando('enviar', pasta, {}, INICIO), /uso: newsletter estado \| limpar/)
    // Reabrir pede a remessa pelo nome, não aceita outra coisa no lugar e não diz que reabriu o que não existe.
    assert.throws(() => comando('reabrir', pasta, {}, INICIO, 'edicao:2026-11'), /edicao:2026-11 não existe; nada mudou/)
    assert.throws(() => comando('reabrir', pasta, {}, INICIO, 'boletim:3'), /boletim:3 não existe; nada mudou/)
    for (const alvo of [undefined, 'edicao:2026-13', 'edicao:2026-W48', "boletim:1' OR 1=1", '2026-11']) assert.throws(() => comando('reabrir', pasta, {}, INICIO, alvo), /uso: newsletter reabrir/)
    assert.throws(() => comando('reabrir', pasta, {}, INICIO, 'edicao:2026-11', '--tudo'), /uso: newsletter reabrir/)
    for (const args of [['edicao:2026-11'], ['edicao:2026-11', '1'], ['edicao:2026-11', '1', 'talvez'], ['edicao:2026-11', 'um', 'enviado'], ['2026-11', '1', 'enviado'], ['edicao:2026-11', '1', 'enviado', 'falha']]) {
      assert.throws(() => comando('resolver', pasta, {}, INICIO, ...args), /uso: newsletter resolver/)
    }

    // Edição dada como enviada com uma falha esgotada e um envio sem certeza: o operador reabre só a falha e registra o que conferiu.
    const banco = abrirNewsletter(arquivo)
    const outra = Number(banco.prepare(`INSERT INTO inscritos (email, status, token, criado_em) VALUES ('outra@exemplo.test', 'ativo', ?, ?)`).run('c'.repeat(48), instante(INICIO)).lastInsertRowid)
    banco.prepare(`INSERT INTO edicoes (edicao, assunto, html, markdown, status, enviados, falhas, gerada_em, enviada_em) VALUES ('2026-11', 'Edição', '<p></p>', '', 'enviada', 0, 2, ?, ?)`).run(instante(INICIO), instante(INICIO))
    const entrega = banco.prepare(`INSERT INTO entregas (remessa, inscrito_id, situacao, tentativas, em) VALUES ('edicao:2026-11', ?, ?, ?, ?)`)
    entrega.run(1, 'incerta', 1, instante(INICIO))
    entrega.run(outra, 'falha', 3, instante(INICIO))
    // Quem confirmou a inscrição um dia depois do envio não recebe a edição antiga quando ela é reaberta.
    banco.prepare(`INSERT INTO inscritos (email, status, token, criado_em, confirmado_em) VALUES ('chegou-depois@exemplo.test', 'ativo', ?, ?, ?)`).run('d'.repeat(48), instante(INICIO + DIA), instante(INICIO + DIA))
    banco.close()
    const edicao = () => {
      const b = abrirNewsletter(arquivo)
      try { return b.prepare(`SELECT status, enviados, falhas, enviada_em FROM edicoes WHERE edicao = '2026-11'`).get() } finally { b.close() }
    }
    assert.deepEqual(comando('reabrir', pasta, {}, INICIO, 'edicao:2026-11', '--so-falhas'), ['edicao:2026-11: entregas reabertas: 1 (só as falhas); a remessa voltou a envio, com 1 na fila do próximo lote; 1 inscrito que confirmou a inscrição depois do primeiro envio fica de fora'])
    assert.deepEqual(edicao(), { status: 'enviando', enviados: 0, falhas: 1, enviada_em: null })
    assert.deepEqual(comando('reabrir', pasta, {}, INICIO, 'edicao:2026-11', '--so-falhas'), ['edicao:2026-11: nenhuma entrega a reabrir entre as falhas; nada mudou'])
    assert.throws(() => comando('resolver', pasta, {}, INICIO, 'edicao:2026-11', String(outra), 'enviado'), /não há entrega registrada para esse inscrito nessa remessa; nada mudou/)
    assert.deepEqual(comando('resolver', pasta, {}, INICIO, 'edicao:2026-11', '1', 'enviado'), ['edicao:2026-11: inscrito 1 registrado como enviado; a remessa segue em envio: 0 sem certeza e 1 na fila'])
    assert.throws(() => comando('resolver', pasta, {}, INICIO, 'edicao:2026-11', '1', 'falha'), /a entrega está como "enviado": só a que ficou sem certeza se resolve; nada mudou/)
    assert.deepEqual(edicao(), { status: 'enviando', enviados: 1, falhas: 0, enviada_em: null })
    assert.deepEqual(comando('reabrir', pasta, {}, INICIO, 'edicao:2026-11'), ['edicao:2026-11: nenhuma entrega a reabrir; nada mudou'])
    assert.throws(() => comando(undefined, pasta, {}, INICIO), /uso:/)
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('o site pode enviar o formulário; a página sai com política própria e sem cache; o resto da API continua só de leitura', async () => {
  const c = cenario()
  const consulta = (caminho: string, origem: string) => c.app.request(caminho, {
    method: 'OPTIONS', headers: { Origin: origem, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
  })
  const pre = await consulta('/api/newsletter/inscricao', SITE)
  assert.equal(pre.status, 204)
  assert.equal(pre.headers.get('access-control-allow-origin'), SITE)
  assert.match(pre.headers.get('access-control-allow-methods') ?? '', /POST/)
  assert.match(pre.headers.get('access-control-allow-headers') ?? '', /content-type/i)
  assert.equal((await consulta('/api/newsletter/inscricao', 'https://exemplo.test')).headers.get('access-control-allow-origin'), null)
  assert.doesNotMatch((await consulta('/api/ranking', SITE)).headers.get('access-control-allow-methods') ?? '', /POST/)

  const r = await c.app.request('/api/newsletter/inscricao', { method: 'POST', headers: { Origin: SITE, 'content-type': 'application/json' }, body: JSON.stringify({ email: 'cors@exemplo.test' }) })
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('access-control-allow-origin'), SITE)

  assert.equal((await c.app.request('/api/ranking', { method: 'POST' })).status, 405)
  for (const method of ['PUT', 'PATCH', 'DELETE']) assert.equal((await c.app.request('/api/newsletter/inscricao', { method })).status, 405)
  assert.equal((await c.app.request('/api/newsletter/outra', { method: 'POST' })).status, 404)
  assert.equal((await c.app.request('/api/newsletter/inscricao')).status, 404)

  const pagina = await c.app.request(`/api/newsletter/confirmar?token=${A}`)
  assert.equal(pagina.status, 404)
  assert.match(pagina.headers.get('content-type') ?? '', /text\/html/)
  assert.equal(pagina.headers.get('content-security-policy'), "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")
  assert.equal(pagina.headers.get('cache-control'), 'no-store')
  assert.equal(pagina.headers.get('x-content-type-options'), 'nosniff')
  assert.equal(pagina.headers.get('referrer-policy'), 'no-referrer')
  assert.equal(pagina.headers.get('etag'), null)

  const leitura = await c.app.request('/api/legislatura')
  assert.equal(leitura.status, 200)
  assert.doesNotMatch(leitura.headers.get('content-security-policy') ?? '', /style-src|form-action/)
  assert.equal(leitura.headers.get('cache-control'), 'public, max-age=300')
})

test('corpo grande demais não é lido', async () => {
  const c = cenario()
  const body = JSON.stringify({ email: 'grande@exemplo.test', website: '', enchimento: 'x'.repeat(8 * 1024) })
  const declarado = await c.app.request('/api/newsletter/inscricao', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': String(body.length) }, body })
  assert.equal(declarado.status, 413)
  const semTamanho = await c.app.request('/api/newsletter/inscricao', { method: 'POST', headers: { 'content-type': 'application/json' }, body })
  assert.notEqual(semTamanho.status, 200)
  assert.equal(c.total('inscritos'), 0)
  assert.equal(c.enviados.length, 0)
})

test('limite geral por rede vale também para a newsletter', async () => {
  const app = criarApp({ rankings: abrirRankings(':memory:'), fontes: () => null, relogio, limitePorMinuto: 2, newsletter: { db: abrirNewsletter(':memory:'), segredo: SEGREDO, enviar: null, ligada: false } })
  const codigos: number[] = []
  for (let i = 0; i < 3; i++) codigos.push((await app.request(`/api/newsletter/cancelar?token=${A}`, { headers: { 'cf-connecting-ip': '203.0.113.30' } })).status)
  assert.deepEqual(codigos, [404, 404, 429])
})

test('e-mails e páginas: nome do projeto, ressalva de independência, links do site e da API, sem travessão nem script; as páginas, sem imagem', () => {
  const confirmacao = emailDeConfirmacao(A)
  const boasVindas = emailDeBoasVindas(A)
  for (const e of [confirmacao, boasVindas]) {
    for (const t of [e.assunto, e.html, e.texto]) {
      assert.doesNotMatch(t, /[—–]|<script|Senado|senador|por semana|semanal/i)
      assert.match(t, /Observatório da Câmara/)
    }
    for (const t of [e.html, e.texto]) {
      assert.match(t, /sem vínculo com a Câmara dos Deputados/)
      assert.ok(t.includes(CONFIG.siteUrl))
    }
    assert.match(e.html, /<html lang="pt-BR">/)
    assert.match(e.html, /width="600"/)
    assert.match(e.html, /#0B6B3A/)
  }
  const confirmar = `${CONFIG.apiUrl}/api/newsletter/confirmar?token=${A}`
  const cancelar = `${CONFIG.apiUrl}/api/newsletter/cancelar?token=${A}`
  assert.ok(confirmacao.html.includes(confirmar) && confirmacao.texto.includes(confirmar))
  assert.match(confirmacao.texto, /O link vale por 7 dias/)
  assert.ok(boasVindas.html.includes(cancelar) && boasVindas.texto.includes(cancelar))
  assert.match(boasVindas.texto, /deputados/)

  assert.equal(remetente('noreply'), 'Observatório da Câmara <noreply@observacamara.org>')
  assert.equal(remetente('newsletter'), 'Observatório da Câmara <newsletter@observacamara.org>')

  const acao = paginaAcao('Cancelar inscrição', 'Você deixará de receber <b>tudo</b>.', 'Cancelar inscrição', '/api/newsletter/cancelar', B)
  for (const h of [acao, paginaMensagem('Link inválido', 'Texto.')]) {
    assert.equal((h.match(/<main>/g) ?? []).length, 1)
    assert.match(h, /<html lang="pt-BR">/)
    assert.match(h, /noindex/)
    assert.match(h, /focus-visible/)
    assert.ok(h.includes(`href="${CONFIG.siteUrl}"`))
    assert.match(h, /sem vínculo com a Câmara dos Deputados/)
    assert.doesNotMatch(h, /[—–]|<img|<script|Senado|Saiba mais|Clique aqui/)
  }
  assert.match(acao, /<form method="post" action="\/api\/newsletter\/cancelar"/)
  assert.match(acao, />Cancelar inscrição<\/button>/)
  assert.doesNotMatch(acao, /<b>tudo/)

  // O pedido ao provedor: um destinatário, resposta no contato, cabeçalhos do cancelamento, sem cópia.
  const corpo = corpoDoEnvio({
    de: remetente('noreply'), para: 'ana@exemplo.test', resposta: CONFIG.emailResposta, assunto: boasVindas.assunto, html: boasVindas.html, texto: boasVindas.texto,
    cabecalhos: cabecalhosCancelamento(A), tipo: 'boas-vindas', idempotencia: 'teste',
  })
  assert.deepEqual(corpo.to, ['ana@exemplo.test'])
  assert.equal(corpo.reply_to, CONFIG.emailResposta)
  assert.deepEqual(corpo.headers, { 'List-Unsubscribe': `<${cancelar}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' })
  assert.deepEqual(corpo.tags, [{ name: 'projeto', value: 'observatorio-camara' }, { name: 'tipo', value: 'newsletter-boas-vindas' }])
  assert.deepEqual(Object.keys(corpo).sort(), ['from', 'headers', 'html', 'reply_to', 'subject', 'tags', 'text', 'to'])
})
