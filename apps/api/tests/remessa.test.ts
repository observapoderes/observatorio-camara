/** Envio em lote: o que acontece quando o provedor manda parar, recusa tudo ou não responde com certeza. Transporte falso: nenhum teste fala com a rede. */
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { test } from 'node:test'
import { abrirNewsletter, instante } from '../src/newsletter/banco'
import type { Email } from '../src/newsletter/email'
import { transporteDoProvedor, type Mensagem, type Transporte } from '../src/newsletter/envio'
import { concluida, enviarLote, reabrir, restantes, totais } from '../src/newsletter/remessa'

const AGORA = Date.parse('2026-12-07T17:00:00Z')
const DIA = 24 * 3_600_000
const REMESSA = 'edicao:2026-11'
const montar = (token: string): Email => ({ assunto: 'Edição de teste', html: `<p>Para sair: ${token}</p>`, texto: `Para sair: ${token}` })

function cenario(inscritos: number) {
  const db = abrirNewsletter(':memory:')
  const por = db.prepare(`INSERT INTO inscritos (email, status, token, criado_em, confirmado_em) VALUES (?, 'ativo', ?, ?, ?)`)
  for (let i = 1; i <= inscritos; i++) por.run(`pessoa${i}@exemplo.test`, `${i}`.padStart(48, 't'), instante(AGORA - DIA), instante(AGORA - DIA))
  /** Um lote por dia: o saldo do dia anterior já voltou. */
  const lote = (enviar: Transporte, dia: number) => enviarLote({ db, enviar, agora: AGORA + dia * (DIA + 1000), enviosPorDia: 30, pausaMs: 0 }, REMESSA, 'edicao', montar)
  const entregas = () => db.prepare(`SELECT inscrito_id AS id, situacao, tentativas FROM entregas ORDER BY inscrito_id`).all()
  return { db, lote, entregas }
}
const aceita = (para: string[]): Transporte => async (m) => { para.push(m.para); return { ok: true } }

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
  assert.deepEqual(await c.lote(recusa, 0), { enviados: 0, falhas: 3, incertos: 0, restantes: 3, saldoDoDia: 27, interrompido: false })
  assert.deepEqual(await c.lote(recusa, 1), { enviados: 0, falhas: 3, incertos: 0, restantes: 3, saldoDoDia: 27, interrompido: false })
  const ultimo = await c.lote(recusa, 2)
  assert.deepEqual(ultimo, { enviados: 0, falhas: 3, incertos: 0, restantes: 0, saldoDoDia: 27, interrompido: false })
  assert.deepEqual(totais(c.db, REMESSA), { enviados: 0, falhas: 3, incertos: 0 })
  assert.equal(concluida(ultimo.restantes, totais(c.db, REMESSA)), false, 'zero enviados com falhas não é envio concluído')
  // Com alguém tendo recebido, a remessa termina e as falhas ficam contadas; sem ninguém na lista, também termina.
  assert.equal(concluida(0, { enviados: 1, falhas: 2, incertos: 0 }), true)
  assert.equal(concluida(0, { enviados: 0, falhas: 0, incertos: 0 }), true)
  assert.equal(concluida(0, { enviados: 0, falhas: 0, incertos: 1 }), false)
  assert.equal(concluida(1, { enviados: 5, falhas: 0, incertos: 0 }), false)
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
  assert.equal(reabrir(c.db, REMESSA), 2)
  assert.equal(restantes(c.db, REMESSA), 2)
  assert.deepEqual(c.entregas(), [{ id: 1, situacao: 'enviado', tentativas: 1 }, { id: 2, situacao: 'falha', tentativas: 3 }], 'sobram a entrega feita e a falha da outra remessa')
  assert.deepEqual(await c.lote(aceita(recebidos), 3), { enviados: 2, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 28, interrompido: false })
  assert.deepEqual(recebidos, ['pessoa1@exemplo.test', 'pessoa2@exemplo.test', 'pessoa3@exemplo.test'])
  assert.equal(reabrir(c.db, REMESSA), 0)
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
