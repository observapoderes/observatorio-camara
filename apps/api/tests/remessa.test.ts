/** Envio em lote: o que acontece quando o provedor manda parar, recusa tudo ou não responde com certeza. Transporte falso: nenhum teste fala com a rede. */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { abrirNewsletter, instante } from '../src/newsletter/banco'
import type { Email } from '../src/newsletter/email'
import { type Mensagem, PRAZO_MS, type Transporte, transporteDoProvedor } from '../src/newsletter/envio'
import { acertarRemessa, chegaramDepois, comTravaDeEnvio, concluida, enviarLote, inicioDoDia, PAUSA_MS, PRAZO_DO_LOTE_MS, reabrir, resolver, restantes, saldoDoDia, semCerteza, totais, TRAVA_MS } from '../src/newsletter/remessa'

const AGORA = Date.parse('2026-12-07T17:00:00Z')
const DIA = 24 * 3_600_000
const REMESSA = 'edicao:2026-11'
const montar = (token: string): Email => ({ assunto: 'Edição de teste', html: `<p>Para sair: ${token}</p>`, texto: `Para sair: ${token}` })

function cenario(inscritos: number) {
  const db = abrirNewsletter(':memory:')
  const por = db.prepare(`INSERT INTO inscritos (email, status, token, criado_em, confirmado_em) VALUES (?, 'ativo', ?, ?, ?)`)
  for (let i = 1; i <= inscritos; i++) por.run(`pessoa${i}@exemplo.test`, `${i}`.padStart(48, 't'), instante(AGORA - DIA), instante(AGORA - DIA))
  // A edição de que a remessa trata, já em envio: é nela que o fecho e a reabertura ficam gravados.
  db.prepare(`INSERT INTO edicoes (edicao, assunto, html, markdown, status, gerada_em) VALUES ('2026-11', 'Edição de teste', '<p></p>', '', 'enviando', ?)`).run(instante(AGORA - DIA))
  /** Um lote por dia: o saldo do dia anterior já voltou. */
  const lote = (enviar: Transporte, dia: number) => enviarLote({ db, enviar, agora: AGORA + dia * (DIA + 1000), enviosPorDia: 30, pausaMs: 0 }, REMESSA, 'edicao', montar)
  const entregas = () => db.prepare(`SELECT inscrito_id AS id, situacao, tentativas FROM entregas ORDER BY inscrito_id`).all()
  const edicao = () => db.prepare(`SELECT status, enviados, falhas, enviada_em FROM edicoes WHERE edicao = '2026-11'`).get()
  return { db, lote, entregas, edicao }
}
const aceita = (para: string[]): Transporte => async (m) => { para.push(m.para); return { ok: true } }

test('saldo por dia civil de Brasília: o lote do dia seguinte que começa milissegundos mais cedo tem o saldo inteiro', async () => {
  const c = cenario(70)
  const recebidos: string[] = []
  const em = async (agora: number) => (await enviarLote({ db: c.db, enviar: aceita(recebidos), agora, enviosPorDia: 30, pausaMs: 0 }, REMESSA, 'edicao', montar)).enviados
  // AGORA são 14h de Brasília. Cada dia o processo começa um pouco antes da hora do dia anterior.
  assert.equal(await em(AGORA), 30)
  assert.equal(await em(AGORA + 60_000), 0, 'no mesmo dia o saldo acabou')
  assert.equal(saldoDoDia(c.db, 30, AGORA + 10 * 3_600_000 - 1), 0, 'um milissegundo antes da meia-noite de Brasília')
  assert.equal(saldoDoDia(c.db, 30, AGORA + 10 * 3_600_000), 30, 'à meia-noite de Brasília o saldo volta')
  assert.equal(await em(AGORA + DIA - 300), 30)
  assert.equal(await em(AGORA + 2 * DIA - 400), 10)
  assert.equal(recebidos.length, 70)
  assert.equal(new Set(recebidos).size, 70)
  assert.equal(inicioDoDia(AGORA), Date.parse('2026-12-07T03:00:00Z'))
  assert.equal(inicioDoDia(Date.parse('2026-12-08T02:59:59.999Z')), Date.parse('2026-12-07T03:00:00Z'))
})

test('provedor que manda parar: o lote é interrompido sem gastar tentativa nem saldo, e continua quando ele volta', async () => {
  const c = cenario(5)
  const chamadas: string[] = []
  const parar: Transporte = async (m) => { chamadas.push(m.para); return { ok: false, erro: '429: cota do dia', parar: true } }
  for (let dia = 0; dia < 4; dia++) {
    assert.deepEqual(await c.lote(parar, dia), { enviados: 0, falhas: 0, incertos: 0, restantes: 5, saldoDoDia: 30, interrompido: true })
  }
  // Um pedido por lote: o primeiro "pare" encerra o lote, e ninguém perde tentativa.
  assert.deepEqual(chamadas, Array<string>(4).fill('pessoa1@exemplo.test'))
  assert.deepEqual(c.entregas(), [])
  assert.equal(concluida(restantes(c.db, REMESSA), totais(c.db, REMESSA)), false)

  // No meio do lote: quem já recebeu fica registrado, e o resto espera o lote seguinte.
  let n = 0
  const depoisDeDois: Transporte = async () => (++n <= 2 ? { ok: true } : { ok: false, erro: '429: ritmo', parar: true })
  assert.deepEqual(await c.lote(depoisDeDois, 5), { enviados: 2, falhas: 0, incertos: 0, restantes: 3, saldoDoDia: 28, interrompido: true })
  const recebidos: string[] = []
  assert.deepEqual(await c.lote(aceita(recebidos), 6), { enviados: 3, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 27, interrompido: false })
  assert.deepEqual(recebidos, ['pessoa3@exemplo.test', 'pessoa4@exemplo.test', 'pessoa5@exemplo.test'])
  assert.equal(concluida(0, totais(c.db, REMESSA)), true)
})

test('provedor recusando tudo por três lotes: as tentativas acabam, e a remessa não termina sem ninguém ter recebido', async () => {
  const c = cenario(3)
  const recusa: Transporte = async () => ({ ok: false, erro: '422: recusado' })
  // Três recusas seguidas: o lote se dá por interrompido, mesmo com a fila no fim.
  assert.deepEqual(await c.lote(recusa, 0), { enviados: 0, falhas: 3, incertos: 0, restantes: 3, saldoDoDia: 27, interrompido: true })
  assert.deepEqual(await c.lote(recusa, 1), { enviados: 0, falhas: 3, incertos: 0, restantes: 3, saldoDoDia: 27, interrompido: true })
  const ultimo = await c.lote(recusa, 2)
  assert.deepEqual(ultimo, { enviados: 0, falhas: 3, incertos: 0, restantes: 0, saldoDoDia: 27, interrompido: true })
  assert.deepEqual(totais(c.db, REMESSA), { enviados: 0, falhas: 3, incertos: 0 })
  assert.equal(concluida(ultimo.restantes, totais(c.db, REMESSA)), false, 'zero enviados com falhas não é envio concluído')
  // Com alguém tendo recebido, a remessa termina e as falhas ficam contadas; sem ninguém na lista, também termina.
  assert.equal(concluida(0, { enviados: 1, falhas: 2, incertos: 0 }), true)
  assert.equal(concluida(0, { enviados: 0, falhas: 0, incertos: 0 }), true)
  assert.equal(concluida(0, { enviados: 0, falhas: 0, incertos: 1 }), false)
  assert.equal(concluida(1, { enviados: 5, falhas: 0, incertos: 0 }), false)
})

test('três falhas seguidas encerram o lote: recusa geral não gasta a tentativa do resto da fila', async () => {
  const c = cenario(8)
  const chamadas: string[] = []
  const recusa: Transporte = async (m) => { chamadas.push(m.para); return { ok: false, erro: '422: remetente recusado' } }
  assert.deepEqual(await c.lote(recusa, 0), { enviados: 0, falhas: 3, incertos: 0, restantes: 8, saldoDoDia: 27, interrompido: true })
  assert.deepEqual(chamadas, ['pessoa1@exemplo.test', 'pessoa2@exemplo.test', 'pessoa3@exemplo.test'])
  assert.deepEqual(c.entregas(), [1, 2, 3].map((id) => ({ id, situacao: 'falha', tentativas: 1 })))
  // Exceção do transporte conta do mesmo jeito, e o lote seguinte começa por quem ainda não foi tentado.
  const quebra: Transporte = async (m) => { chamadas.push(m.para); throw new Error('remetente sem domínio') }
  assert.deepEqual(await c.lote(quebra, 1), { enviados: 0, falhas: 3, incertos: 0, restantes: 8, saldoDoDia: 27, interrompido: true })
  assert.deepEqual(chamadas.slice(3), ['pessoa4@exemplo.test', 'pessoa5@exemplo.test', 'pessoa6@exemplo.test'])
  // Consertado o envio, todos recebem, e ninguém gastou mais que uma tentativa com a falha geral.
  const recebidos: string[] = []
  assert.deepEqual(await c.lote(aceita(recebidos), 2), { enviados: 8, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 22, interrompido: false })
  assert.equal(Math.max(...(c.entregas() as { tentativas: number }[]).map((e) => e.tentativas)), 2)

  // Recusa do próprio endereço, espalhada pela fila, não para o lote: a contagem volta a zero a cada entrega.
  const d = cenario(8)
  const ruins = new Set([1, 2, 4, 5, 7, 8].map((n) => `pessoa${n}@exemplo.test`))
  const misto: Transporte = async (m) => (ruins.has(m.para) ? { ok: false, erro: '422: endereço recusado' } : { ok: true })
  assert.deepEqual(await d.lote(misto, 0), { enviados: 2, falhas: 6, incertos: 0, restantes: 6, saldoDoDia: 22, interrompido: false })
})

test('dois lotes da mesma remessa ao mesmo tempo: a entrega aberta por um não é repetida pelo outro, e resposta atrasada não rebaixa a feita', async () => {
  const c = cenario(3)
  const recebidos: string[] = []
  const emCurso = new Set<string>()
  let conflitos = 0
  const pausa = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
  // O provedor aceita o primeiro pedido de cada chave e responderia conflito ao segundo.
  const provedor: Transporte = async (m) => {
    if (emCurso.has(m.idempotencia!)) { conflitos++; await pausa(30); return { ok: false, erro: '409: chave em uso', incerto: true } }
    emCurso.add(m.idempotencia!)
    await pausa(5)
    recebidos.push(m.para)
    return { ok: true }
  }
  const [a, b] = await Promise.all([c.lote(provedor, 0), c.lote(provedor, 0)])
  assert.equal(conflitos, 0, 'nenhum pedido saiu duas vezes para a mesma pessoa')
  assert.equal(a.enviados + b.enviados, 3)
  assert.deepEqual([a.incertos, b.incertos, a.falhas, b.falhas, a.interrompido, b.interrompido], [0, 0, 0, 0, false, false])
  assert.deepEqual(c.entregas(), [1, 2, 3].map((id) => ({ id, situacao: 'enviado', tentativas: 1 })))
  assert.deepEqual(totais(c.db, REMESSA), { enviados: 3, falhas: 0, incertos: 0 })
  assert.deepEqual([...recebidos].sort(), ['pessoa1@exemplo.test', 'pessoa2@exemplo.test', 'pessoa3@exemplo.test'])
  assert.deepEqual(reabrir(c.db, REMESSA, { agora: AGORA }), { tipo: 'nada' }, 'não sobra entrega que um reabrir mandaria de novo')

  // A entrega que outra mão registrou como feita enquanto o pedido estava no ar não é rebaixada pela resposta que chega depois.
  for (const resposta of [{ ok: false as const, erro: '422: recusado' }, { ok: false as const, erro: '500: erro do servidor', incerto: true }]) {
    const d = cenario(1)
    const atrasada: Transporte = async () => { d.db.prepare(`UPDATE entregas SET situacao = 'enviado'`).run(); return resposta }
    const r = await d.lote(atrasada, 0)
    assert.equal(r.falhas, 0)
    assert.deepEqual(d.entregas(), [{ id: 1, situacao: 'enviado', tentativas: 1 }])
  }
})

test('queda do processo entre o aceite do provedor e a gravação: a linha aberta antes do pedido segura a remessa, e ninguém recebe de novo', async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), 'remessa-queda-'))
  const arquivo = join(pasta, 'newsletter.db')
  const morto = abrirNewsletter(arquivo)
  const vivo = abrirNewsletter(arquivo)
  t.after(() => { morto.close(); vivo.close(); rmSync(pasta, { recursive: true, force: true }) })
  const por = morto.prepare(`INSERT INTO inscritos (email, status, token, criado_em, confirmado_em) VALUES (?, 'ativo', ?, ?, ?)`)
  for (let i = 1; i <= 4; i++) por.run(`pessoa${i}@exemplo.test`, `${i}`.padStart(48, 't'), instante(AGORA - DIA), instante(AGORA - DIA))
  morto.prepare(`INSERT INTO edicoes (edicao, assunto, html, markdown, status, gerada_em) VALUES ('2026-11', 'Edição de teste', '<p></p>', '', 'enviando', ?)`).run(instante(AGORA - DIA))
  // O provedor aceita a pessoa 2 e o processo morre antes de gravar a resposta: neste processo, o pedido nunca volta.
  const aceitos: string[] = []
  const caiNaSegunda: Transporte = (m) => { aceitos.push(m.para); return m.para === 'pessoa2@exemplo.test' ? new Promise<never>(() => {}) : Promise.resolve({ ok: true }) }
  void enviarLote({ db: morto, enviar: caiNaSegunda, agora: AGORA, enviosPorDia: 30, pausaMs: 0 }, REMESSA, 'edicao', montar)
  await new Promise((ok) => setTimeout(ok, 50))
  assert.deepEqual(aceitos, ['pessoa1@exemplo.test', 'pessoa2@exemplo.test'])
  // O que ficou no arquivo é o que o processo seguinte encontra: a entrega da pessoa 2 está aberta, sem certeza.
  const entregas = () => vivo.prepare(`SELECT inscrito_id AS id, situacao, tentativas FROM entregas ORDER BY inscrito_id`).all()
  assert.deepEqual(entregas(), [{ id: 1, situacao: 'enviado', tentativas: 1 }, { id: 2, situacao: 'incerta', tentativas: 1 }])
  // Vinte e quatro horas e três segundos depois, com a chave de idempotência vencida, o lote não manda de novo à pessoa 2.
  const depois = AGORA + DIA + 3_000
  const naVolta: string[] = []
  assert.deepEqual(await enviarLote({ db: vivo, enviar: aceita(naVolta), agora: depois, enviosPorDia: 30, pausaMs: 0 }, REMESSA, 'edicao', montar),
    { enviados: 2, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 28, interrompido: false })
  assert.deepEqual(naVolta, ['pessoa3@exemplo.test', 'pessoa4@exemplo.test'])
  // A linha que sobrou da queda segura a remessa e aparece para conferência; registrada, a remessa fecha.
  assert.deepEqual(acertarRemessa(vivo, REMESSA, depois), { status: 'enviando', enviados: 3, falhas: 0, incertos: 1, restantes: 0 })
  assert.deepEqual(semCerteza(vivo, REMESSA), [{ inscrito: 2, email: 'pessoa2@exemplo.test' }])
  assert.deepEqual(resolver(vivo, REMESSA, 2, 'enviado', depois), { tipo: 'resolvida', estado: { status: 'enviada', enviados: 4, falhas: 0, incertos: 0, restantes: 0 } })

  // O provedor mandando parar numa nova tentativa devolve a linha ao que era: a tentativa não conta.
  const c = cenario(1)
  await c.lote(async () => ({ ok: false, erro: '422: recusado' }), 0)
  assert.deepEqual(c.entregas(), [{ id: 1, situacao: 'falha', tentativas: 1 }])
  const parou = await c.lote(async () => ({ ok: false, erro: '429: cota do dia', parar: true }), 1)
  assert.deepEqual([parou.interrompido, parou.restantes, parou.saldoDoDia], [true, 1, 30])
  assert.deepEqual(c.entregas(), [{ id: 1, situacao: 'falha', tentativas: 1 }])
})

test('prazos: o lote mais longo termina antes de a trava vencer, e o ritmo fica abaixo do limite do provedor', () => {
  // O lote não começa envio depois do prazo dele, e o último envio tem o prazo de um pedido: a soma tem de caber, com folga, na validade da trava.
  assert.ok(PRAZO_DO_LOTE_MS + PRAZO_MS + PAUSA_MS < TRAVA_MS / 2, `lote ${PRAZO_DO_LOTE_MS} + envio ${PRAZO_MS} contra trava ${TRAVA_MS}`)
  // Dez pedidos por segundo por conta, dividida com outro projeto: daqui saem no máximo quatro.
  assert.ok(1000 / PAUSA_MS <= 4)
})

test('trava do envio no banco: um lote por vez entre duas conexões, e a trava de quem morreu vence sozinha', async (t) => {
  const pasta = mkdtempSync(join(tmpdir(), 'remessa-'))
  const painel = abrirNewsletter(join(pasta, 'newsletter.db'))
  const agendado = abrirNewsletter(join(pasta, 'newsletter.db'))
  t.after(() => { painel.close(); agendado.close(); rmSync(pasta, { recursive: true, force: true }) })
  let soltar!: () => void
  const emCurso = comTravaDeEnvio(painel, () => new Promise<string>((ok) => { soltar = () => ok('painel') }))
  assert.equal(await comTravaDeEnvio(agendado, async () => 'agendado'), null, 'com o lote do painel em curso, o do comando agendado não começa')
  assert.equal(await comTravaDeEnvio(painel, async () => 'outro clique'), null)
  soltar()
  assert.equal(await emCurso, 'painel')
  assert.equal(await comTravaDeEnvio(agendado, async () => 'agendado'), 'agendado')
  // Erro no meio do lote solta a trava.
  await assert.rejects(comTravaDeEnvio(painel, async () => { throw new Error('quebrou') }), /quebrou/)
  assert.equal(await comTravaDeEnvio(agendado, async () => 'depois do erro'), 'depois do erro')
  // Processo que morreu com a trava na mão: ela vale até vencer, e nem um milissegundo a mais.
  const morreu = 1_000_000
  void comTravaDeEnvio(painel, () => new Promise<never>(() => {}), { relogio: () => morreu })
  assert.equal(await comTravaDeEnvio(agendado, async () => 'cedo', { relogio: () => morreu + TRAVA_MS - 1 }), null)
  assert.equal(await comTravaDeEnvio(agendado, async () => 'vencida', { relogio: () => morreu + TRAVA_MS }), 'vencida')
  assert.equal((agendado.prepare(`SELECT count(*) AS n FROM travas`).get() as { n: number }).n, 0)
})

test('resposta sem certeza de entrega: fica marcada, o lote para, e ela não é tentada de novo', async () => {
  const c = cenario(4)
  const incerto: Transporte = async () => ({ ok: false, erro: '500: erro do servidor', incerto: true })
  assert.deepEqual(await c.lote(incerto, 0), { enviados: 0, falhas: 0, incertos: 1, restantes: 3, saldoDoDia: 29, interrompido: true })
  const recebidos: string[] = []
  assert.deepEqual(await c.lote(aceita(recebidos), 1), { enviados: 3, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 27, interrompido: false })
  assert.deepEqual(recebidos, ['pessoa2@exemplo.test', 'pessoa3@exemplo.test', 'pessoa4@exemplo.test'])
  assert.deepEqual(c.entregas(), [
    { id: 1, situacao: 'incerta', tentativas: 1 }, { id: 2, situacao: 'enviado', tentativas: 1 }, { id: 3, situacao: 'enviado', tentativas: 1 }, { id: 4, situacao: 'enviado', tentativas: 1 },
  ])
  assert.deepEqual(totais(c.db, REMESSA), { enviados: 3, falhas: 0, incertos: 1 })
  // Dias depois, com a chave de idempotência já vencida no provedor, a incerta continua fora da fila: não sai segundo e-mail.
  assert.deepEqual(await c.lote(aceita(recebidos), 9), { enviados: 0, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 30, interrompido: false })
  assert.equal(recebidos.length, 3)
})

test('reabrir: falhas esgotadas e envio sem certeza voltam à fila; quem recebeu e as outras remessas ficam como estão', async () => {
  const c = cenario(3)
  const recebidos: string[] = []
  const soAPrimeira: Transporte = async (m) => (m.para === 'pessoa1@exemplo.test' ? aceita(recebidos)(m) : { ok: false, erro: '422: recusado' })
  for (const dia of [0, 1, 2]) await c.lote(soAPrimeira, dia)
  c.db.prepare(`UPDATE entregas SET situacao = 'incerta' WHERE inscrito_id = 3`).run()
  c.db.prepare(`INSERT INTO entregas (remessa, inscrito_id, situacao, tentativas, em) VALUES ('boletim:1', 2, 'falha', 3, ?)`).run(instante(AGORA))
  assert.equal(restantes(c.db, REMESSA), 0)
  assert.deepEqual(reabrir(c.db, REMESSA, { agora: AGORA }), { tipo: 'reaberta', entregas: 2, status: 'enviando', estavaFechada: false, restantes: 2, deFora: 0 })
  assert.equal(restantes(c.db, REMESSA), 2)
  assert.deepEqual(c.entregas(), [{ id: 1, situacao: 'enviado', tentativas: 1 }, { id: 2, situacao: 'falha', tentativas: 3 }], 'sobram a entrega feita e a falha da outra remessa')
  assert.deepEqual(await c.lote(aceita(recebidos), 3), { enviados: 2, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 28, interrompido: false })
  assert.deepEqual(recebidos, ['pessoa1@exemplo.test', 'pessoa2@exemplo.test', 'pessoa3@exemplo.test'])
  assert.deepEqual(reabrir(c.db, REMESSA, { agora: AGORA }), { tipo: 'nada' })
})

test('reabrir remessa já enviada devolve a edição a envio na mesma transação; a que não começou ou não existe é recusada', async () => {
  const c = cenario(3)
  const recebidos: string[] = []
  const soAPrimeira: Transporte = async (m) => (m.para === 'pessoa1@exemplo.test' ? aceita(recebidos)(m) : { ok: false, erro: '422: recusado' })
  for (const dia of [0, 1, 2]) await c.lote(soAPrimeira, dia)
  // Uma pessoa recebeu e duas esgotaram as tentativas: a remessa fecha, com as falhas contadas.
  assert.deepEqual(acertarRemessa(c.db, REMESSA, AGORA + 3 * DIA), { status: 'enviada', enviados: 1, falhas: 2, incertos: 0, restantes: 0 })
  assert.deepEqual(c.edicao(), { status: 'enviada', enviados: 1, falhas: 2, enviada_em: instante(AGORA + 3 * DIA) })
  // Conferir de novo não muda a data do fecho.
  acertarRemessa(c.db, REMESSA, AGORA + 4 * DIA)
  assert.deepEqual(c.edicao(), { status: 'enviada', enviados: 1, falhas: 2, enviada_em: instante(AGORA + 3 * DIA) })

  assert.deepEqual(reabrir(c.db, REMESSA, { agora: AGORA + 4 * DIA }), { tipo: 'reaberta', entregas: 2, status: 'enviando', estavaFechada: true, restantes: 2, deFora: 0 })
  assert.deepEqual(c.edicao(), { status: 'enviando', enviados: 1, falhas: 0, enviada_em: null }, 'a edição reaberta volta a envio e perde a data de envio')
  assert.deepEqual(await c.lote(aceita(recebidos), 5), { enviados: 2, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 28, interrompido: false })
  assert.deepEqual(acertarRemessa(c.db, REMESSA, AGORA + 5 * DIA), { status: 'enviada', enviados: 3, falhas: 0, incertos: 0, restantes: 0 })
  assert.equal(new Set(recebidos).size, 3)

  // Sem falha nem envio sem certeza, não há o que reabrir, e a edição segue enviada.
  assert.deepEqual(reabrir(c.db, REMESSA, { agora: AGORA + 6 * DIA }), { tipo: 'nada' })
  assert.deepEqual(c.edicao(), { status: 'enviada', enviados: 3, falhas: 0, enviada_em: instante(AGORA + 5 * DIA) })
  // Inscrito que chega depois do envio não reabre a edição sozinho.
  c.db.prepare(`INSERT INTO inscritos (email, status, token, criado_em, confirmado_em) VALUES ('depois@exemplo.test', 'ativo', ?, ?, ?)`).run('d'.repeat(48), instante(AGORA + 6 * DIA), instante(AGORA + 6 * DIA))
  assert.equal(acertarRemessa(c.db, REMESSA, AGORA + 6 * DIA)?.status, 'enviada')

  // Edição que não começou a sair, edição que não existe e boletim que não existe: recusa, sem tocar em entrega nenhuma.
  c.db.prepare(`INSERT INTO entregas (remessa, inscrito_id, situacao, tentativas, em) VALUES ('edicao:2026-10', 1, 'falha', 3, ?)`).run(instante(AGORA))
  c.db.prepare(`INSERT INTO edicoes (edicao, assunto, html, markdown, gerada_em) VALUES ('2026-10', 'Em prévia', '<p></p>', '', ?)`).run(instante(AGORA))
  const recusada = reabrir(c.db, 'edicao:2026-10', { agora: AGORA })
  assert.equal(recusada.tipo, 'recusada')
  assert.match(recusada.tipo === 'recusada' ? recusada.motivo : '', /está como "previa"/)
  assert.deepEqual(reabrir(c.db, 'edicao:2026-09', { agora: AGORA }), { tipo: 'recusada', motivo: 'não existe' })
  assert.deepEqual(reabrir(c.db, 'boletim:7', { agora: AGORA }), { tipo: 'recusada', motivo: 'não existe' })
  assert.equal(acertarRemessa(c.db, 'edicao:2026-10', AGORA), null)
  assert.equal((c.db.prepare(`SELECT count(*) AS n FROM entregas WHERE remessa = 'edicao:2026-10'`).get() as { n: number }).n, 1)
})

test('reabrir remessa já fechada não alcança quem confirmou a inscrição depois do primeiro fecho', async () => {
  const c = cenario(3)
  const recebidos: string[] = []
  const menosATerceira: Transporte = async (m) => (m.para === 'pessoa3@exemplo.test' ? { ok: false, erro: '422: recusado' } : aceita(recebidos)(m))
  for (const dia of [0, 1, 2]) await c.lote(menosATerceira, dia)
  const fecho = AGORA + 3 * DIA
  assert.deepEqual(acertarRemessa(c.db, REMESSA, fecho), { status: 'enviada', enviados: 2, falhas: 1, incertos: 0, restantes: 0 })
  // Vinte dias depois há quatro inscritos novos, e o operador dá nova chance a quem falhou.
  const depois = fecho + 20 * DIA
  const por = c.db.prepare(`INSERT INTO inscritos (email, status, token, criado_em, confirmado_em) VALUES (?, 'ativo', ?, ?, ?)`)
  for (let i = 4; i <= 7; i++) por.run(`pessoa${i}@exemplo.test`, `${i}`.padStart(48, 'n'), instante(fecho - DIA), instante(depois - DIA))
  assert.deepEqual(reabrir(c.db, REMESSA, { agora: depois, soFalhas: true }), { tipo: 'reaberta', entregas: 1, status: 'enviando', estavaFechada: true, restantes: 1, deFora: 4 })
  assert.equal(restantes(c.db, REMESSA), 1)
  assert.equal(chegaramDepois(c.db, REMESSA), 4)
  const naVolta: string[] = []
  assert.deepEqual(await c.lote(aceita(naVolta), 25), { enviados: 1, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 29, interrompido: false })
  assert.deepEqual(naVolta, ['pessoa3@exemplo.test'], 'a edição antiga só vai a quem já estava na lista')
  assert.deepEqual(acertarRemessa(c.db, REMESSA, depois + 5 * DIA), { status: 'enviada', enviados: 3, falhas: 0, incertos: 0, restantes: 0 })
  // O primeiro fecho é o que vale, mesmo depois de reabrir e fechar de novo.
  assert.equal((c.db.prepare(`SELECT primeiro_fecho_em AS em FROM edicoes WHERE edicao = '2026-11'`).get() as { em: string }).em, instante(fecho))
  assert.deepEqual(reabrir(c.db, REMESSA, { agora: depois + 6 * DIA }), { tipo: 'nada' })

  // Quem confirma com a remessa ainda no primeiro envio recebe: o corte só existe depois do fecho.
  const d = cenario(2)
  let n = 0
  const paraNaSegunda: Transporte = async () => (++n === 1 ? { ok: true } : { ok: false, erro: '429: cota do dia', parar: true })
  await d.lote(paraNaSegunda, 0)
  d.db.prepare(`INSERT INTO inscritos (email, status, token, criado_em, confirmado_em) VALUES ('nova@exemplo.test', 'ativo', ?, ?, ?)`).run('n'.repeat(48), instante(AGORA + 3_600_000), instante(AGORA + 3_600_000))
  assert.equal(chegaramDepois(d.db, REMESSA), 0)
  const noDiaSeguinte: string[] = []
  await d.lote(aceita(noDiaSeguinte), 1)
  assert.deepEqual(noDiaSeguinte, ['pessoa2@exemplo.test', 'nova@exemplo.test'])
})

test('reabrir e resolver esperam o lote em curso: com a trava de envio tomada os dois recusam e nada muda', async () => {
  const c = cenario(2)
  const soAPrimeira: Transporte = async (m) => (m.para === 'pessoa1@exemplo.test' ? { ok: true } : { ok: false, erro: '422: recusado' })
  await c.lote(soAPrimeira, 0)
  c.db.prepare(`UPDATE entregas SET situacao = 'incerta' WHERE inscrito_id = 2`).run()
  const antes = c.entregas()
  const relogio = () => 1_000_000
  // Com um lote no ar, a linha do pedido em curso não pode ser apagada nem virar falha: a pessoa receberia de novo.
  const dentro = await comTravaDeEnvio(c.db, async () => ({
    reaberta: reabrir(c.db, REMESSA, { agora: AGORA, relogio }),
    resolvida: resolver(c.db, REMESSA, 2, 'falha', AGORA, relogio),
  }), { relogio })
  assert.equal(dentro?.reaberta.tipo, 'recusada')
  assert.match(dentro?.reaberta.tipo === 'recusada' ? dentro.reaberta.motivo : '', /há um envio em andamento/)
  assert.equal(dentro?.resolvida.tipo, 'recusada')
  assert.deepEqual(c.entregas(), antes, 'nada mudou enquanto a trava valia')
  // A trava de quem morreu vale até vencer; depois disso os dois voltam a agir.
  c.db.prepare(`INSERT INTO travas (nome, dono, vence_em) VALUES ('envio', 'morto', ?)`).run(1_000_000 + TRAVA_MS)
  assert.equal(resolver(c.db, REMESSA, 2, 'falha', AGORA, () => 1_000_000 + TRAVA_MS - 1).tipo, 'recusada')
  assert.equal(resolver(c.db, REMESSA, 2, 'falha', AGORA, () => 1_000_000 + TRAVA_MS).tipo, 'resolvida')
  assert.equal(reabrir(c.db, REMESSA, { agora: AGORA, soFalhas: true, relogio: () => 1_000_000 + TRAVA_MS }).tipo, 'reaberta')
})

test('envio sem certeza segura a remessa aberta: com a chave já vencida, só sai de novo se o operador reabrir ou registrar a falha', async () => {
  const incertoNaSegunda = (recebidos: string[]): Transporte => async (m) => (m.para === 'pessoa2@exemplo.test' ? { ok: false, erro: '500: erro do servidor', incerto: true } : aceita(recebidos)(m))
  const depois = AGORA + 9 * DIA

  // O operador conferiu no provedor que chegou: registra, e a remessa fecha sem segundo e-mail.
  const a = cenario(2)
  const emA: string[] = []
  await a.lote(incertoNaSegunda(emA), 0)
  assert.deepEqual(acertarRemessa(a.db, REMESSA, AGORA), { status: 'enviando', enviados: 1, falhas: 0, incertos: 1, restantes: 0 })
  assert.deepEqual(a.edicao(), { status: 'enviando', enviados: 1, falhas: 1, enviada_em: null }, 'um recebeu, mas a remessa não fecha com entrega sem certeza')
  assert.deepEqual(semCerteza(a.db, REMESSA), [{ inscrito: 2, email: 'pessoa2@exemplo.test' }])
  // Nove dias depois, com a chave de idempotência vencida no provedor: o lote não manda nada, e --so-falhas não toca na incerta.
  assert.deepEqual(await a.lote(aceita(emA), 9), { enviados: 0, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 30, interrompido: false })
  assert.deepEqual(reabrir(a.db, REMESSA, { agora: depois, soFalhas: true }), { tipo: 'nada' })
  assert.deepEqual(a.entregas(), [{ id: 1, situacao: 'enviado', tentativas: 1 }, { id: 2, situacao: 'incerta', tentativas: 1 }])
  assert.deepEqual(resolver(a.db, REMESSA, 2, 'enviado', depois), { tipo: 'resolvida', estado: { status: 'enviada', enviados: 2, falhas: 0, incertos: 0, restantes: 0 } })
  assert.deepEqual(a.edicao(), { status: 'enviada', enviados: 2, falhas: 0, enviada_em: instante(depois) })
  assert.deepEqual(emA, ['pessoa1@exemplo.test'])
  // Só entrega sem certeza se resolve: a já registrada e a que não existe são recusadas.
  for (const inscrito of [2, 1, 99]) assert.equal(resolver(a.db, REMESSA, inscrito, 'falha', depois).tipo, 'recusada')
  assert.deepEqual(a.entregas(), [{ id: 1, situacao: 'enviado', tentativas: 1 }, { id: 2, situacao: 'enviado', tentativas: 1 }])

  // O operador conferiu que não chegou: registra a falha, a pessoa volta à fila, e o lote seguinte entrega.
  const b = cenario(2)
  const emB: string[] = []
  await b.lote(incertoNaSegunda(emB), 0)
  acertarRemessa(b.db, REMESSA, AGORA)
  assert.deepEqual(resolver(b.db, REMESSA, 2, 'falha', depois), { tipo: 'resolvida', estado: { status: 'enviando', enviados: 1, falhas: 1, incertos: 0, restantes: 1 } })
  assert.deepEqual(await b.lote(aceita(emB), 9), { enviados: 1, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 29, interrompido: false })
  assert.deepEqual(acertarRemessa(b.db, REMESSA, depois), { status: 'enviada', enviados: 2, falhas: 0, incertos: 0, restantes: 0 })
  assert.deepEqual(emB, ['pessoa1@exemplo.test', 'pessoa2@exemplo.test'])

  // Reabrir sem --so-falhas devolve a incerta à fila: é a escolha de quem aceita o risco do segundo e-mail.
  const d = cenario(2)
  const emD: string[] = []
  await d.lote(incertoNaSegunda(emD), 0)
  acertarRemessa(d.db, REMESSA, AGORA)
  assert.deepEqual(reabrir(d.db, REMESSA, { agora: depois }), { tipo: 'reaberta', entregas: 1, status: 'enviando', estavaFechada: false, restantes: 1, deFora: 0 })
  assert.deepEqual(d.edicao(), { status: 'enviando', enviados: 1, falhas: 0, enviada_em: null })
})

test('o transporte repassa o que o provedor disse: cota e chave recusada mandam parar, erro do servidor é incerto, recusa do endereço é só dele', async (t) => {
  let status = 200
  const servidor = createServer((req, res) => {
    req.resume()
    req.on('end', () => {
      res.writeHead(status, { 'content-type': 'application/json' })
      res.end(JSON.stringify(status === 200 ? { id: 'mensagem-de-teste-1' } : { message: 'recusado' }))
    })
  })
  await new Promise<void>((ok) => servidor.listen(0, '127.0.0.1', ok))
  t.after(() => servidor.close())
  const enviar = transporteDoProvedor({ url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`, chave: `re_teste_${'a'.repeat(24)}`, prazoMs: 5_000 })
  const mensagem: Mensagem = {
    de: 'Observatório da Câmara <newsletter@exemplo.test>', para: 'pessoa@exemplo.test', resposta: 'contato@exemplo.test',
    assunto: 'Edição de teste', html: '<p>Texto.</p>', texto: 'Texto.', tipo: 'edicao', idempotencia: 'newsletter-teste-1',
  }
  const com = (s: number) => { status = s; return enviar(mensagem) }
  assert.deepEqual(await com(200), { ok: true })
  for (const s of [429, 401, 403]) {
    const r = await com(s)
    assert.ok(!r.ok && r.parar === true && !r.incerto, `HTTP ${s} manda parar`)
  }
  for (const s of [500, 503]) {
    const r = await com(s)
    assert.ok(!r.ok && r.incerto === true && !r.parar, `HTTP ${s} é incerto`)
  }
  const recusado = await com(422)
  assert.ok(!recusado.ok && !recusado.parar && !recusado.incerto, 'HTTP 422 é falha só desta mensagem')
})
