/**
 * Rotas do painel de administração, montadas em /api/admin.
 *
 * Todo pedido precisa trazer o Origin do site: o cookie da sessão viaja sozinho, e é a origem que prova que o pedido
 * nasceu no painel. Sem a senha configurada ou sem o banco, tudo aqui responde 503.
 *
 *   GET    /estado                 sessão deste navegador e se há passkey
 *   POST   /entrada/senha          { senha }: abre a sessão
 *   POST   /entrada/opcoes         desafio para entrar com passkey
 *   POST   /entrada                resposta do aparelho: abre a sessão
 *   POST   /sair                   encerra a sessão no servidor
 *   POST   /cadastro/opcoes        desafio para cadastrar passkey (sessão com menos de 10 minutos)
 *   POST   /cadastro               { resposta, apelido }
 *   GET    /passkeys               lista, sem a chave
 *   PATCH  /passkeys/:id           { apelido }
 *   DELETE /passkeys/:id           remove e encerra as sessões abertas por ela (sessão com menos de 10 minutos)
 *   ...    /newsletter/*           painel da newsletter (newsletter/painel.ts)
 */
import { randomBytes } from 'node:crypto'
import { Hono, type Context } from 'hono'
import { createMiddleware } from 'hono/factory'
import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from '@simplewebauthn/server'
import { isoBase64URL } from '@simplewebauthn/server/helpers'
import { criarLimitePorJanela, redeDoIp } from '../api/limite'
import { CONFIG } from '../config'
import { instante, type BancoNewsletter } from '../newsletter/banco'
import type { Transporte } from '../newsletter/envio'
import { emailDeAviso, remetente } from '../newsletter/email'
import { painelDaNewsletter, type ModoDeEnvio } from '../newsletter/painel'
import { ENVIOS_POR_DIA_PADRAO } from '../newsletter/remessa'
import {
  ID_CONTA, MAX_PASSKEYS, NOME_CONTA, RECENTE_MS,
  abrirSessao, acharPasskey, apelidoPadrao, consumirDesafio, encerrarSessao, entradaBloqueada, guardarDesafio, haPasskey,
  limparApelido, listarPasskeys, descontarTentativaDeEntrada, registrarTentativaDeEntrada, senhaConfere, sessaoDoPedido, type PasskeyGuardada, type Sessao,
} from './acesso'

export interface ContextoAdmin {
  /** Segredo dos pseudônimos (o da newsletter): chave do limite de tentativas de entrada. */
  segredo?: string | null
  /** Banco da newsletter: é nele que ficam passkeys, sessões e desafios. */
  db: BancoNewsletter | null
  /** Senha do painel, lida de arquivo. Sem ela, o painel inteiro responde 503. */
  senha: string | null
  rpID: string
  /** Origens exatas de onde o painel pode ser usado. */
  origens: string[]
  enviar: Transporte | null
  inscricaoLigada: boolean
  /** Teto diário de pedidos de inscrição, para o resumo do painel. */
  tetoDiario?: number
  /** E-mails de edição e boletim que podem sair em 24 horas. */
  enviosPorDia?: number
  /** Intervalo entre dois envios do mesmo lote. */
  pausaMs?: number
  /** Modo do envio agendado da edição: o painel mostra o botão de aprovar no modo manual. */
  envio?: ModoDeEnvio
  /** Endereço que recebe o aviso de passkey cadastrada ou removida. Sem ele, o aviso fica só no registro. */
  adminEmail?: string | null
  agora?: () => number
}

/** Mudança nas passkeys: vai ao registro e, com endereço e envio configurados, ao administrador. A falha do e-mail não desfaz a mudança. */
async function avisarPasskey(a: ContextoAdmin, acao: 'cadastrada' | 'removida', apelido: string, agora: number): Promise<void> {
  console.log(`[admin] passkey ${acao}`)
  if (!a.adminEmail || !a.enviar) return
  const email = emailDeAviso(
    `Passkey ${acao} no painel do ${CONFIG.nome}`,
    `A passkey "${apelido}" foi ${acao} no painel do ${CONFIG.nome}.\n\nSe não foi você, troque a senha do painel e remova as passkeys que não reconhece em ${a.origens[0] ?? CONFIG.siteUrl}/admin/acesso/.`,
  )
  const entrega = await a.enviar({
    ...email, de: remetente('noreply'), para: a.adminEmail, resposta: CONFIG.emailResposta, tipo: 'aviso', idempotencia: `admin-passkey-${acao}-${agora}`,
  }).catch(() => ({ ok: false as const }))
  if (!entrega.ok) console.error('[admin] o aviso de passkey não foi enviado')
}

type Variaveis = { sessao: Sessao }
type Ctx = Context<{ Variables: Variaveis }>

const iso = (ms: number | null): string | null => (ms === null ? null : instante(ms))
const paraTela = (p: PasskeyGuardada) => ({
  id: p.id, apelido: p.apelido, criadaEm: iso(p.criada_em), usadaEm: iso(p.usada_em), sincronizada: p.sincronizada === 1,
})
function transportesDe(p: PasskeyGuardada): AuthenticatorTransport[] {
  try {
    const t: unknown = JSON.parse(p.transportes)
    return Array.isArray(t) ? (t.filter((x) => typeof x === 'string') as AuthenticatorTransport[]) : []
  } catch {
    return []
  }
}
type AuthenticatorTransport = NonNullable<NonNullable<Parameters<typeof generateRegistrationOptions>[0]['excludeCredentials']>[number]['transports']>[number]

/** Só o motivo, nunca o corpo da resposta do aparelho. */
function motivo(err: unknown): string {
  const m = err instanceof Error ? err.message : ''
  if (/counter/i.test(m)) return 'contador não avançou (possível cópia da passkey)'
  if (/origin/i.test(m)) return 'origem inesperada'
  if (/challenge/i.test(m)) return 'desafio diferente'
  if (/RP ID/i.test(m)) return 'domínio inesperado'
  if (/user verif|user presen/i.test(m)) return 'pessoa não confirmada no aparelho'
  return 'resposta inválida'
}

export function rotasDoPainel(a: ContextoAdmin | undefined) {
  const app = new Hono<{ Variables: Variaveis }>()
  if (!a?.db || !a.senha) {
    app.all('*', (c) => c.json({ erro: 'O painel não está ligado neste servidor.' }, 503))
    return app
  }
  const { db, senha, rpID, origens } = a
  const agora = () => a.agora?.() ?? Date.now()
  const redeDe = (c: Ctx) => redeDoIp(c.req.header('cf-connecting-ip') ?? 'local')
  /** Chave dos pseudônimos do bloqueio: o segredo da newsletter. Sem ele, uma chave que vale enquanto o processo viver. */
  const chaveDoBloqueio = a.segredo || randomBytes(32).toString('hex')
  const bloqueada = (c: Ctx) => entradaBloqueada(db, chaveDoBloqueio, redeDe(c), agora())
  /** A tentativa é contada antes de o corpo ser lido: pedidos simultâneos da mesma rede não passam do limite. A que dá certo é descontada. */
  const tentar = (c: Ctx) => registrarTentativaDeEntrada(db, chaveDoBloqueio, redeDe(c), agora())
  const respostaBloqueio = (c: Ctx) => c.json({ erro: 'Muitas tentativas. Tente de novo em 15 minutos.' }, 429, { 'Retry-After': '900' })
  /** Pedir desafio não exige senha: limita quantos cada rede cria por minuto. */
  const permitirDesafio = criarLimitePorJanela(20, 60_000)

  app.use('*', async (c, next) => {
    const origem = c.req.header('Origin')
    if (origem === undefined || !origens.includes(origem)) return c.json({ erro: 'Origem não permitida.' }, 403)
    await next()
  })

  const exigirSessao = createMiddleware<{ Variables: Variaveis }>(async (c, next) => {
    const s = sessaoDoPedido(c, db, agora())
    if (!s) return c.json({ erro: 'Entre no painel para continuar.' }, 401)
    c.set('sessao', s)
    await next()
  })
  /** Use depois de `exigirSessao`. Quem entrou há mais de 10 minutos entra de novo, por senha ou passkey. */
  const exigirRecente = createMiddleware<{ Variables: Variaveis }>(async (c, next) => {
    if (agora() - c.get('sessao').criadaEm >= RECENTE_MS) {
      return c.json({ erro: 'Confirme de novo que é você para fazer esta mudança.', confirmar: true }, 403)
    }
    await next()
  })

  // Estado, entrada e saída

  app.get('/estado', (c) => {
    const s = sessaoDoPedido(c, db, agora())
    return c.json({
      autenticado: s !== null,
      meio: s ? (s.passkeyId ? 'passkey' : 'senha') : null,
      venceEm: iso(s?.venceEm ?? null),
      temPasskey: haPasskey(db),
    })
  })

  app.post('/entrada/senha', async (c) => {
    if (bloqueada(c)) return respostaBloqueio(c)
    const tentativa = tentar(c)
    const corpo = await c.req.json<{ senha?: unknown }>().catch(() => null)
    const dada = typeof corpo?.senha === 'string' ? corpo.senha : ''
    if (!senhaConfere(dada, senha)) {
      console.warn('[admin] entrada por senha recusada')
      return c.json({ erro: 'Senha incorreta.' }, 401)
    }
    descontarTentativaDeEntrada(db, tentativa)
    return c.json({ ok: true, venceEm: iso(abrirSessao(c, db, null, agora())) })
  })

  app.post('/entrada/opcoes', async (c) => {
    if (bloqueada(c) || !permitirDesafio(redeDe(c))) return respostaBloqueio(c)
    if (!haPasskey(db)) return c.json({ erro: 'Não há passkey cadastrada. Entre com a senha.' }, 404)
    // Lista de credenciais vazia de propósito: o aparelho mostra as que tem para este site.
    const opcoes = await generateAuthenticationOptions({ rpID, userVerification: 'required' })
    guardarDesafio(c, db, 'entrada', opcoes.challenge, '', agora())
    return c.json(opcoes)
  })

  app.post('/entrada', async (c) => {
    if (bloqueada(c)) return respostaBloqueio(c)
    const tentativa = tentar(c)
    const recusar = (porque: string) => {
      console.warn(`[admin] entrada por passkey recusada: ${porque}`)
      return c.json({ erro: 'A passkey não foi aceita. Tente de novo ou entre com a senha.' }, 401)
    }
    const resposta = await c.req.json<AuthenticationResponseJSON>().catch(() => null)
    const desafio = consumirDesafio(c, db, 'entrada', '', agora())
    if (!desafio) return recusar('desafio vencido, repetido ou de outro pedido')
    const guardada = typeof resposta?.id === 'string' ? acharPasskey(db, resposta.id) : null
    if (!resposta || !guardada) return recusar('passkey desconhecida')
    try {
      const conta = resposta.response?.userHandle
      if (conta && conta !== isoBase64URL.fromBuffer(ID_CONTA)) return recusar('passkey de outra conta')
      const r = await verifyAuthenticationResponse({
        response: resposta,
        expectedChallenge: desafio,
        expectedOrigin: origens,
        expectedRPID: rpID,
        requireUserVerification: true,
        credential: { id: guardada.id, publicKey: new Uint8Array(isoBase64URL.toBuffer(guardada.chave_publica)), counter: guardada.contador },
      })
      if (!r.verified) return recusar('assinatura não confere')
      // O contador só avança se ninguém o mudou desde a leitura: dois pedidos com a mesma resposta não valem os dois.
      const gravou = db.prepare(`UPDATE admin_passkeys SET contador = ?, sincronizada = ?, usada_em = ? WHERE id = ? AND contador = ?`)
        .run(r.authenticationInfo.newCounter, r.authenticationInfo.credentialBackedUp ? 1 : 0, agora(), guardada.id, guardada.contador)
      if (gravou.changes !== 1) return recusar('contador mudou durante a conferência')
    } catch (err) {
      return recusar(motivo(err))
    }
    descontarTentativaDeEntrada(db, tentativa)
    return c.json({ ok: true, venceEm: iso(abrirSessao(c, db, guardada.id, agora())) })
  })

  app.post('/sair', (c) => {
    encerrarSessao(c, db)
    return c.json({ ok: true })
  })

  // Cadastro e cuidado das passkeys, só para quem já entrou

  app.post('/cadastro/opcoes', exigirSessao, exigirRecente, async (c) => {
    const existentes = listarPasskeys(db)
    if (existentes.length >= MAX_PASSKEYS) return c.json({ erro: `O limite é de ${MAX_PASSKEYS} passkeys. Remova uma antes de cadastrar outra.` }, 409)
    const opcoes = await generateRegistrationOptions({
      rpName: CONFIG.nome,
      rpID,
      userID: ID_CONTA,
      userName: NOME_CONTA,
      userDisplayName: NOME_CONTA,
      attestationType: 'none',
      excludeCredentials: existentes.map((p) => ({ id: p.id, transports: transportesDe(p) })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    })
    guardarDesafio(c, db, 'cadastro', opcoes.challenge, c.get('sessao').tokenHash, agora())
    return c.json(opcoes)
  })

  app.post('/cadastro', exigirSessao, exigirRecente, async (c) => {
    const corpo = await c.req.json<{ resposta?: RegistrationResponseJSON; apelido?: unknown }>().catch(() => null)
    const recusar = (porque: string, erro = 'O cadastro não foi aceito. Tente de novo.') => {
      console.warn(`[admin] cadastro de passkey recusado: ${porque}`)
      return c.json({ erro }, 400)
    }
    const desafio = consumirDesafio(c, db, 'cadastro', c.get('sessao').tokenHash, agora())
    if (!desafio) return recusar('desafio vencido, repetido ou de outro pedido', 'O pedido de cadastro venceu ou já foi usado. Comece de novo.')
    if (!corpo?.resposta) return recusar('corpo sem resposta')
    let info
    try {
      const r = await verifyRegistrationResponse({
        response: corpo.resposta,
        expectedChallenge: desafio,
        expectedOrigin: origens,
        expectedRPID: rpID,
        requireUserVerification: true,
      })
      if (!r.verified || !r.registrationInfo) return recusar('resposta não confere')
      info = r.registrationInfo
    } catch (err) {
      return recusar(motivo(err))
    }
    const { credential, credentialDeviceType, credentialBackedUp } = info
    const nova: PasskeyGuardada = {
      id: credential.id,
      chave_publica: isoBase64URL.fromBuffer(new Uint8Array(credential.publicKey)),
      contador: credential.counter,
      transportes: JSON.stringify(credential.transports ?? []),
      sincronizavel: credentialDeviceType === 'multiDevice' ? 1 : 0,
      sincronizada: credentialBackedUp ? 1 : 0,
      apelido: limparApelido(corpo.apelido) || apelidoPadrao(agora()),
      criada_em: agora(),
      usada_em: null,
    }
    const gravou = db.prepare(
      `INSERT INTO admin_passkeys (id, chave_publica, contador, transportes, sincronizavel, sincronizada, apelido, criada_em)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
    ).run(nova.id, nova.chave_publica, nova.contador, nova.transportes, nova.sincronizavel, nova.sincronizada, nova.apelido, nova.criada_em)
    if (gravou.changes !== 1) return c.json({ erro: 'Esta passkey já está cadastrada.' }, 409)
    await avisarPasskey(a, 'cadastrada', nova.apelido, agora())
    return c.json(paraTela(nova), 201)
  })

  app.get('/passkeys', exigirSessao, (c) => c.json({
    passkeys: listarPasskeys(db).map(paraTela),
    // Para o navegador avisar o gerenciador de senhas de quais passkeys ainda valem.
    rpId: rpID,
    conta: isoBase64URL.fromBuffer(ID_CONTA),
  }))

  app.patch('/passkeys/:id', exigirSessao, async (c) => {
    const corpo = await c.req.json<{ apelido?: unknown }>().catch(() => null)
    const apelido = limparApelido(corpo?.apelido)
    if (!apelido) return c.json({ erro: 'Escreva um apelido.' }, 400)
    if (db.prepare(`UPDATE admin_passkeys SET apelido = ? WHERE id = ?`).run(apelido, c.req.param('id')).changes !== 1) {
      return c.json({ erro: 'Passkey não encontrada.' }, 404)
    }
    return c.json({ ok: true, apelido })
  })

  /** Remover também encerra as sessões abertas por ela em outros aparelhos. A senha continua valendo. */
  app.delete('/passkeys/:id', exigirSessao, exigirRecente, async (c) => {
    const id = c.req.param('id')
    const passkey = acharPasskey(db, id)
    if (!passkey) return c.json({ erro: 'Passkey não encontrada.' }, 404)
    db.transaction(() => {
      db.prepare(`DELETE FROM admin_passkeys WHERE id = ?`).run(id)
      db.prepare(`DELETE FROM admin_sessoes WHERE passkey_id = ? AND token_hash <> ?`).run(id, c.get('sessao').tokenHash)
    })()
    await avisarPasskey(a, 'removida', passkey.apelido, agora())
    return c.json({ ok: true, restantes: listarPasskeys(db).length })
  })

  // Painel da newsletter

  app.use('/newsletter/*', exigirSessao)
  app.route('/newsletter', painelDaNewsletter({
    db, enviar: a.enviar, ligada: a.inscricaoLigada, enviosPorDia: a.enviosPorDia ?? ENVIOS_POR_DIA_PADRAO, envio: a.envio, tetoDiario: a.tetoDiario, pausaMs: a.pausaMs, agora,
  }))

  return app
}
