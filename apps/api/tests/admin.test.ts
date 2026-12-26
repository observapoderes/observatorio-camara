/**
 * Painel de administração: senha, bloqueio, sessão, passkey e as ações da newsletter.
 * Sem rede: banco em memória, envio falso e um aparelho simulado que assina de verdade (P-256). Endereços fictícios.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto'
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isoCBOR } from '@simplewebauthn/server/helpers'
import { apelidoPadrao, configPasskey, NOME_CONTA, RECENTE_MS, SESSAO_MS } from '../src/admin/acesso'
import { redeDoIp } from '../src/api/limite'
import { pseudonimo } from '../src/newsletter/assinatura'
import { criarApp } from '../src/api/app'
import { abrirNewsletter, instante, type BancoNewsletter } from '../src/newsletter/banco'
import { MARCA_CANCELAR, urlCancelamento } from '../src/newsletter/email'
import type { Mensagem, Transporte } from '../src/newsletter/envio'
import { BALDE_CONFIRMACAO_FALHOU } from '../src/newsletter/inscricao'
import { comTravaDeEnvio, edicaoDaVez, reabrir, resolver } from '../src/newsletter/remessa'
import { abrirRankings } from '../src/rankings/banco'
import { lerSegredo, newsletterDoAmbiente, painelDoAmbiente } from '../src/runtime/node/newsletter'

const SENHA = 'senha-ficticia-de-teste-'.padEnd(40, 'x')
const SITE = 'https://observacamara.org'
const RP = 'observacamara.org'
const MIN = 60_000
const DIA = 24 * 60 * MIN
const INICIO = Date.parse('2026-12-21T12:00:00Z')
const relogio = { ENVIRONMENT: 'development', RELOGIO_SIMULADO: '2026-12-21T09:00:00-03:00' }
const COOKIE = '__Host-painel'

type App = ReturnType<typeof criarApp>
const SEGREDO = 'segredo-de-teste-'.padEnd(40, 'x')
const CHAVE_DO_BOLETIM = 'pedido-de-teste-0001'

function cenario(o: { senha?: string | null; semBanco?: boolean; semEnvio?: boolean; semPainel?: boolean; enviosPorDia?: number; envio?: 'manual' | 'automatico'; adminEmail?: string; tetoDiario?: number } = {}) {
  const db = abrirNewsletter(':memory:')
  const enviados: Mensagem[] = []
  const estado = { agora: INICIO, recusar: new Set<string>(), incertos: new Set<string>() }
  const enviar: Transporte = async (m) => {
    // O erro repete o destinatário, como um provedor pode fazer.
    if (estado.recusar.has(m.para)) return { ok: false, erro: `422: endereço recusado ${m.para}` }
    // Erro do servidor: não dá para saber se o e-mail saiu.
    if (estado.incertos.has(m.para)) return { ok: false, erro: '500: erro do servidor', incerto: true }
    enviados.push(m)
    return { ok: true }
  }
  const app = criarApp({
    rankings: abrirRankings(':memory:'), fontes: () => null, relogio, limitePorMinuto: 10_000,
    admin: o.semPainel ? undefined : {
      db: o.semBanco ? null : db, senha: o.senha === undefined ? SENHA : o.senha, segredo: SEGREDO, rpID: RP, origens: [SITE],
      enviar: o.semEnvio ? null : enviar, inscricaoLigada: true, enviosPorDia: o.enviosPorDia ?? 30, pausaMs: 0, agora: () => estado.agora, envio: o.envio, adminEmail: o.adminEmail, tetoDiario: o.tetoDiario,
    },
  })
  const por = (email: string, status = 'ativo') => Number(db.prepare(
    `INSERT INTO inscritos (email, status, token, criado_em, confirmado_em) VALUES (?, ?, ?, ?, ?)`,
  ).run(email, status, randomBytes(24).toString('hex'), instante(INICIO), status === 'ativo' ? instante(INICIO) : null).lastInsertRowid)
  const total = (tabela: string) => (db.prepare(`SELECT count(*) AS n FROM ${tabela}`).get() as { n: number }).n
  const tokenDe = (email: string) => (db.prepare(`SELECT token FROM inscritos WHERE email = ?`).get(email) as { token: string }).token
  return { app, db, enviados, estado, por, total, tokenDe }
}

// Navegador e aparelho simulados

let proximaRede = 1
class Navegador {
  cookies = new Map<string, string>()
  ultimos: string[] = []
  /** Cada navegador numa rede própria, de faixa reservada para documentação. */
  ip = `2001:db8:${(proximaRede++).toString(16)}::7`
  constructor(private app: App, public origem: string | null = SITE) {}
  async pedir(metodo: string, caminho: string, corpo?: unknown): Promise<Response> {
    const h: Record<string, string> = { 'cf-connecting-ip': this.ip }
    if (this.origem) h.Origin = this.origem
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ')
    if (corpo !== undefined) h['Content-Type'] = 'application/json'
    const r = await this.app.request(`/api/admin${caminho}`, { method: metodo, headers: h, body: corpo === undefined ? undefined : JSON.stringify(corpo) })
    this.ultimos = r.headers.getSetCookie()
    for (const c of this.ultimos) {
      const m = /^([^=]+)=([^;]*)/.exec(c)!
      if (/max-age=0/i.test(c)) this.cookies.delete(m[1]!)
      else this.cookies.set(m[1]!, m[2]!)
    }
    return r
  }
  entrar(): Promise<Response> { return this.pedir('POST', '/entrada/senha', { senha: SENHA }) }
}

const sha = (d: string | Uint8Array) => createHash('sha256').update(d).digest()
const b64 = (d: Uint8Array) => Buffer.from(d).toString('base64url')
interface Cerimonia { origem?: string; rp?: string; uv?: boolean; avancar?: boolean }

class Aparelho {
  id = randomBytes(16)
  contador = 0
  chave: KeyObject
  publica: KeyObject
  constructor() {
    const par = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    this.chave = par.privateKey
    this.publica = par.publicKey
  }
  private dados(rp: string, bandeiras: number) {
    const n = Buffer.alloc(4)
    n.writeUInt32BE(this.contador)
    return Buffer.concat([sha(rp), Buffer.from([bandeiras]), n])
  }
  private cliente(type: string, challenge: string, origin: string) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }))
  }
  criar(o: { challenge: string }, { origem = SITE, rp = RP, uv = true }: Cerimonia = {}) {
    const jwk = this.publica.export({ format: 'jwk' })
    const cose = isoCBOR.encode(new Map<number, number | Uint8Array>([
      [1, 2], [3, -7], [-1, 1], [-2, new Uint8Array(Buffer.from(jwk.x!, 'base64url'))], [-3, new Uint8Array(Buffer.from(jwk.y!, 'base64url'))],
    ]))
    const authData = Buffer.concat([this.dados(rp, uv ? 0x45 : 0x41), Buffer.alloc(16), Buffer.from([0, this.id.length]), this.id, Buffer.from(cose)])
    const attestationObject = isoCBOR.encode(new Map<string, unknown>([['fmt', 'none'], ['attStmt', new Map()], ['authData', new Uint8Array(authData)]]) as never)
    return {
      id: b64(this.id), rawId: b64(this.id), type: 'public-key', clientExtensionResults: {},
      response: { clientDataJSON: b64(this.cliente('webauthn.create', o.challenge, origem)), attestationObject: b64(attestationObject), transports: ['internal'] },
    }
  }
  assinar(o: { challenge: string }, { origem = SITE, rp = RP, uv = true, avancar = true }: Cerimonia = {}) {
    if (avancar) this.contador += 1
    const authData = this.dados(rp, uv ? 0x05 : 0x01)
    const cliente = this.cliente('webauthn.get', o.challenge, origem)
    return {
      id: b64(this.id), rawId: b64(this.id), type: 'public-key', clientExtensionResults: {},
      response: { clientDataJSON: b64(cliente), authenticatorData: b64(authData), signature: b64(sign('sha256', Buffer.concat([authData, sha(cliente)]), this.chave)) },
    }
  }
}

type Opcoes = { challenge: string } & Record<string, unknown>
const json = async <T>(r: Response | Promise<Response>): Promise<T> => (await r).json() as Promise<T>

async function cadastrar(n: Navegador, a: Aparelho, apelido?: string, op?: Cerimonia) {
  const o = await n.pedir('POST', '/cadastro/opcoes')
  assert.equal(o.status, 200)
  return n.pedir('POST', '/cadastro', { resposta: a.criar(await json<Opcoes>(o), op), apelido })
}
async function entrarComPasskey(n: Navegador, a: Aparelho, op?: Cerimonia) {
  const o = await n.pedir('POST', '/entrada/opcoes')
  assert.equal(o.status, 200)
  return n.pedir('POST', '/entrada', a.assinar(await json<Opcoes>(o), op))
}
async function logado(c: ReturnType<typeof cenario>) {
  const n = new Navegador(c.app)
  assert.equal((await n.entrar()).status, 200)
  return n
}

// Configuração, origem e CORS

test('sem senha, sem banco ou sem configuração, o painel inteiro responde 503 e nada é gravado', async () => {
  for (const o of [{ semPainel: true }, { senha: null }, { senha: '' }, { semBanco: true }]) {
    const c = cenario(o)
    const n = new Navegador(c.app)
    for (const [m, p] of [['GET', '/estado'], ['POST', '/entrada/senha'], ['GET', '/newsletter/inscritos'], ['DELETE', '/newsletter/inscritos/1']] as const) {
      const r = await n.pedir(m, p, m === 'GET' ? undefined : { senha: SENHA })
      assert.equal(r.status, 503, `${JSON.stringify(o)} ${m} ${p}`)
      assert.equal(r.headers.get('cache-control'), 'private, no-store')
      assert.equal(r.headers.getSetCookie().length, 0)
    }
    assert.equal(c.total('admin_sessoes') + c.total('limite_eventos'), 0)
  }
})

test('todo pedido precisa do Origin do painel, e só ele recebe CORS com credenciais', async () => {
  const c = cenario()
  for (const origem of [null, 'https://outro.exemplo.test', 'https://api.observacamara.org', 'http://observacamara.org', 'https://observacamara.org.exemplo.test']) {
    const r = await new Navegador(c.app, origem).entrar()
    assert.equal(r.status, 403, String(origem))
    assert.equal(r.headers.get('access-control-allow-origin'), null)
    assert.equal(r.headers.getSetCookie().length, 0)
  }
  assert.equal(c.total('admin_sessoes'), 0)

  const r = await new Navegador(c.app).pedir('GET', '/estado')
  assert.equal(r.status, 200)
  assert.equal(r.headers.get('access-control-allow-origin'), SITE)
  assert.equal(r.headers.get('access-control-allow-credentials'), 'true')
  assert.equal(r.headers.get('cache-control'), 'private, no-store')
  assert.deepEqual(await r.json(), { autenticado: false, meio: null, venceEm: null, temPasskey: false })

  const antes = await c.app.request('/api/admin/newsletter/inscritos/1', { method: 'OPTIONS', headers: { Origin: SITE, 'Access-Control-Request-Method': 'DELETE' } })
  assert.equal(antes.status, 204)
  assert.match(antes.headers.get('access-control-allow-methods') ?? '', /DELETE/)
  assert.equal(antes.headers.get('access-control-allow-credentials'), 'true')
  const deFora = await c.app.request('/api/admin/estado', { method: 'OPTIONS', headers: { Origin: 'https://outro.exemplo.test', 'Access-Control-Request-Method': 'GET' } })
  assert.equal(deFora.headers.get('access-control-allow-origin'), null)

  // As rotas públicas não aceitam credenciais, e escrita fora do painel continua recusada.
  const leitura = await c.app.request('/', { headers: { Origin: SITE } })
  assert.equal(leitura.headers.get('access-control-allow-origin'), SITE)
  assert.equal(leitura.headers.get('access-control-allow-credentials'), null)
  assert.equal((await c.app.request('/api/ranking', { method: 'DELETE', headers: { Origin: SITE } })).status, 405)
  assert.equal((await c.app.request('/api/newsletter/inscricao', { method: 'DELETE', headers: { Origin: SITE } })).status, 405)
})

test('corpo acima de 64 KB é recusado antes de qualquer conferência', async () => {
  const c = cenario()
  const r = await new Navegador(c.app).pedir('POST', '/entrada/senha', { senha: 'x'.repeat(70_000) })
  assert.equal(r.status, 413)
  assert.equal(c.total('limite_eventos'), 0)
})

test('configuração: origens e RP ID saem do endereço do site; localhost só fora de produção; origem fora do domínio é descartada', () => {
  assert.deepEqual(configPasskey({}, SITE), { rpID: RP, origens: [SITE] })
  assert.deepEqual(configPasskey({ ENVIRONMENT: 'production', PASSKEY_RP_ID: 'localhost', PASSKEY_ORIGENS: 'http://localhost:3000' }, SITE), { rpID: RP, origens: [SITE] })
  assert.deepEqual(configPasskey({ PASSKEY_RP_ID: 'localhost', PASSKEY_ORIGENS: 'http://localhost:3000' }, SITE), { rpID: RP, origens: [SITE] })
  assert.deepEqual(
    configPasskey({ ENVIRONMENT: 'development', PASSKEY_RP_ID: 'localhost', PASSKEY_ORIGENS: 'http://localhost:3000' }, SITE),
    { rpID: 'localhost', origens: ['http://localhost:3000'] },
  )
  assert.deepEqual(
    configPasskey({ PASSKEY_RP_ID: RP, PASSKEY_ORIGENS: `${SITE}/, https://www.observacamara.org, https://outro.exemplo.test, javascript:alert(1)` }, SITE),
    { rpID: RP, origens: [SITE, 'https://www.observacamara.org'] },
  )
  assert.deepEqual(configPasskey({}, 'http://exemplo.test'), { rpID: RP, origens: [SITE] })
})

test('ambiente: a senha vem de arquivo 600 com 32 caracteres ou mais; fora disso o painel fica em 503, e a frase não mostra caminho nem conteúdo', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'painel-'))
  try {
    const arquivo = join(pasta, 'senha')
    writeFileSync(arquivo, `${SENHA}\n`, { mode: 0o600 })
    const env = { ADMIN_SEGREDO_ARQUIVO: arquivo, NEWSLETTER_BANCO: join(pasta, 'newsletter.db') }
    // Com o painel configurado, o banco nasce mesmo com a inscrição fechada.
    const n = newsletterDoAmbiente(pasta, env)
    assert.ok(n.contexto.db)
    const p = painelDoAmbiente(n.contexto, env)
    assert.equal(p.contexto.senha, SENHA)
    assert.deepEqual([p.contexto.rpID, p.contexto.origens, p.contexto.enviosPorDia, p.contexto.inscricaoLigada], [RP, [SITE], 30, false])
    assert.equal(p.situacao, `painel ligado para ${SITE}`)
    assert.equal(painelDoAmbiente(n.contexto, { ...env, NEWSLETTER_ENVIOS_POR_DIA: '12' }).contexto.enviosPorDia, 12)
    assert.equal(painelDoAmbiente(n.contexto, { ...env, NEWSLETTER_ENVIOS_POR_DIA: '0' }).contexto.enviosPorDia, 30)
    assert.match(painelDoAmbiente({ ...n.contexto, db: null }, env).situacao, /^painel responde 503: o banco/)

    chmodSync(arquivo, 0o644)
    const aberto = painelDoAmbiente(n.contexto, env)
    assert.equal(aberto.contexto.senha, null)
    assert.match(aberto.situacao, /^painel responde 503: .*permissão 644/)
    chmodSync(arquivo, 0o600)
    writeFileSync(arquivo, 'senha-curta')
    const curta = painelDoAmbiente(n.contexto, env)
    assert.equal(curta.contexto.senha, null)
    assert.match(curta.situacao, /32 caracteres/)
    for (const s of [aberto.situacao, curta.situacao]) assert.ok(!s.includes(pasta) && !s.includes(SENHA) && !s.includes('senha-curta'))

    assert.equal(painelDoAmbiente(n.contexto, {}).situacao, 'painel desligado (ADMIN_SEGREDO_ARQUIVO)')
    assert.throws(() => lerSegredo(undefined, 'ADMIN_SEGREDO_ARQUIVO', 'a senha do painel'), /^Error: ADMIN_SEGREDO_ARQUIVO não definida: é o caminho do arquivo com a senha do painel$/)
    assert.throws(() => lerSegredo(join(pasta, 'nada'), 'ADMIN_SEGREDO_ARQUIVO'), /o arquivo de ADMIN_SEGREDO_ARQUIVO não existe/)
    n.contexto.db?.close()
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

// Senha, sessão e bloqueio

test('senha: a errada dá 401; a certa abre sessão em cookie que a página não lê, e o banco guarda só o resumo do token', async () => {
  const c = cenario()
  const n = new Navegador(c.app)
  for (const corpo of [{ senha: 'errada' }, { senha: '' }, {}, { senha: `${SENHA}x` }, { senha: SENHA.slice(0, -1) }, { senha: [SENHA] }]) {
    assert.equal((await n.pedir('POST', '/entrada/senha', corpo)).status, 401, JSON.stringify(corpo))
  }
  assert.equal(c.total('admin_sessoes'), 0)
  assert.equal(n.cookies.has(COOKIE), false)
  assert.equal((await n.pedir('GET', '/newsletter/resumo')).status, 401)

  const r = await n.entrar()
  assert.equal(r.status, 200)
  assert.deepEqual(await r.json(), { ok: true, venceEm: instante(INICIO + SESSAO_MS) })
  const cookie = n.ultimos.find((x) => x.startsWith(`${COOKIE}=`) && !/max-age=0/i.test(x))!
  for (const parte of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/', 'Max-Age=43200']) assert.ok(cookie.includes(parte), parte)
  assert.ok(!/domain=/i.test(cookie))
  const token = n.cookies.get(COOKIE)!
  assert.equal(Buffer.from(token, 'base64url').length, 32)
  const guardado = JSON.stringify(c.db.prepare('SELECT * FROM admin_sessoes').all())
  assert.ok(guardado.includes(sha(token).toString('hex')) && !guardado.includes(token))
  assert.deepEqual(await json(n.pedir('GET', '/estado')), { autenticado: true, meio: 'senha', venceEm: instante(INICIO + SESSAO_MS), temPasskey: false })
  assert.equal((await n.pedir('GET', '/newsletter/resumo')).status, 200)

  // O cookie sozinho não basta: de outra origem, ou sem origem, o pedido é recusado.
  for (const origem of ['https://outro.exemplo.test', null]) {
    const fora = new Navegador(c.app, origem)
    fora.cookies.set(COOKIE, token)
    assert.equal((await fora.pedir('GET', '/newsletter/inscritos')).status, 403)
  }

  // Sair apaga no servidor: guardar o cookie não adianta.
  assert.equal((await n.pedir('POST', '/sair')).status, 200)
  assert.equal(c.total('admin_sessoes'), 0)
  n.cookies.set(COOKIE, token)
  assert.equal((await n.pedir('GET', '/newsletter/resumo')).status, 401)
})

test('a sessão vence em 12 horas, e entrar de novo troca o token', async () => {
  const c = cenario()
  const n = await logado(c)
  const primeiro = n.cookies.get(COOKIE)
  await n.entrar()
  assert.notEqual(n.cookies.get(COOKIE), primeiro)
  assert.equal(c.total('admin_sessoes'), 1)
  c.estado.agora += SESSAO_MS - 1
  assert.equal((await n.pedir('GET', '/newsletter/resumo')).status, 200)
  c.estado.agora += 1
  assert.equal((await n.pedir('GET', '/newsletter/resumo')).status, 401)
  assert.equal((await json<{ autenticado: boolean }>(n.pedir('GET', '/estado'))).autenticado, false)
})

test('dez erros em 15 minutos fecham a entrada da rede, até para a senha certa; sessão aberta, outra rede e o tempo seguem valendo', async () => {
  const c = cenario()
  const dono = await logado(c)
  const n = new Navegador(c.app)
  n.ip = dono.ip
  for (let i = 0; i < 9; i++) assert.equal((await n.pedir('POST', '/entrada/senha', { senha: `errada-${i}` })).status, 401)
  assert.equal((await n.entrar()).status, 200, 'com nove erros a senha certa ainda entra')
  assert.equal((await n.pedir('POST', '/entrada/senha', { senha: 'errada-9' })).status, 401)

  const r = await n.entrar()
  assert.equal(r.status, 429)
  assert.equal(r.headers.get('retry-after'), '900')
  assert.equal((await n.pedir('POST', '/entrada/opcoes')).status, 429)
  assert.equal((await n.pedir('POST', '/entrada', {})).status, 429)
  assert.equal(c.total('limite_eventos'), 10, 'pedido recusado pelo bloqueio não soma erro')

  assert.equal((await dono.pedir('GET', '/newsletter/resumo')).status, 200)
  assert.equal((await new Navegador(c.app).entrar()).status, 200)
  const despejo = JSON.stringify(c.db.prepare('SELECT * FROM limite_eventos').all())
  assert.ok(!despejo.includes('2001:db8') && !despejo.includes(SENHA))

  c.estado.agora += 15 * MIN + 1
  assert.equal((await n.entrar()).status, 200)
})

// Passkey

test('passkey: cadastro por quem entrou, entrada com sessão, apelido, e remoção que encerra as sessões abertas por ela', async () => {
  const c = cenario()
  const a = new Aparelho()
  const comSenha = await logado(c)
  const o = await json<Opcoes & { rp: { id: string }; user: { name: string; displayName: string }; authenticatorSelection: { residentKey: string; userVerification: string }; attestation: string }>(
    comSenha.pedir('POST', '/cadastro/opcoes'),
  )
  assert.deepEqual([o.rp.id, o.user.name, o.user.displayName, o.authenticatorSelection.residentKey, o.authenticatorSelection.userVerification, o.attestation],
    [RP, NOME_CONTA, NOME_CONTA, 'required', 'required', 'none'])
  const novo = await comSenha.pedir('POST', '/cadastro', { resposta: a.criar(o) })
  assert.equal(novo.status, 201)
  const p = await json<{ id: string; apelido: string }>(novo)
  assert.equal(p.apelido, apelidoPadrao(INICIO))
  assert.match(p.apelido, /^Passkey de \d{2}\/\d{2}\/\d{4}$/)

  const n = new Navegador(c.app)
  assert.deepEqual(await json(n.pedir('GET', '/estado')), { autenticado: false, meio: null, venceEm: null, temPasskey: true })
  assert.equal((await entrarComPasskey(n, a)).status, 200)
  const cookie = n.ultimos.find((x) => x.startsWith(`${COOKIE}=`) && !/max-age=0/i.test(x))!
  for (const parte of ['HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(cookie.includes(parte), parte)
  assert.equal((await json<{ meio: string }>(n.pedir('GET', '/estado'))).meio, 'passkey')
  assert.equal((await n.pedir('GET', '/newsletter/resumo')).status, 200)

  assert.equal((await n.pedir('PATCH', `/passkeys/${p.id}`, { apelido: '  Celular\n novo ' })).status, 200)
  assert.equal((await n.pedir('PATCH', `/passkeys/${p.id}`, { apelido: ' \n ' })).status, 400)
  assert.equal((await n.pedir('PATCH', '/passkeys/desconhecida', { apelido: 'x' })).status, 404)
  const lista = await json<{ passkeys: { id: string; apelido: string; usadaEm: string | null }[]; rpId: string }>(n.pedir('GET', '/passkeys'))
  assert.deepEqual([lista.passkeys.length, lista.passkeys[0]!.apelido, lista.passkeys[0]!.usadaEm, lista.rpId], [1, 'Celular novo', instante(INICIO), RP])
  assert.ok(!/chave|contador/.test(JSON.stringify(lista)))

  // A sessão da senha remove a passkey: a sessão aberta por ela cai, a da senha continua.
  assert.equal((await comSenha.pedir('DELETE', '/passkeys/desconhecida')).status, 404)
  assert.deepEqual(await json(comSenha.pedir('DELETE', `/passkeys/${p.id}`)), { ok: true, restantes: 0 })
  assert.equal((await n.pedir('GET', '/passkeys')).status, 401)
  assert.equal((await comSenha.pedir('GET', '/passkeys')).status, 200)
  assert.equal((await new Navegador(c.app).pedir('POST', '/entrada/opcoes')).status, 404)
})

test('passkey: desafio de uso único e preso ao navegador; contador, origem, domínio e verificação da pessoa conferidos; erro conta para o bloqueio', async () => {
  const c = cenario()
  const a = new Aparelho()
  assert.equal((await cadastrar(await logado(c), a)).status, 201)

  const n = new Navegador(c.app)
  const resposta = a.assinar(await json<Opcoes>(n.pedir('POST', '/entrada/opcoes')))
  assert.equal(c.total('admin_desafios'), 1)
  assert.equal((await n.pedir('POST', '/entrada', resposta)).status, 200)
  assert.equal(c.total('admin_desafios'), 0)
  // A mesma resposta, capturada: em outro navegador falta o cookie do desafio; no mesmo, o desafio já foi gasto.
  assert.equal((await new Navegador(c.app).pedir('POST', '/entrada', resposta)).status, 401)
  await n.pedir('POST', '/sair')
  assert.equal((await n.pedir('POST', '/entrada', resposta)).status, 401)
  assert.equal(n.cookies.has(COOKIE), false)

  for (const op of [{ avancar: false }, { origem: 'https://outro.exemplo.test' }, { origem: 'https://api.observacamara.org' }, { rp: 'exemplo.test' }, { uv: false }]) {
    const m = new Navegador(c.app)
    assert.equal((await entrarComPasskey(m, a, op)).status, 401, JSON.stringify(op))
    assert.equal(m.cookies.has(COOKIE), false)
  }
  assert.equal((await entrarComPasskey(new Navegador(c.app), new Aparelho())).status, 401, 'aparelho desconhecido')

  const lento = new Navegador(c.app)
  const vencido = await json<Opcoes>(lento.pedir('POST', '/entrada/opcoes'))
  c.estado.agora += 5 * MIN
  assert.equal((await lento.pedir('POST', '/entrada', a.assinar(vencido))).status, 401, 'desafio vencido')
  assert.equal(c.total('admin_sessoes'), 1, 'só a sessão do cadastro')

  // Depois de tudo isso o aparelho certo ainda entra, e o contador gravado é o dele.
  assert.equal((await entrarComPasskey(new Navegador(c.app), a)).status, 200)
  assert.equal((c.db.prepare('SELECT contador FROM admin_passkeys').get() as { contador: number }).contador, a.contador)

  const insistente = new Navegador(c.app)
  for (let i = 0; i < 10; i++) assert.equal((await entrarComPasskey(insistente, new Aparelho())).status, 401)
  assert.equal((await insistente.pedir('POST', '/entrada/opcoes')).status, 429)
  assert.equal((await insistente.entrar()).status, 429)
})

test('cadastrar e remover passkey pedem sessão com menos de 10 minutos, e o desafio do cadastro só vale para a sessão que o pediu', async () => {
  const c = cenario()
  const visitante = new Navegador(c.app)
  for (const [m, p] of [['POST', '/cadastro/opcoes'], ['POST', '/cadastro'], ['GET', '/passkeys'], ['PATCH', '/passkeys/x'], ['DELETE', '/passkeys/x']] as const) {
    assert.equal((await visitante.pedir(m, p, m === 'GET' ? undefined : {})).status, 401, `${m} ${p}`)
  }
  assert.equal(c.total('admin_desafios'), 0)

  const n = await logado(c)
  const a = new Aparelho()
  // Desafio pedido por uma sessão e resposta entregue por outra, com o cookie do desafio copiado.
  const o = await json<Opcoes>(n.pedir('POST', '/cadastro/opcoes'))
  const outra = await logado(c)
  outra.cookies.set('__Host-desafio', n.cookies.get('__Host-desafio')!)
  assert.equal((await outra.pedir('POST', '/cadastro', { resposta: a.criar(o) })).status, 400)
  for (const op of [{ origem: 'https://outro.exemplo.test' }, { rp: 'exemplo.test' }, { uv: false }]) {
    assert.equal((await cadastrar(n, a, undefined, op)).status, 400, JSON.stringify(op))
  }
  assert.equal(c.total('admin_passkeys'), 0)

  const feito = await cadastrar(n, a, 'Chave  de\tteste')
  assert.equal(feito.status, 201)
  const { id, apelido } = await json<{ id: string; apelido: string }>(feito)
  assert.equal(apelido, 'Chave de teste')
  assert.equal((await cadastrar(n, a)).status, 409, 'a mesma passkey não entra duas vezes')

  c.estado.agora += RECENTE_MS
  const tarde = await n.pedir('POST', '/cadastro/opcoes')
  assert.equal(tarde.status, 403)
  assert.equal((await json<{ confirmar?: boolean }>(tarde)).confirmar, true)
  assert.equal((await n.pedir('DELETE', `/passkeys/${id}`)).status, 403)
  assert.equal(c.total('admin_passkeys'), 1)
  // Entrar de novo, agora pela passkey, libera a mudança.
  assert.equal((await entrarComPasskey(n, a)).status, 200)
  assert.equal((await n.pedir('DELETE', `/passkeys/${id}`)).status, 200)
  assert.equal(c.total('admin_passkeys'), 0)
})

// Painel da newsletter

const porEdicao = (db: BancoNewsletter, edicao: string, html = `<p>Corpo da edição</p><a href="${MARCA_CANCELAR}">Cancelar inscrição</a>`) => db.prepare(
  `INSERT INTO edicoes (edicao, assunto, preheader, html, markdown, gerada_em) VALUES (?, ?, ?, ?, ?, ?)`,
).run(edicao, `Edição ${edicao}`, 'Resumo do mês', html, `Corpo da edição. Para sair: ${MARCA_CANCELAR}`, instante(INICIO))

test('o painel da newsletter não responde nada sem sessão', async () => {
  const c = cenario()
  c.por('ana@exemplo.test')
  porEdicao(c.db, '2026-11')
  const n = new Navegador(c.app)
  const boletim = { assunto: 'Assunto de teste', texto: 'Texto', para: 'teste@exemplo.test', confirmar: true, chave: CHAVE_DO_BOLETIM }
  for (const [m, p, corpo] of [
    ['GET', '/resumo'], ['GET', '/inscritos'], ['DELETE', '/inscritos/1'], ['GET', '/edicoes'], ['GET', '/edicoes/2026-11'],
    ['POST', '/edicoes/2026-11/vetar', {}], ['POST', '/edicoes/2026-11/aprovar', { confirmar: '2026-11' }], ['POST', '/edicoes/2026-11/enviar', { confirmar: '2026-11' }], ['GET', '/boletins'],
    ['POST', '/boletins/previa', boletim], ['POST', '/boletins/teste', boletim], ['POST', '/boletins', boletim], ['POST', '/boletins/1/enviar', {}],
  ] as const) {
    const r = await n.pedir(m, `/newsletter${p}`, corpo)
    assert.equal(r.status, 401, `${m} ${p}`)
    assert.ok(!(await r.text()).includes('exemplo.test'))
  }
  assert.deepEqual([c.enviados.length, c.total('inscritos'), c.total('boletins'), c.total('entregas')], [0, 1, 0, 0])
  assert.equal((c.db.prepare(`SELECT status FROM edicoes`).get() as { status: string }).status, 'previa')
})

test('inscritos: resumo, lista com busca, e a exclusão a pedido apaga o registro e as entregas dele', async () => {
  const c = cenario()
  const n = await logado(c)
  const ana = c.por('ana@exemplo.test')
  c.por('bia@exemplo.test', 'pendente')
  const caio = c.por('caio_100%@exemplo.test', 'cancelado')
  for (const id of [ana, caio]) c.db.prepare(`INSERT INTO entregas (remessa, inscrito_id, situacao, em) VALUES ('boletim:1', ?, 'enviado', ?)`).run(id, instante(INICIO))

  assert.deepEqual(await json(n.pedir('GET', '/newsletter/resumo')), {
    ativos: 1, pendentes: 1, cancelados: 1, edicoes: 0, inscricaoLigada: true, envioPronto: true, enviosPorDia: 30, saldoDoDia: 30, envio: 'manual', confirmacoesFalhasHoje: 0, pedidosDeInscricao: 0, tetoDeInscricao: 40,
  })
  type Lista = { total: number; pagina: number; porPagina: number; inscritos: { id: number; email: string; status: string; criadoEm: string }[] }
  const tudo = await json<Lista>(n.pedir('GET', '/newsletter/inscritos'))
  assert.deepEqual([tudo.total, tudo.pagina, tudo.porPagina], [3, 1, 100])
  assert.deepEqual(tudo.inscritos.map((i) => i.email), ['caio_100%@exemplo.test', 'bia@exemplo.test', 'ana@exemplo.test'])
  assert.deepEqual(Object.keys(tudo.inscritos[0]!).sort(), ['canceladoEm', 'confirmadoEm', 'criadoEm', 'email', 'id', 'status'], 'o token de cancelamento não sai na lista')
  const busca = async (q: string) => (await json<Lista>(n.pedir('GET', `/newsletter/inscritos?busca=${encodeURIComponent(q)}`))).inscritos.map((i) => i.email)
  assert.deepEqual(await busca(' ANA@'), ['ana@exemplo.test'])
  assert.deepEqual(await busca('%'), ['caio_100%@exemplo.test'], 'o sinal de porcentagem é procurado ao pé da letra')
  assert.deepEqual(await busca('_'), ['caio_100%@exemplo.test'])
  assert.deepEqual((await json<Lista>(n.pedir('GET', '/newsletter/inscritos?pagina=2'))).inscritos, [])

  for (const id of ['abc', '0', '999', `${ana} OR 1=1`]) assert.equal((await n.pedir('DELETE', `/newsletter/inscritos/${encodeURIComponent(id)}`)).status, 404, id)
  assert.equal(c.total('inscritos'), 3)
  assert.deepEqual(await json(n.pedir('DELETE', `/newsletter/inscritos/${ana}`)), { ok: true })
  assert.equal(c.db.prepare(`SELECT 1 FROM inscritos WHERE email = 'ana@exemplo.test'`).get(), undefined)
  assert.deepEqual(c.db.prepare(`SELECT inscrito_id FROM entregas`).all(), [{ inscrito_id: caio }])
  assert.equal((await n.pedir('DELETE', `/newsletter/inscritos/${ana}`)).status, 404)
})

test('edições: lista sem o corpo, prévia com o HTML, veto só em prévia, e envio aprovado em lotes que respeitam o saldo do dia', async () => {
  const c = cenario({ enviosPorDia: 3 })
  const n = await logado(c)
  for (let i = 1; i <= 5; i++) c.por(`pessoa${i}@exemplo.test`)
  c.por('saiu@exemplo.test', 'cancelado')
  c.por('falta@exemplo.test', 'pendente')
  porEdicao(c.db, '2026-09', '<p>Sem link de saída</p>')
  porEdicao(c.db, '2026-10')
  porEdicao(c.db, '2026-11')
  const enviar = (edicao: string, corpo: unknown = { confirmar: edicao }) => n.pedir('POST', `/newsletter/edicoes/${edicao}/enviar`, corpo)

  const lista = await json<{ edicoes: Record<string, unknown>[] }>(n.pedir('GET', '/newsletter/edicoes'))
  assert.deepEqual(lista.edicoes.map((e) => [e.edicao, e.status]), [['2026-11', 'previa'], ['2026-10', 'previa'], ['2026-09', 'previa']])
  assert.ok(!JSON.stringify(lista).includes('Corpo da edição'))
  const previa = await json<{ html: string; temCancelamento: boolean; restantes: number; preheader: string }>(n.pedir('GET', '/newsletter/edicoes/2026-11'))
  assert.deepEqual([previa.html.includes('Corpo da edição'), previa.temCancelamento, previa.restantes, previa.preheader], [true, true, 5, 'Resumo do mês'])
  assert.equal((await json<{ temCancelamento: boolean }>(n.pedir('GET', '/newsletter/edicoes/2026-09'))).temCancelamento, false)
  for (const e of ['2026-01', 'x', '2026-13']) assert.equal((await n.pedir('GET', `/newsletter/edicoes/${e}`)).status, 404)

  assert.deepEqual(await json(n.pedir('POST', '/newsletter/edicoes/2026-10/vetar', {})), { ok: true, status: 'vetada' })
  assert.equal((await n.pedir('POST', '/newsletter/edicoes/2026-10/vetar', {})).status, 409)
  assert.equal((await n.pedir('POST', '/newsletter/edicoes/2026-01/vetar', {})).status, 404)
  assert.equal((await enviar('2026-10')).status, 409, 'edição vetada não sai')
  assert.equal((await enviar('2026-09')).status, 409, 'edição sem link de cancelamento não sai')
  assert.equal((await enviar('2026-01')).status, 404)
  for (const corpo of [null, {}, { confirmar: true }, { confirmar: '2026-10' }, { confirmar: ' 2026-11' }]) assert.equal((await enviar('2026-11', corpo)).status, 400)
  assert.deepEqual([c.enviados.length, c.total('entregas'), c.total('limite_eventos')], [0, 0, 0])

  assert.deepEqual(await json(enviar('2026-11')), { ok: true, enviados: 3, falhas: 0, incertos: 0, restantes: 2, saldoDoDia: 0, interrompido: false, aConferir: 0, status: 'enviando' })
  assert.deepEqual(c.enviados.map((m) => m.para), ['pessoa1@exemplo.test', 'pessoa2@exemplo.test', 'pessoa3@exemplo.test'])
  for (const m of c.enviados) {
    const url = urlCancelamento(c.tokenDe(m.para))
    assert.deepEqual(m.cabecalhos, { 'List-Unsubscribe': `<${url}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' })
    assert.ok(m.html.includes(`href="${url}"`) && m.texto.includes(url))
    assert.ok(!m.html.includes(MARCA_CANCELAR) && !m.texto.includes(MARCA_CANCELAR))
    assert.deepEqual([m.tipo, m.assunto, m.resposta], ['edicao', 'Edição 2026-11', 'contato@observacamara.org'])
    assert.match(m.de, /<newsletter@observacamara\.org>$/)
  }
  assert.equal(new Set(c.enviados.map((m) => m.idempotencia)).size, 3)

  // No mesmo dia não sai mais nada; depois de começar, o veto não vale.
  const cheio = await enviar('2026-11')
  assert.equal(cheio.status, 429)
  assert.equal((await json<{ motivo: string }>(cheio)).motivo, 'limite-do-dia')
  assert.equal((await n.pedir('POST', '/newsletter/edicoes/2026-11/vetar', {})).status, 409)
  assert.equal(c.enviados.length, 3)

  // No dia seguinte sai o resto, menos quem cancelou nesse meio-tempo.
  c.db.prepare(`UPDATE inscritos SET status = 'cancelado' WHERE email = 'pessoa5@exemplo.test'`).run()
  c.estado.agora += DIA + 1
  await n.entrar()
  assert.deepEqual(await json(enviar('2026-11')), { ok: true, enviados: 1, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 2, interrompido: false, aConferir: 0, semReceber: 0, status: 'enviada' })
  assert.deepEqual(c.enviados.map((m) => m.para).sort(), [1, 2, 3, 4].map((i) => `pessoa${i}@exemplo.test`))
  assert.deepEqual(c.db.prepare(`SELECT status, enviados, falhas, enviada_em FROM edicoes WHERE edicao = '2026-11'`).get(),
    { status: 'enviada', enviados: 4, falhas: 0, enviada_em: instante(c.estado.agora) })
  assert.equal((await enviar('2026-11')).status, 409, 'edição enviada não sai de novo')
  assert.equal(c.enviados.length, 4)
})

test('aprovar: só edição em prévia e com link de cancelamento; ela segue em prévia, não envia nada, e o veto depois ainda vale', async () => {
  const c = cenario({ envio: 'automatico' })
  const n = await logado(c)
  c.por('ana@exemplo.test')
  porEdicao(c.db, '2026-09', '<p>Sem link de saída</p>')
  porEdicao(c.db, '2026-11')
  const aprovar = (edicao: string, corpo: unknown = { confirmar: edicao }) => n.pedir('POST', `/newsletter/edicoes/${edicao}/aprovar`, corpo)
  const aprovadaEm = () => (c.db.prepare(`SELECT aprovada_em FROM edicoes WHERE edicao = '2026-11'`).get() as { aprovada_em: string | null }).aprovada_em
  assert.equal((await json<{ envio: string }>(n.pedir('GET', '/newsletter/resumo'))).envio, 'automatico')
  assert.equal((await aprovar('2026-01')).status, 404)
  assert.equal((await aprovar('2026-09')).status, 409, 'sem link de cancelamento')
  for (const corpo of [null, {}, { confirmar: true }, { confirmar: '2026-09' }]) assert.equal((await aprovar('2026-11', corpo)).status, 400)
  assert.equal(aprovadaEm(), null)

  const hora = instante(c.estado.agora)
  assert.deepEqual(await json(aprovar('2026-11')), { ok: true, status: 'previa', aprovadaEm: hora })
  c.estado.agora += 60_000
  assert.deepEqual(await json(aprovar('2026-11')), { ok: true, status: 'previa', aprovadaEm: hora }, 'aprovar de novo não troca a hora')
  const lista = await json<{ edicoes: Record<string, unknown>[] }>(n.pedir('GET', '/newsletter/edicoes'))
  assert.deepEqual(lista.edicoes.map((e) => [e.edicao, e.status, e.aprovadaEm, e.caminho]), [['2026-11', 'previa', hora, null], ['2026-09', 'previa', null, null]])
  const previa = await json<Record<string, unknown>>(n.pedir('GET', '/newsletter/edicoes/2026-11'))
  assert.deepEqual([previa.aprovadaEm, previa.caminho, previa.modelo, previa.observacao, previa.previaEnviadaEm], [hora, null, null, null, null])
  assert.deepEqual([c.enviados.length, c.total('entregas')], [0, 0], 'aprovar não envia')

  assert.deepEqual(await json(n.pedir('POST', '/newsletter/edicoes/2026-11/vetar', {})), { ok: true, status: 'vetada' })
  assert.equal((await aprovar('2026-11')).status, 409, 'edição vetada não é aprovada')
  assert.equal(aprovadaEm(), hora)
})

test('aviso de passkey: com o endereço do administrador, cadastro e remoção mandam e-mail; se o envio falha, a mudança vale do mesmo jeito', async () => {
  const c = cenario({ adminEmail: 'admin@exemplo.test' })
  const n = await logado(c)
  const novo = await cadastrar(n, new Aparelho(), 'Celular <novo>')
  assert.equal(novo.status, 201)
  const p = await json<{ id: string; apelido: string }>(novo)
  assert.equal(c.enviados.length, 1)
  const m = c.enviados[0]!
  assert.deepEqual([m.para, m.tipo, m.cabecalhos], ['admin@exemplo.test', 'aviso', undefined])
  assert.match(m.assunto, /^Passkey cadastrada no painel/)
  assert.ok(m.texto.includes(`A passkey "${p.apelido}" foi cadastrada`) && m.texto.includes(`${SITE}/admin/acesso/`))
  assert.ok(!m.html.includes('<novo>') && !m.html.includes(MARCA_CANCELAR))
  // O provedor recusa o aviso: a remoção vale do mesmo jeito.
  c.estado.recusar.add('admin@exemplo.test')
  assert.deepEqual(await json(n.pedir('DELETE', `/passkeys/${p.id}`)), { ok: true, restantes: 0 })
  assert.deepEqual([c.enviados.length, c.total('admin_passkeys')], [1, 0])

  const semEndereco = cenario()
  assert.equal((await cadastrar(await logado(semEndereco), new Aparelho())).status, 201)
  assert.equal(semEndereco.enviados.length, 0)
})

test('boletim: prévia com o texto escapado, teste para um endereço, envio a todos com cancelamento e falha tentada até três vezes', async () => {
  const c = cenario({ enviosPorDia: 10 })
  const n = await logado(c)
  for (const nome of ['ana', 'bia', 'caio']) c.por(`${nome}@exemplo.test`)
  const corpo = { assunto: 'Aviso  de\nteste', texto: 'Primeiro <b>parágrafo</b>, veja https://observacamara.org/metodologia/.\nSegunda linha.\n\n\nSegundo & último.' }

  for (const ruim of [{ assunto: 'x', texto: 'y' }, { assunto: 'Assunto bom', texto: '  ' }, { assunto: 'a'.repeat(151), texto: 'y' }, {}]) {
    assert.equal((await n.pedir('POST', '/newsletter/boletins/previa', ruim)).status, 400)
    assert.equal((await n.pedir('POST', '/newsletter/boletins', { ...ruim, confirmar: true })).status, 400)
  }
  const { html } = await json<{ html: string }>(n.pedir('POST', '/newsletter/boletins/previa', corpo))
  assert.ok(html.includes('<title>Aviso de teste</title>'))
  assert.ok(html.includes('Primeiro &#60;b&#62;parágrafo&#60;/b&#62;') && !html.includes('<b>'))
  assert.ok(html.includes('href="https://observacamara.org/metodologia/"') && html.includes('</a>.<br>Segunda linha.'))
  assert.ok(html.includes('Segundo &#38; último.') && html.includes('Mensagem de teste, sem link de cancelamento'))

  assert.equal((await n.pedir('POST', '/newsletter/boletins/teste', { ...corpo, para: 'sem-arroba' })).status, 400)
  assert.equal(c.enviados.length, 0)
  assert.deepEqual(await json(n.pedir('POST', '/newsletter/boletins/teste', { ...corpo, para: ' Teste@Exemplo.Test ' })), { ok: true, saldoDoDia: 9 })
  assert.deepEqual([c.enviados[0]!.para, c.enviados[0]!.assunto, c.enviados[0]!.cabecalhos, c.enviados[0]!.tipo], ['teste@exemplo.test', '[teste] Aviso de teste', undefined, 'boletim'])

  for (const confirmar of [undefined, false, 'sim']) assert.equal((await n.pedir('POST', '/newsletter/boletins', { ...corpo, confirmar })).status, 400)
  assert.deepEqual([c.enviados.length, c.total('boletins')], [1, 0])

  c.estado.recusar.add('bia@exemplo.test')
  const r = await n.pedir('POST', '/newsletter/boletins', { ...corpo, confirmar: true, chave: CHAVE_DO_BOLETIM })
  assert.equal(r.status, 201)
  assert.deepEqual(await r.json(), { ok: true, boletim: 1, enviados: 2, falhas: 1, incertos: 0, restantes: 1, saldoDoDia: 6, interrompido: false, aConferir: 0, status: 'enviando' })
  const aosInscritos = c.enviados.slice(1)
  assert.deepEqual(aosInscritos.map((m) => m.para), ['ana@exemplo.test', 'caio@exemplo.test'])
  for (const m of aosInscritos) {
    const url = urlCancelamento(c.tokenDe(m.para))
    assert.equal(m.cabecalhos?.['List-Unsubscribe'], `<${url}>`)
    assert.ok(m.html.includes(`href="${url}"`) && m.texto.includes(`Cancelar inscrição: ${url}`) && !m.html.includes('Mensagem de teste'))
    assert.deepEqual([m.assunto, m.tipo], ['Aviso de teste', 'boletim'])
  }

  // A falha é tentada de novo nas execuções seguintes, três vezes ao todo, e quem já recebeu não recebe outra.
  assert.deepEqual(await json(n.pedir('POST', '/newsletter/boletins/1/enviar', {})), { ok: true, boletim: 1, enviados: 0, falhas: 1, incertos: 0, restantes: 1, saldoDoDia: 5, interrompido: false, aConferir: 0, status: 'enviando' })
  assert.deepEqual(await json(n.pedir('POST', '/newsletter/boletins/1/enviar', {})), { ok: true, boletim: 1, enviados: 0, falhas: 1, incertos: 0, restantes: 0, saldoDoDia: 4, interrompido: false, aConferir: 0, semReceber: 1, status: 'enviado' })
  assert.equal((await n.pedir('POST', '/newsletter/boletins/1/enviar', {})).status, 409)
  assert.equal((await n.pedir('POST', '/newsletter/boletins/9/enviar', {})).status, 404)
  assert.equal(c.enviados.length, 3)
  assert.deepEqual(c.db.prepare(`SELECT situacao, tentativas FROM entregas ORDER BY inscrito_id`).all(),
    [{ situacao: 'enviado', tentativas: 1 }, { situacao: 'falha', tentativas: 3 }, { situacao: 'enviado', tentativas: 1 }])
  assert.deepEqual(await json(n.pedir('GET', '/newsletter/boletins')), {
    boletins: [{ id: 1, assunto: 'Aviso de teste', status: 'enviado', enviados: 2, falhas: 1, criadoEm: instante(INICIO), enviadoEm: instante(INICIO), restantes: 0, incertas: 0, semCerteza: [] }],
  })
})

test('sem provedor de e-mail ou sem inscrito ativo, nada sai e nada muda de estado', async () => {
  const semEnvio = cenario({ semEnvio: true })
  const n = await logado(semEnvio)
  semEnvio.por('ana@exemplo.test')
  porEdicao(semEnvio.db, '2026-11')
  const boletim = { assunto: 'Assunto de teste', texto: 'Texto', confirmar: true, chave: CHAVE_DO_BOLETIM }
  assert.equal((await json<{ envioPronto: boolean }>(n.pedir('GET', '/newsletter/resumo'))).envioPronto, false)
  assert.equal((await n.pedir('POST', '/newsletter/edicoes/2026-11/enviar', { confirmar: '2026-11' })).status, 503)
  assert.equal((await n.pedir('POST', '/newsletter/boletins', boletim)).status, 503)
  assert.equal((await n.pedir('POST', '/newsletter/boletins/teste', { ...boletim, para: 'teste@exemplo.test' })).status, 503)
  assert.equal((await n.pedir('POST', '/newsletter/boletins/previa', boletim)).status, 200, 'a prévia não depende do provedor')
  assert.deepEqual([semEnvio.total('boletins'), semEnvio.total('limite_eventos')], [0, 0])
  assert.equal((semEnvio.db.prepare(`SELECT status FROM edicoes`).get() as { status: string }).status, 'previa')

  const vazio = cenario()
  const m = await logado(vazio)
  vazio.por('falta@exemplo.test', 'pendente')
  porEdicao(vazio.db, '2026-11')
  assert.equal((await m.pedir('POST', '/newsletter/edicoes/2026-11/enviar', { confirmar: '2026-11' })).status, 409)
  assert.equal((await m.pedir('POST', '/newsletter/boletins', boletim)).status, 409)
  assert.deepEqual([vazio.enviados.length, vazio.total('boletins')], [0, 0])
  assert.equal((vazio.db.prepare(`SELECT status FROM edicoes`).get() as { status: string }).status, 'previa')
})

test('entrada: tentativas simultâneas não passam do limite, a que dá certo não conta, e a resposta leva um só cookie de sessão', async () => {
  const c = cenario()
  const n = new Navegador(c.app)
  const codigos = (await Promise.all(Array.from({ length: 30 }, () => n.pedir('POST', '/entrada/senha', { senha: 'errada' })))).map((r) => r.status)
  assert.deepEqual([codigos.filter((s) => s === 401).length, codigos.filter((s) => s === 429).length], [10, 20])
  assert.equal(c.total('limite_eventos'), 10)
  assert.equal((await n.entrar()).status, 429)
  // O balde é pseudônimo feito com o segredo da newsletter: a senha do painel não é chave de nada.
  const baldes = (c.db.prepare(`SELECT DISTINCT balde FROM limite_eventos`).all() as { balde: string }[]).map((l) => l.balde)
  assert.deepEqual(baldes, [`admin-falha:${pseudonimo(SEGREDO, `admin:${redeDoIp(n.ip)}`)}`])
  assert.notEqual(baldes[0], `admin-falha:${pseudonimo(SENHA, `admin:${redeDoIp(n.ip)}`)}`)

  const m = new Navegador(c.app)
  for (let i = 0; i < 9; i++) assert.equal((await m.pedir('POST', '/entrada/senha', { senha: 'errada' })).status, 401)
  assert.equal((await m.entrar()).status, 200)
  assert.equal((await m.entrar()).status, 200, 'a entrada certa não gasta tentativa')
  // Entrar de novo com a sessão aberta: um só Set-Cookie, o da sessão nova, e a antiga sai do banco.
  assert.equal(m.ultimos.length, 1)
  assert.ok(m.ultimos[0]!.startsWith(`${COOKIE}=`) && !/max-age=0/i.test(m.ultimos[0]!))
  assert.equal(c.total('admin_sessoes'), 1)
  assert.equal((await m.pedir('POST', '/entrada/senha', { senha: 'errada' })).status, 401)
  assert.equal((await m.pedir('POST', '/entrada/senha', { senha: 'errada' })).status, 429)
})

test('boletim repetido: o mesmo pedido, com a mesma chave, não cria nem envia outro', async () => {
  const c = cenario()
  c.por('ana@exemplo.test')
  c.por('bia@exemplo.test')
  const n = new Navegador(c.app)
  await n.entrar()
  const corpo = { assunto: 'Aviso de teste', texto: 'Texto do aviso.', confirmar: true, chave: 'chave-do-pedido-0001' }
  for (const ruim of [undefined, '', 'curta', 'com espaço no meio 123', 'x'.repeat(65), 12345678901234567]) {
    assert.equal((await n.pedir('POST', '/newsletter/boletins', { ...corpo, chave: ruim })).status, 400)
  }
  assert.equal(c.total('boletins'), 0)
  assert.equal((await n.pedir('POST', '/newsletter/boletins', corpo)).status, 201)
  const repetido = await n.pedir('POST', '/newsletter/boletins', corpo)
  assert.equal(repetido.status, 200)
  assert.deepEqual(await repetido.json(), { ok: true, boletim: 1, repetido: true, enviados: 0, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 28, interrompido: false, aConferir: 0, semReceber: 0, status: 'enviado' })
  assert.deepEqual([c.enviados.length, c.total('boletins'), c.total('entregas')], [2, 1, 2])
  // Dois cliques: os pedidos chegam juntos, e só um corre.
  const outro = { ...corpo, chave: 'chave-do-pedido-0002' }
  const juntos = await Promise.all([n.pedir('POST', '/newsletter/boletins', outro), n.pedir('POST', '/newsletter/boletins', outro)])
  assert.deepEqual(juntos.map((r) => r.status).sort(), [201, 409])
  assert.deepEqual([c.enviados.length, c.total('boletins')], [4, 2])
})

test('entrega sem certeza não fecha a edição: um recebido e um erro do servidor por clique deixam o painel pedindo conferência', async () => {
  const c = cenario()
  const [, bia, caio, duda] = ['ana', 'bia', 'caio', 'duda'].map((nome) => c.por(`${nome}@exemplo.test`)) as [number, number, number, number]
  porEdicao(c.db, '2026-11')
  c.estado.incertos = new Set(['bia@exemplo.test', 'caio@exemplo.test', 'duda@exemplo.test'])
  const n = new Navegador(c.app)
  await n.entrar()
  const enviar = () => json<Record<string, unknown>>(n.pedir('POST', '/newsletter/edicoes/2026-11/enviar', { confirmar: '2026-11' }))
  const edicao = () => c.db.prepare(`SELECT status, enviados, falhas, enviada_em FROM edicoes WHERE edicao = '2026-11'`).get()
  // Cada clique para no primeiro erro do servidor: tantos cliques quantos inscritos restam.
  assert.deepEqual(await enviar(), { ok: true, enviados: 1, falhas: 0, incertos: 1, restantes: 2, saldoDoDia: 28, interrompido: true, aConferir: 1, status: 'enviando' })
  assert.deepEqual(await enviar(), { ok: true, enviados: 0, falhas: 0, incertos: 1, restantes: 1, saldoDoDia: 27, interrompido: true, aConferir: 2, status: 'enviando' })
  assert.deepEqual(await enviar(), { ok: true, enviados: 0, falhas: 0, incertos: 1, restantes: 0, saldoDoDia: 26, interrompido: true, aConferir: 3, status: 'enviando' })
  assert.deepEqual(edicao(), { status: 'enviando', enviados: 1, falhas: 3, enviada_em: null }, 'um de quatro recebeu: a edição não é dada como enviada')
  // Com o provedor de volta, outro clique não manda nada: quem ficou sem certeza espera a conferência.
  c.estado.incertos.clear()
  assert.deepEqual(await enviar(), { ok: true, enviados: 0, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 26, interrompido: false, aConferir: 3, status: 'enviando' })
  assert.equal(c.enviados.filter((m) => m.tipo === 'edicao').length, 1)

  // A lista e a prévia dizem quantos e quem conferir.
  const lista = await json<{ edicoes: Record<string, unknown>[] }>(n.pedir('GET', '/newsletter/edicoes'))
  assert.deepEqual([lista.edicoes[0]!.status, lista.edicoes[0]!.restantes, lista.edicoes[0]!.incertas], ['enviando', 0, 3])
  const detalhe = await json<Record<string, unknown>>(n.pedir('GET', '/newsletter/edicoes/2026-11'))
  assert.equal(detalhe.incertas, 3)
  assert.deepEqual(detalhe.semCerteza, [{ inscrito: bia, email: 'bia@exemplo.test' }, { inscrito: caio, email: 'caio@exemplo.test' }, { inscrito: duda, email: 'duda@exemplo.test' }])

  // O operador confere no provedor e registra: duas chegaram, uma não. A que não chegou volta à fila, e o lote fecha a edição.
  assert.equal(resolver(c.db, 'edicao:2026-11', bia, 'enviado', c.estado.agora).tipo, 'resolvida')
  assert.deepEqual(resolver(c.db, 'edicao:2026-11', caio, 'falha', c.estado.agora), { tipo: 'resolvida', estado: { status: 'enviando', enviados: 2, falhas: 1, incertos: 1, restantes: 1 } })
  assert.deepEqual(resolver(c.db, 'edicao:2026-11', duda, 'enviado', c.estado.agora), { tipo: 'resolvida', estado: { status: 'enviando', enviados: 3, falhas: 1, incertos: 0, restantes: 1 } })
  assert.deepEqual(await enviar(), { ok: true, enviados: 1, falhas: 0, incertos: 0, restantes: 0, saldoDoDia: 25, interrompido: false, aConferir: 0, semReceber: 0, status: 'enviada' })
  assert.deepEqual(edicao(), { status: 'enviada', enviados: 4, falhas: 0, enviada_em: instante(c.estado.agora) })
  assert.deepEqual(c.enviados.filter((m) => m.tipo === 'edicao').map((m) => m.para), ['ana@exemplo.test', 'caio@exemplo.test'])

  // Boletim: a mesma regra, e reabrir o que ficou sem certeza devolve a pessoa à fila.
  c.estado.incertos = new Set(['duda@exemplo.test'])
  const boletim = await json<Record<string, unknown>>(n.pedir('POST', '/newsletter/boletins', { assunto: 'Aviso de teste', texto: 'Texto.', confirmar: true, chave: 'chave-do-pedido-0004' }))
  assert.deepEqual([boletim.enviados, boletim.incertos, boletim.restantes, boletim.aConferir, boletim.status], [3, 1, 0, 1, 'enviando'])
  const boletins = await json<{ boletins: Record<string, unknown>[] }>(n.pedir('GET', '/newsletter/boletins'))
  assert.deepEqual([boletins.boletins[0]!.status, boletins.boletins[0]!.restantes, boletins.boletins[0]!.incertas], ['enviando', 0, 1])
  assert.deepEqual(boletins.boletins[0]!.semCerteza, [{ inscrito: duda, email: 'duda@exemplo.test' }])
  assert.deepEqual(reabrir(c.db, 'boletim:1', { agora: c.estado.agora, soFalhas: true }), { tipo: 'nada' })
  assert.deepEqual(reabrir(c.db, 'boletim:1', { agora: c.estado.agora }), { tipo: 'reaberta', entregas: 1, status: 'enviando', estavaFechada: false, restantes: 1, deFora: 0 })
  c.estado.incertos.clear()
  const fim = await json<Record<string, unknown>>(n.pedir('POST', '/newsletter/boletins/1/enviar', {}))
  assert.deepEqual([fim.enviados, fim.restantes, fim.aConferir, fim.status], [1, 0, 0, 'enviado'])
  assert.deepEqual(c.db.prepare(`SELECT status, enviados, falhas, enviado_em FROM boletins WHERE id = 1`).get(), { status: 'enviado', enviados: 4, falhas: 0, enviado_em: instante(c.estado.agora) })
})

test('remessa fechada pela versão anterior com entrega sem certeza aparece no painel, na edição e no boletim', async () => {
  const c = cenario()
  const [ana, bia] = [c.por('ana@exemplo.test'), c.por('bia@exemplo.test')] as [number, number]
  // Como a versão anterior deixava: edição e boletim dados como enviados, com uma entrega sem certeza cada.
  c.db.prepare(`INSERT INTO edicoes (edicao, assunto, html, markdown, status, enviados, falhas, gerada_em, enviada_em) VALUES ('2026-10', 'Edição 2026-10', '<p></p>', '', 'enviada', 1, 1, ?, ?)`).run(instante(INICIO), instante(INICIO))
  c.db.prepare(`INSERT INTO boletins (id, assunto, texto, status, enviados, falhas, criado_em, enviado_em) VALUES (1, 'Aviso antigo', 'Texto.', 'enviado', 1, 1, ?, ?)`).run(instante(INICIO), instante(INICIO))
  const entrega = c.db.prepare(`INSERT INTO entregas (remessa, inscrito_id, situacao, tentativas, em) VALUES (?, ?, ?, 1, ?)`)
  for (const remessa of ['edicao:2026-10', 'boletim:1']) {
    entrega.run(remessa, ana, 'enviado', instante(INICIO))
    entrega.run(remessa, bia, 'incerta', instante(INICIO))
  }
  const n = new Navegador(c.app)
  await n.entrar()
  const edicoes = await json<{ edicoes: Record<string, unknown>[] }>(n.pedir('GET', '/newsletter/edicoes'))
  assert.deepEqual([edicoes.edicoes[0]!.status, edicoes.edicoes[0]!.incertas, edicoes.edicoes[0]!.restantes], ['enviada', 1, undefined])
  const detalhe = await json<Record<string, unknown>>(n.pedir('GET', '/newsletter/edicoes/2026-10'))
  assert.deepEqual([detalhe.incertas, detalhe.semCerteza, detalhe.agendavel], [1, [{ inscrito: bia, email: 'bia@exemplo.test' }], false])
  const boletins = await json<{ boletins: Record<string, unknown>[] }>(n.pedir('GET', '/newsletter/boletins'))
  assert.deepEqual([boletins.boletins[0]!.status, boletins.boletins[0]!.restantes, boletins.boletins[0]!.incertas], ['enviado', 0, 1])
  assert.deepEqual(boletins.boletins[0]!.semCerteza, [{ inscrito: bia, email: 'bia@exemplo.test' }])
  // Registrado o que foi conferido, a remessa segue fechada e o aviso some.
  assert.equal(resolver(c.db, 'boletim:1', bia, 'enviado', c.estado.agora).tipo, 'resolvida')
  const depois = await json<{ boletins: Record<string, unknown>[] }>(n.pedir('GET', '/newsletter/boletins'))
  assert.deepEqual([depois.boletins[0]!.status, depois.boletins[0]!.incertas, depois.boletins[0]!.semCerteza], ['enviado', 0, []])
})

test('aprovar: só a edição do mês anterior, que é a que o envio das 14h manda; a mais antiga é recusada com o motivo', async () => {
  const c = cenario()
  c.por('ana@exemplo.test')
  porEdicao(c.db, '2026-10')
  porEdicao(c.db, '2026-11')
  const n = new Navegador(c.app)
  await n.entrar()
  const aprovar = (edicao: string) => n.pedir('POST', `/newsletter/edicoes/${edicao}/aprovar`, { confirmar: edicao })
  // INICIO é 21 de dezembro de 2026: a edição da vez é a de novembro.
  const antiga = await aprovar('2026-10')
  assert.equal(antiga.status, 409)
  assert.deepEqual(await antiga.json(), { erro: 'Só a edição do mês anterior (2026-11) sai no envio das 14h, e a 2026-10 não é ela. Para mandá-la, use "Enviar agora".' })
  assert.equal((c.db.prepare(`SELECT aprovada_em FROM edicoes WHERE edicao = '2026-10'`).get() as { aprovada_em: string | null }).aprovada_em, null)
  assert.equal((await aprovar('2026-11')).status, 200)
  const lista = await json<{ edicoes: { edicao: string; agendavel: boolean }[] }>(n.pedir('GET', '/newsletter/edicoes'))
  assert.deepEqual(lista.edicoes.map((e) => [e.edicao, e.agendavel]), [['2026-11', true], ['2026-10', false]])
  // O mês vira à meia-noite de Brasília, e janeiro olha para dezembro do ano anterior.
  assert.equal(edicaoDaVez(Date.parse('2027-01-01T02:59:59Z')), '2026-11')
  assert.equal(edicaoDaVez(Date.parse('2027-01-01T03:00:00Z')), '2026-12')
  assert.equal(edicaoDaVez(Date.parse('2027-02-10T12:00:00Z')), '2027-01')
})

test('chave de boletim já usada com outro assunto ou outro texto: 409, e nada é criado nem enviado', async () => {
  const c = cenario()
  c.por('ana@exemplo.test')
  const n = new Navegador(c.app)
  await n.entrar()
  const corpo = { assunto: 'Aviso de teste', texto: 'Texto.', confirmar: true, chave: 'chave-do-pedido-0006' }
  assert.equal((await n.pedir('POST', '/newsletter/boletins', corpo)).status, 201)
  for (const outro of [{ ...corpo, texto: 'Outro texto.' }, { ...corpo, assunto: 'Outro aviso' }]) {
    const r = await n.pedir('POST', '/newsletter/boletins', outro)
    assert.equal(r.status, 409)
    const dito = (await r.json()) as { erro: string; motivo: string }
    assert.equal(dito.motivo, 'chave-usada')
    assert.match(dito.erro, /já foi usada por um boletim com outro assunto ou outro texto, e nada foi enviado/)
  }
  // O mesmo texto com espaço a mais no fim é o mesmo pedido.
  const igual = await n.pedir('POST', '/newsletter/boletins', { ...corpo, texto: 'Texto.  \n' })
  assert.equal(igual.status, 200)
  assert.equal(((await igual.json()) as { repetido: boolean }).repetido, true)
  assert.equal(c.total('boletins'), 1)
  assert.equal(c.enviados.length, 1)
  assert.deepEqual(c.db.prepare(`SELECT assunto, texto FROM boletins`).get(), { assunto: 'Aviso de teste', texto: 'Texto.' })
})

test('resumo do painel: conta as confirmações que o provedor recusou hoje, no dia de Brasília', async () => {
  const c = cenario()
  const n = new Navegador(c.app)
  await n.entrar()
  const falhas = async () => (await json<{ confirmacoesFalhasHoje: number }>(n.pedir('GET', '/newsletter/resumo'))).confirmacoesFalhasHoje
  assert.equal(await falhas(), 0)
  const por = c.db.prepare('INSERT INTO limite_eventos (balde, em) VALUES (?, ?)')
  // INICIO são 9h de Brasília: duas de hoje, uma de ontem à noite, e um evento de outro balde.
  for (const em of [INICIO - 60_000, INICIO - 8 * 3_600_000, INICIO - 10 * 3_600_000]) por.run(BALDE_CONFIRMACAO_FALHOU, em)
  por.run('confirmacoes', INICIO)
  assert.equal(await falhas(), 2)

  // Pedidos de inscrição contra o teto do dia, na janela de 24 horas que fecha o formulário.
  const teto = cenario({ tetoDiario: 3 })
  const m = new Navegador(teto.app)
  await m.entrar()
  const pedidos = async () => { const r = await json<{ pedidosDeInscricao: number; tetoDeInscricao: number }>(m.pedir('GET', '/newsletter/resumo')); return [r.pedidosDeInscricao, r.tetoDeInscricao] }
  assert.deepEqual(await pedidos(), [0, 3])
  const evento = teto.db.prepare('INSERT INTO limite_eventos (balde, em) VALUES (?, ?)')
  // Dois de hoje, um de 23 horas atrás (ainda conta) e um de 25 horas atrás (não conta mais).
  for (const em of [INICIO, INICIO - 60_000, INICIO - 23 * 3_600_000, INICIO - 25 * 3_600_000]) evento.run('confirmacoes', em)
  assert.deepEqual(await pedidos(), [3, 3])
})

test('um envio por vez entre o painel e o comando agendado: com a trava do banco tomada, o painel responde 409 e nada sai', async () => {
  const c = cenario()
  c.por('ana@exemplo.test')
  porEdicao(c.db, '2026-11')
  const n = new Navegador(c.app)
  await n.entrar()
  // O comando agendado está no meio de um lote: a trava é dele.
  let soltar!: () => void
  const agendado = comTravaDeEnvio(c.db, () => new Promise<void>((ok) => { soltar = ok }))
  for (const [caminho, corpo] of [
    ['/edicoes/2026-11/enviar', { confirmar: '2026-11' }],
    ['/boletins', { assunto: 'Aviso de teste', texto: 'Texto.', confirmar: true, chave: 'chave-do-pedido-0005' }],
  ] as const) {
    const r = await n.pedir('POST', `/newsletter${caminho}`, corpo)
    assert.equal(r.status, 409)
    assert.deepEqual(await r.json(), { erro: 'Já há um envio em andamento. Espere ele terminar.' })
  }
  assert.equal(c.enviados.length, 0)
  assert.equal(c.total('boletins'), 0)
  assert.equal((c.db.prepare(`SELECT status FROM edicoes WHERE edicao = '2026-11'`).get() as { status: string }).status, 'previa')
  soltar()
  await agendado
  const depois = await json<{ enviados: number; status: string }>(n.pedir('POST', '/newsletter/edicoes/2026-11/enviar', { confirmar: '2026-11' }))
  assert.deepEqual([depois.enviados, depois.status], [1, 'enviada'])
})

test('edição e boletim não viram enviados sem ninguém ter recebido', async () => {
  const c = cenario()
  c.por('ana@exemplo.test')
  c.por('bia@exemplo.test')
  porEdicao(c.db, '2026-11')
  c.estado.recusar = new Set(['ana@exemplo.test', 'bia@exemplo.test'])
  const n = new Navegador(c.app)
  await n.entrar()
  const lote = (caminho: string, corpo: unknown) => json<{ status: string; restantes: number; falhas: number; enviados: number }>(n.pedir('POST', `/newsletter${caminho}`, corpo))
  const edicao = { confirmar: '2026-11' }
  await lote('/edicoes/2026-11/enviar', edicao)
  await lote('/edicoes/2026-11/enviar', edicao)
  assert.deepEqual(await lote('/edicoes/2026-11/enviar', edicao), { ok: true, enviados: 0, falhas: 2, incertos: 0, restantes: 0, saldoDoDia: 24, interrompido: false, aConferir: 0, status: 'enviando' })
  assert.deepEqual(c.db.prepare(`SELECT status, enviados, falhas, enviada_em FROM edicoes WHERE edicao = '2026-11'`).get(), { status: 'enviando', enviados: 0, falhas: 2, enviada_em: null })

  await lote('/boletins', { assunto: 'Aviso de teste', texto: 'Texto.', confirmar: true, chave: 'chave-do-pedido-0003' })
  await lote('/boletins/1/enviar', {})
  assert.deepEqual(await lote('/boletins/1/enviar', {}), { ok: true, boletim: 1, enviados: 0, falhas: 2, incertos: 0, restantes: 0, saldoDoDia: 18, interrompido: false, aConferir: 0, status: 'enviando' })
  assert.deepEqual(c.db.prepare(`SELECT status, enviados, falhas, enviado_em FROM boletins WHERE id = 1`).get(), { status: 'enviando', enviados: 0, falhas: 2, enviado_em: null })
  assert.equal(c.enviados.length, 0)
})
