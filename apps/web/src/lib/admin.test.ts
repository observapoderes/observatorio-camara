import assert from 'node:assert/strict'
import { test } from 'node:test'
import { aprovadaSemSair, chaveGuardadaDoBoletim, conferenciaDaRemessa, fraseDoErro, fraseDoLote, fraseDoTeto, marcaDoBoletim, paginas, PAINEIS, pedir, plural, quando, SEM_API, situacaoDaEdicao, situacaoDoBoletim, soltarChaveDoBoletim, textoDaEdicao } from './admin'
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
    '3 e-mails enviados e nenhuma falha nesta execução. Sem certeza de entrega: 1. Esses não são repetidos sozinhos: confira no provedor. Faltam 5 inscritos. O lote parou antes da hora: o provedor mandou parar, não respondeu com certeza ou recusou três envios seguidos. Confira o provedor antes de continuar.',
  )
  // Todas as tentativas falharam: não há fila, mas o envio não terminou.
  assert.equal(
    fraseDoLote({ enviados: 0, falhas: 2, incertos: 0, restantes: 0, saldoDoDia: 28, interrompido: false, status: 'enviando' }),
    '0 e-mails enviados e 2 falhas nesta execução. Ninguém recebeu: o envio continua aberto e precisa de conferência.',
  )
  assert.equal(fraseDoLote({ enviados: 2, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 28, interrompido: false, status: 'enviada' }), '2 e-mails enviados e nenhuma falha nesta execução. O envio terminou.')
  // Alguém recebeu, mas há entrega sem certeza: o envio não terminou, e outro lote não resolve.
  assert.equal(
    fraseDoLote({ enviados: 2, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 28, interrompido: false, aConferir: 3, status: 'enviando' }),
    '2 e-mails enviados e nenhuma falha nesta execução. O envio continua aberto e precisa de conferência: 3 entregas sem certeza no total. Outro lote não muda isso: confira no provedor e registre o resultado no servidor.',
  )
  assert.match(fraseDoLote({ enviados: 0, falhas: 0, incertos: 1, restantes: 0, saldoDoDia: 29, interrompido: true, aConferir: 1, status: 'enviando' }), /Sem certeza de entrega: 1\..* precisa de conferência: 1 entrega sem certeza no total\./)
  assert.doesNotMatch(fraseDoLote({ enviados: 2, falhas: 0, restantes: 0, saldoDoDia: 28, aConferir: 0, status: 'enviada' }), /conferência/)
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
  // Aprovada e não enviada até a virada do mês: o envio das 14h não a manda mais.
  assert.equal(situacaoDaEdicao({ status: 'previa', aprovadaEm: '2026-12-28T12:00:00.000Z', agendavel: false }), 'Aprovada, mas não saiu')
  assert.equal(situacaoDaEdicao({ status: 'previa', aprovadaEm: '2026-12-28T12:00:00.000Z', agendavel: true }), 'Aprovada, à espera do envio')
  // Em envio sem fila: a edição não fechou, e a situação diz o que conferir. Com fila, segue em envio.
  assert.equal(situacaoDaEdicao({ status: 'enviando', restantes: 0, incertas: 3 }), 'Precisa de conferência: 3 entregas sem certeza')
  assert.equal(situacaoDaEdicao({ status: 'enviando', restantes: 0, incertas: 1 }), 'Precisa de conferência: 1 entrega sem certeza')
  assert.equal(situacaoDaEdicao({ status: 'enviando', restantes: 0, incertas: 0 }), 'Precisa de conferência: ninguém recebeu')
  assert.equal(situacaoDaEdicao({ status: 'enviando', restantes: 2, incertas: 1 }), situacaoDaEdicao({ status: 'enviando' }))
  assert.equal(conferenciaDaRemessa({ status: 'enviando' }), null)
  assert.equal(conferenciaDaRemessa({ status: 'enviada', restantes: 0, incertas: 2 }), null)
  assert.equal(situacaoDoBoletim({ status: 'enviado', restantes: 0, incertas: 0 }), 'Enviado')
  assert.equal(situacaoDoBoletim({ status: 'enviando', restantes: 4, incertas: 1 }), 'Envio em andamento, faltam 4')
  assert.equal(situacaoDoBoletim({ status: 'enviando', restantes: 0, incertas: 2 }), 'Precisa de conferência: 2 entregas sem certeza')
})

test('chave do boletim: a mesma para o mesmo assunto e texto, mesmo depois de recarregar; some quando o pedido termina', () => {
  const dados = new Map<string, string>()
  const guarda = { getItem: (k: string) => dados.get(k) ?? null, setItem: (k: string, v: string) => { dados.set(k, v) }, removeItem: (k: string) => { dados.delete(k) } }
  let n = 0
  const nova = () => `chave-de-teste-${String(++n).padStart(4, '0')}`
  const primeira = chaveGuardadaDoBoletim(guarda, 'Aviso', 'Texto.', nova)
  assert.equal(primeira, 'chave-de-teste-0001')
  // Recarregar a página apaga a memória dela, não a guarda da aba: o mesmo texto volta com a mesma chave.
  assert.equal(chaveGuardadaDoBoletim(guarda, 'Aviso', 'Texto.', nova), primeira)
  assert.equal(chaveGuardadaDoBoletim(guarda, ' Aviso ', 'Texto.\n', nova), primeira, 'espaço nas pontas não faz outro pedido')
  // Outro texto é outro pedido, e o texto não fica guardado.
  assert.equal(chaveGuardadaDoBoletim(guarda, 'Aviso', 'Outro texto.', nova), 'chave-de-teste-0002')
  assert.doesNotMatch([...dados.values()].join(' '), /Aviso|texto/i)
  // Terminado o pedido, a chave sai, e o envio seguinte do mesmo texto é um pedido novo.
  soltarChaveDoBoletim(guarda)
  assert.equal(dados.size, 0)
  assert.equal(chaveGuardadaDoBoletim(guarda, 'Aviso', 'Outro texto.', nova), 'chave-de-teste-0003')
  // Guarda estragada, com chave fora do formato ou que recusa gravar: chave nova, sem erro.
  const onde = [...dados.keys()][0]!
  dados.set(onde, '{não é json')
  assert.equal(chaveGuardadaDoBoletim(guarda, 'Aviso', 'Outro texto.', nova), 'chave-de-teste-0004')
  dados.set(onde, JSON.stringify({ chave: 'curta', marca: marcaDoBoletim('Aviso', 'Outro texto.') }))
  assert.equal(chaveGuardadaDoBoletim(guarda, 'Aviso', 'Outro texto.', nova), 'chave-de-teste-0005')
  const fechada = { getItem: (): string | null => { throw new Error('bloqueada') }, setItem: () => { throw new Error('bloqueada') }, removeItem: () => { throw new Error('bloqueada') } }
  assert.equal(chaveGuardadaDoBoletim(fechada, 'Aviso', 'Texto.', nova), 'chave-de-teste-0006')
  soltarChaveDoBoletim(fechada)
  assert.notEqual(marcaDoBoletim('Aviso', 'Texto.'), marcaDoBoletim('Aviso', 'Texto!'))
  assert.notEqual(marcaDoBoletim('a', 'b\nc'), marcaDoBoletim('a\nb', 'c'))
})

test('teto de pedidos de inscrição: a conta aparece sempre, e o teto atingido vira aviso', () => {
  assert.deepEqual(fraseDoTeto({ pedidosDeInscricao: 12, tetoDeInscricao: 40 }), { atingido: false, texto: 'Pedidos de inscrição nas últimas 24 horas: 12 de 40.' })
  const cheio = fraseDoTeto({ pedidosDeInscricao: 40, tetoDeInscricao: 40 })!
  assert.equal(cheio.atingido, true)
  assert.match(cheio.texto, /^O teto de pedidos de inscrição foi atingido \(40 de 40 nas últimas 24 horas\)\. O formulário responde que é para tentar amanhã/)
  assert.equal(fraseDoTeto({ pedidosDeInscricao: 41, tetoDeInscricao: 40 })!.atingido, true)
  assert.equal(fraseDoTeto({}), null)
})

test('remessa fechada com entrega sem certeza, edição aprovada que não saiu e envio que termina com gente sem receber', () => {
  assert.equal(situacaoDaEdicao({ status: 'enviada', incertas: 2 }), `${situacaoDaEdicao({ status: 'enviada' })}, com 2 entregas sem certeza`)
  assert.equal(situacaoDaEdicao({ status: 'enviada', incertas: 0 }), situacaoDaEdicao({ status: 'enviada' }))
  assert.equal(situacaoDoBoletim({ status: 'enviado', restantes: 0, incertas: 1 }), 'Enviado, com 1 entrega sem certeza')
  assert.equal(aprovadaSemSair({ status: 'previa', aprovadaEm: '2026-12-31T18:30:00.000Z', agendavel: false }), true)
  for (const outra of [{ status: 'previa' as const, aprovadaEm: '2026-12-31T18:30:00.000Z', agendavel: true }, { status: 'previa' as const, aprovadaEm: null, agendavel: false }, { status: 'enviada' as const, aprovadaEm: '2026-12-31T18:30:00.000Z', agendavel: false }, { status: 'previa' as const, aprovadaEm: '2026-12-31T18:30:00.000Z' }]) {
    assert.equal(aprovadaSemSair(outra), false)
  }
  assert.equal(
    fraseDoLote({ enviados: 0, falhas: 1, restantes: 0, saldoDoDia: 29, status: 'enviada', semReceber: 3 }),
    '0 e-mails enviados e 1 falha nesta execução. O envio terminou com 3 inscritos sem receber: as tentativas se esgotaram.',
  )
  assert.equal(fraseDoLote({ enviados: 2, falhas: 0, restantes: 0, saldoDoDia: 28, status: 'enviado', semReceber: 0 }), '2 e-mails enviados e nenhuma falha nesta execução. O envio terminou.')
})
