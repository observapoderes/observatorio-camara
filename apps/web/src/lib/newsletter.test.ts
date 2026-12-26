import assert from 'node:assert/strict'
import { test } from 'node:test'
import { API_URL } from './config'
import { inscrever, interpretar, problemaDoEmail } from './newsletter'

test('endereço: vazio e incompleto são recusados antes do pedido; o resto fica para a API', () => {
  assert.equal(problemaDoEmail('   '), 'digite o seu e-mail.')
  for (const ruim of ['sem-arroba', 'a@b', 'a b@exemplo.test', '@exemplo.test']) assert.match(problemaDoEmail(ruim) ?? '', /parece incompleto/, ruim)
  for (const bom of ['ana@exemplo.test', '  ana.silva+boletim@sub.exemplo.test  ']) assert.equal(problemaDoEmail(bom), null, bom)
})

test('sucesso: usa a frase da API e, sem ela, a frase padrão', () => {
  assert.deepEqual(interpretar(200, { ok: true, mensagem: 'Mensagem da API.' }), { tipo: 'ok', mensagem: 'Mensagem da API.' })
  assert.deepEqual(interpretar(200, null), { tipo: 'ok', mensagem: 'Verifique seu e-mail para confirmar a inscrição.' })
})

test('inscrição fechada e limite do dia viram aviso, não erro, e dizem que nada foi gravado', () => {
  const fechada = interpretar(503, { erro: 'A inscrição na newsletter não está aberta no momento.', motivo: 'fechada' })
  assert.equal(fechada.tipo, 'aviso')
  const cheia = interpretar(503, { erro: 'A newsletter chegou ao limite de inscrições de hoje.', motivo: 'limite-do-dia' })
  assert.equal(cheia.tipo, 'aviso')
  if (fechada.tipo !== 'aviso' || cheia.tipo !== 'aviso') return
  assert.equal(fechada.titulo, 'A inscrição ainda não está aberta')
  assert.match(cheia.texto, /Tente de novo amanhã\./)
  for (const a of [fechada, cheia]) {
    assert.match(a.texto, /O seu e-mail não foi gravado\./)
    assert.doesNotMatch(`${a.titulo} ${a.texto}`, /erro|falha|defeito/i)
  }
})

test('erros: 429 com a frase da API, 400 no campo e o resto com frase própria', () => {
  assert.deepEqual(interpretar(429, { erro: 'Muitas tentativas a partir desta conexão. Tente de novo em uma hora.' }), {
    tipo: 'erro', frase: 'muitas tentativas a partir desta conexão. Tente de novo em uma hora.', noCampo: false,
  })
  assert.deepEqual(interpretar(429, 'texto solto'), { tipo: 'erro', frase: 'muitas tentativas a partir desta conexão. Tente de novo em uma hora.', noCampo: false })
  assert.deepEqual(interpretar(400, { erro: 'E-mail inválido.' }), { tipo: 'erro', frase: 'o endereço parece incompleto. Confira e tente de novo.', noCampo: true })
  // O limite do dia por rede chega como 429, com a frase da API.
  assert.deepEqual(interpretar(429, { erro: 'Muitas inscrições a partir desta conexão hoje. Tente de novo amanhã.', motivo: 'rede-dia' }), {
    tipo: 'erro', frase: 'muitas inscrições a partir desta conexão hoje. Tente de novo amanhã.', noCampo: false,
  })
  // A API já não devolve falha de envio na inscrição: um 503 com esse motivo cai na frase geral, sem prometer que nada foi gravado.
  const envio = interpretar(503, { erro: 'x', motivo: 'envio' })
  assert.equal(envio.tipo === 'erro' && !/Nada foi gravado/.test(envio.frase), true)
  // 503 sem motivo conhecido (limite geral da API), 500 e 413: não prometem que nada foi gravado.
  for (const [status, corpo] of [[503, { erro: 'Muitos acessos ao mesmo tempo.' }], [500, {}], [413, null], [404, undefined]] as const) {
    const r = interpretar(status, corpo)
    assert.deepEqual(r, { tipo: 'erro', frase: 'não foi possível concluir a inscrição agora. Tente de novo em alguns minutos.', noCampo: false }, String(status))
  }
})

test('pedido: POST em JSON na rota da API, com o e-mail aparado e a isca; resposta que não é JSON e queda de rede não estouram', async () => {
  const pedidos: { url: string; init: RequestInit }[] = []
  const buscar = (async (url: RequestInfo | URL, init?: RequestInit) => {
    pedidos.push({ url: String(url), init: init ?? {} })
    return Response.json({ ok: true, mensagem: 'Verifique seu e-mail para confirmar a inscrição.' })
  }) as typeof fetch
  assert.deepEqual(await inscrever('  ana@exemplo.test ', '', buscar), { tipo: 'ok', mensagem: 'Verifique seu e-mail para confirmar a inscrição.' })
  assert.equal(pedidos.length, 1)
  assert.equal(pedidos[0]!.url, `${API_URL}/api/newsletter/inscricao`)
  assert.equal(pedidos[0]!.init.method, 'POST')
  assert.deepEqual(pedidos[0]!.init.headers, { 'Content-Type': 'application/json' })
  assert.deepEqual(JSON.parse(String(pedidos[0]!.init.body)), { email: 'ana@exemplo.test', k7q: '' })
  assert.equal(pedidos[0]!.init.credentials, undefined)

  const semJson = (async () => new Response('<html>fora do ar</html>', { status: 502 })) as typeof fetch
  assert.equal((await inscrever('ana@exemplo.test', '', semJson)).tipo, 'erro')
  const semRede = (async () => { throw new TypeError('Failed to fetch') }) as typeof fetch
  assert.deepEqual(await inscrever('ana@exemplo.test', '', semRede), { tipo: 'erro', frase: 'sem conexão com o servidor. Confira a sua internet e tente de novo.', noCampo: false })
})
