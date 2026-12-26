import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fraseDoErro, fraseDoLote, PAINEIS, paginas, pedir, plural, quando, SEM_API, situacaoDaEdicao, textoDaEdicao } from './admin'
import { API_URL } from './config'

type Chamada = { url: string; init: RequestInit }
const api = (status: number, corpo: unknown, chamadas: Chamada[] = []): typeof fetch =>
  (async (url: string | URL | Request, init?: RequestInit) => {
    chamadas.push({ url: String(url), init: init ?? {} })
    return new Response(corpo === undefined ? 'não é JSON' : JSON.stringify(corpo), { status })
  }) as typeof fetch

test('todo pedido vai à API do painel com o cookie da sessão e sem cache; com corpo, vai por POST em JSON', async () => {
  const chamadas: Chamada[] = []
  const buscar = api(200, { autenticado: false }, chamadas)
  assert.deepEqual(await pedir('/estado', {}, buscar), { ok: true, dados: { autenticado: false } })
  await pedir('/entrada/senha', { corpo: { senha: 'senha-ficticia' } }, buscar)
  await pedir('/newsletter/inscritos/7', { metodo: 'DELETE' }, buscar)
  await pedir('/sair', { metodo: 'POST' }, buscar)
  assert.deepEqual(chamadas.map((c) => [c.url, c.init.method, c.init.credentials, c.init.cache]), [
    [`${API_URL}/api/admin/estado`, 'GET', 'include', 'no-store'],
    [`${API_URL}/api/admin/entrada/senha`, 'POST', 'include', 'no-store'],
    [`${API_URL}/api/admin/newsletter/inscritos/7`, 'DELETE', 'include', 'no-store'],
    [`${API_URL}/api/admin/sair`, 'POST', 'include', 'no-store'],
  ])
  assert.equal(chamadas[1]!.init.body, '{"senha":"senha-ficticia"}')
  assert.deepEqual(chamadas[1]!.init.headers, { 'Content-Type': 'application/json' })
  // Sem corpo não vai cabeçalho nem corpo: o pedido de saída não depende de consulta prévia do navegador.
  assert.deepEqual([chamadas[3]!.init.headers, chamadas[3]!.init.body], [undefined, undefined])
})

test('erro: vale a frase da API; sem ela, uma frase pelo código; e o pedido de entrar de novo é repassado', async () => {
  assert.deepEqual(await pedir('/x', {}, api(401, { erro: 'Senha incorreta.' })), { ok: false, status: 401, erro: 'Senha incorreta.', confirmar: false, motivo: null })
  assert.deepEqual(
    await pedir('/cadastro/opcoes', { metodo: 'POST' }, api(403, { erro: 'Confirme de novo que é você para fazer esta mudança.', confirmar: true })),
    { ok: false, status: 403, erro: 'Confirme de novo que é você para fazer esta mudança.', confirmar: true, motivo: null },
  )
  const cheio = await pedir('/newsletter/boletins', { corpo: {} }, api(429, { erro: 'O limite de envios de hoje foi atingido. Continue amanhã.', motivo: 'limite-do-dia' }))
  assert.equal(!cheio.ok && cheio.motivo, 'limite-do-dia')
  assert.equal(fraseDoErro(401, null), 'Entre no painel para continuar.')
  assert.equal(fraseDoErro(403, {}), 'Este endereço não pode usar o painel.')
  assert.equal(fraseDoErro(429, { erro: '  ' }), 'Muitas tentativas. Tente de novo mais tarde.')
  assert.equal(fraseDoErro(503, { erro: 7 }), 'O painel não está ligado no servidor.')
  assert.equal(fraseDoErro(500, undefined), 'A API respondeu 500.')
  // Resposta de erro que não é JSON não derruba a tela.
  assert.deepEqual(await pedir('/x', {}, api(502, undefined)), { ok: false, status: 502, erro: 'A API respondeu 502.', confirmar: false, motivo: null })
})

test('sem rede, o pedido não lança: devolve a frase de falha com status 0', async () => {
  const semRede = (async () => { throw new TypeError('fetch failed') }) as typeof fetch
  assert.deepEqual(await pedir('/estado', {}, semRede), { ok: false, status: 0, erro: SEM_API, confirmar: false, motivo: null })
})

test('frase do lote: diz o que saiu, o que falta e se dá para continuar hoje', () => {
  assert.equal(fraseDoLote({ enviados: 4, falhas: 0, restantes: 0, saldoDoDia: 2 }), '4 e-mails enviados e nenhuma falha nesta execução. O envio terminou.')
  assert.equal(
    fraseDoLote({ enviados: 1, falhas: 1, restantes: 1, saldoDoDia: 3 }),
    '1 e-mail enviado e 1 falha nesta execução. Falta 1 inscrito. Envie o próximo lote para continuar.',
  )
  assert.equal(
    fraseDoLote({ enviados: 30, falhas: 2, restantes: 12, saldoDoDia: 0 }),
    '30 e-mails enviados e 2 falhas nesta execução. Faltam 12 inscritos. O limite de envios de hoje acabou: continue amanhã.',
  )
})

test('frase do lote: envio incerto, lote interrompido, ninguém recebeu e boletim repetido', () => {
  assert.equal(
    fraseDoLote({ enviados: 3, falhas: 0, incertos: 1, restantes: 5, saldoDoDia: 26, interrompido: true, status: 'enviando' }),
    '3 e-mails enviados e nenhuma falha nesta execução. Sem certeza de entrega: 1. Esses não são repetidos sozinhos: confira no provedor. Faltam 5 inscritos. O lote parou antes da hora: o provedor mandou parar ou não respondeu com certeza. Confira o provedor antes de continuar.',
  )
  // Todas as tentativas falharam: não há fila, mas o envio não terminou.
  assert.equal(
    fraseDoLote({ enviados: 0, falhas: 2, incertos: 0, restantes: 0, saldoDoDia: 28, interrompido: false, status: 'enviando' }),
    '0 e-mails enviados e 2 falhas nesta execução. Ninguém recebeu: o envio continua aberto e precisa de conferência.',
  )
  assert.equal(fraseDoLote({ enviados: 2, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 28, interrompido: false, status: 'enviada' }), '2 e-mails enviados e nenhuma falha nesta execução. O envio terminou.')
  assert.match(fraseDoLote({ enviados: 0, falhas: 0, incertos: 0, restantes: 4, saldoDoDia: 30, interrompido: false, repetido: true, status: 'enviando' }), /^Este pedido já tinha criado o boletim, e nada foi enviado de novo\./)
})

test('datas em horário de Brasília, plural e número de páginas', () => {
  assert.equal(quando('2026-12-21T12:00:00.000Z'), '21/12/2026 às 09:00')
  assert.equal(quando('2027-01-01T02:30:00.000Z'), '31/12/2026 às 23:30')
  for (const vazio of [null, undefined, '', 'ontem']) assert.equal(quando(vazio), '')
  assert.deepEqual([plural(0, 'inscrito', 'inscritos'), plural(1, 'inscrito', 'inscritos'), plural(2, 'inscrito', 'inscritos')], ['0 inscritos', '1 inscrito', '2 inscritos'])
  assert.deepEqual([paginas(0, 100), paginas(100, 100), paginas(101, 100), paginas(5, 0)], [1, 1, 2, 5])
})

test('os três painéis ficam sob /admin/, com barra no fim', () => {
  assert.deepEqual(PAINEIS.map((p) => p.href), ['/admin/', '/admin/newsletter/', '/admin/acesso/'])
})

test('edição: a tela diz se o texto tem comentário e separa a prévia aprovada da que ainda espera', () => {
  assert.equal(textoDaEdicao('blocos'), 'Só os blocos de dados')
  // Qualquer outro valor gravado é edição com comentário: a tela não diz por quem.
  for (const outro of ['a', 'b-2', 'toString']) assert.equal(textoDaEdicao(outro), 'Com comentário')
  for (const vazio of [null, undefined, '']) assert.equal(textoDaEdicao(vazio), 'Não registrado')
  assert.equal(situacaoDaEdicao({ status: 'previa', aprovadaEm: null }), 'Em prévia')
  assert.equal(situacaoDaEdicao({ status: 'previa' }), 'Em prévia')
  assert.equal(situacaoDaEdicao({ status: 'previa', aprovadaEm: '2026-12-28T12:00:00.000Z' }), 'Aprovada, à espera do envio')
  assert.equal(situacaoDaEdicao({ status: 'enviada', aprovadaEm: '2026-12-28T12:00:00.000Z' }), 'Enviada')
  assert.equal(situacaoDaEdicao({ status: 'vetada', aprovadaEm: '2026-12-28T12:00:00.000Z' }), 'Vetada')
})
