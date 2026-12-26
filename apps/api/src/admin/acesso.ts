/**
 * Entrada no painel de administração: configuração, sessão, desafio e passkeys guardadas.
 *
 * Valem dois meios, e os dois abrem a mesma sessão no servidor:
 *  - a senha, lida de um arquivo que só o dono do serviço lê e comparada em tempo constante;
 *  - uma passkey (WebAuthn), cadastrada por quem já entrou.
 * O navegador guarda só um cookie que o código da página não lê. O banco guarda o resumo do token, nunca o token.
 * Dez erros de senha ou de passkey em 15 minutos fecham a entrada para aquela rede.
 *
 * Nada do que chega do navegador define RP ID, origem ou conta: os dois primeiros vêm da configuração e a conta é uma só.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import type { Context } from 'hono'
import { getCookie, setCookie } from 'hono/cookie'
import { CONFIG, SITE_OFICIAL } from '../config'
import { pseudonimo } from '../newsletter/assinatura'
import type { BancoNewsletter } from '../newsletter/banco'
import { contarEventos, desfazerEvento, registrarEvento } from '../newsletter/limite'

export const SESSAO_MS = 12 * 3_600_000
export const DESAFIO_MS = 5 * 60_000
/** Cadastrar e remover passkey pedem entrada feita há pouco. */
export const RECENTE_MS = 10 * 60_000
export const MAX_PASSKEYS = 20
export const MAX_FALHAS = 10
export const JANELA_DAS_FALHAS_MS = 15 * 60_000

/** O prefixo __Host- prende o cookie ao endereço da API: sem domínio, só por HTTPS e no caminho raiz. */
export const COOKIE_SESSAO = '__Host-painel'
export const COOKIE_DESAFIO = '__Host-desafio'
const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/

/** Nome que aparece no gerenciador de senhas. Não identifica pessoa nem máquina. */
export const NOME_CONTA = `Painel do ${CONFIG.nome}`
/** Identificador opaco da única conta do painel. Não mude: os aparelhos agrupam as passkeys por ele. */
export const ID_CONTA = new Uint8Array(new TextEncoder().encode('observacamara-painel-1'))

// Configuração

const HTTPS = /^https:\/\/[a-z0-9.-]+(:\d+)?$/
const LOCAL = /^http:\/\/localhost(:\d+)?$/

export interface AmbientePasskey { ENVIRONMENT?: string; PASSKEY_RP_ID?: string; PASSKEY_ORIGENS?: string }

/**
 * RP ID e origens exatas do painel. Sem as variáveis, valem o endereço do site e o domínio dele.
 * `localhost` só entra quando ENVIRONMENT existe e não é production. Origem fora do RP ID é descartada.
 */
export function configPasskey(env: AmbientePasskey, site: string = CONFIG.siteUrl): { rpID: string; origens: string[] } {
  const desenvolvimento = Boolean(env.ENVIRONMENT) && env.ENVIRONMENT !== 'production'
  const aceita = (o: string) => HTTPS.test(o) || (desenvolvimento && LOCAL.test(o))
  const pedidas = (env.PASSKEY_ORIGENS ?? '').split(',').map((o) => o.trim().replace(/\/+$/, '')).filter(aceita)
  const lista = pedidas.length > 0 ? pedidas : [aceita(site) ? site : SITE_OFICIAL]
  const rp = (env.PASSKEY_RP_ID ?? '').trim().toLowerCase()
  const rpID = /^[a-z0-9.-]+$/.test(rp) && (rp !== 'localhost' || desenvolvimento) ? rp : new URL(lista[0]!).hostname
  const dentro = lista.filter((o) => { const h = new URL(o).hostname; return h === rpID || h.endsWith(`.${rpID}`) })
  if (dentro.length > 0) return { rpID, origens: dentro }
  return { rpID: new URL(lista[0]!).hostname, origens: [lista[0]!] }
}

// Senha e bloqueio

const resumo = (s: string): Buffer => createHash('sha256').update(s).digest()

/** Compara os resumos: o tempo não revela nem o tamanho da senha. */
export function senhaConfere(dada: string, guardada: string): boolean {
  return guardada !== '' && timingSafeEqual(resumo(dada), resumo(guardada))
}

/** `chave` é o segredo dos pseudônimos, o da newsletter. A senha do painel não é chave de mais nada. */
const baldeDasFalhas = (chave: string, rede: string): string => `admin-falha:${pseudonimo(chave, `admin:${rede}`)}`

/** A rede errou demais? Senha e passkey somam na mesma conta. */
export function entradaBloqueada(db: BancoNewsletter, chave: string, rede: string, agora: number): boolean {
  return contarEventos(db, baldeDasFalhas(chave, rede), JANELA_DAS_FALHAS_MS, agora) >= MAX_FALHAS
}

/** Conta uma tentativa de entrada e devolve o número dela, para descontar se a entrada der certo. */
export function registrarTentativaDeEntrada(db: BancoNewsletter, chave: string, rede: string, agora: number): number {
  return registrarEvento(db, baldeDasFalhas(chave, rede), agora)
}

export function descontarTentativaDeEntrada(db: BancoNewsletter, tentativa: number): void {
  desfazerEvento(db, tentativa)
}

// Cookies e tokens

const novoToken = (): string => randomBytes(32).toString('base64url')
const resumoHex = (s: string): string => resumo(s).toString('hex')

function gravarCookie(c: Context, nome: string, valor: string, maxAge: number): void {
  setCookie(c, nome, valor, { path: '/', secure: true, httpOnly: true, sameSite: 'Strict', maxAge })
}

function lerToken(c: Context, nome: string): string | null {
  const v = getCookie(c, nome)
  return v && FORMATO_TOKEN.test(v) ? v : null
}

// Sessão

export interface Sessao {
  tokenHash: string
  /** Nulo quando a entrada foi por senha. */
  passkeyId: string | null
  criadaEm: number
  venceEm: number
}

/** Sessão válida do cookie, ou null. Vencida, encerrada ou desconhecida não entra. */
export function sessaoDoPedido(c: Context, db: BancoNewsletter, agora: number): Sessao | null {
  const token = lerToken(c, COOKIE_SESSAO)
  if (!token) return null
  const tokenHash = resumoHex(token)
  const s = db.prepare(`SELECT passkey_id, criada_em, vence_em FROM admin_sessoes WHERE token_hash = ? AND vence_em > ?`)
    .get(tokenHash, agora) as { passkey_id: string | null; criada_em: number; vence_em: number } | undefined
  return s ? { tokenHash, passkeyId: s.passkey_id, criadaEm: s.criada_em, venceEm: s.vence_em } : null
}

/** Abre uma sessão nova (a anterior deste navegador é encerrada) e apaga as vencidas. Devolve quando ela vence. */
export function abrirSessao(c: Context, db: BancoNewsletter, passkeyId: string | null, agora: number): number {
  // A sessão anterior sai do banco; o cookie novo substitui o antigo, e a resposta leva um só Set-Cookie.
  const anterior = lerToken(c, COOKIE_SESSAO)
  if (anterior) db.prepare(`DELETE FROM admin_sessoes WHERE token_hash = ?`).run(resumoHex(anterior))
  const venceEm = agora + SESSAO_MS
  const token = novoToken()
  db.prepare(`DELETE FROM admin_sessoes WHERE vence_em <= ?`).run(agora)
  db.prepare(`INSERT INTO admin_sessoes (token_hash, passkey_id, criada_em, vence_em) VALUES (?, ?, ?, ?)`).run(resumoHex(token), passkeyId, agora, venceEm)
  gravarCookie(c, COOKIE_SESSAO, token, SESSAO_MS / 1000)
  return venceEm
}

/** Saída: apaga a sessão no servidor e o cookie. */
export function encerrarSessao(c: Context, db: BancoNewsletter): void {
  const token = lerToken(c, COOKIE_SESSAO)
  if (token) db.prepare(`DELETE FROM admin_sessoes WHERE token_hash = ?`).run(resumoHex(token))
  gravarCookie(c, COOKIE_SESSAO, '', 0)
}

// Desafio

export type TipoDesafio = 'cadastro' | 'entrada'

/** Guarda o desafio e prende-o a este navegador por um cookie próprio. `vinculo` amarra o cadastro à sessão de quem pediu. */
export function guardarDesafio(c: Context, db: BancoNewsletter, tipo: TipoDesafio, desafio: string, vinculo: string, agora: number): void {
  const id = novoToken()
  db.prepare(`DELETE FROM admin_desafios WHERE vence_em <= ?`).run(agora)
  db.prepare(`INSERT INTO admin_desafios (id_hash, tipo, vinculo, desafio, vence_em) VALUES (?, ?, ?, ?, ?)`).run(resumoHex(id), tipo, vinculo, desafio, agora + DESAFIO_MS)
  gravarCookie(c, COOKIE_DESAFIO, id, DESAFIO_MS / 1000)
}

/** Lê e apaga na mesma instrução: o desafio não serve duas vezes, nem quando a conferência falha. */
export function consumirDesafio(c: Context, db: BancoNewsletter, tipo: TipoDesafio, vinculo: string, agora: number): string | null {
  const id = lerToken(c, COOKIE_DESAFIO)
  if (!id) return null
  gravarCookie(c, COOKIE_DESAFIO, '', 0)
  const d = db.prepare(`DELETE FROM admin_desafios WHERE id_hash = ? RETURNING tipo, vinculo, desafio, vence_em`)
    .get(resumoHex(id)) as { tipo: string; vinculo: string; desafio: string; vence_em: number } | undefined
  if (!d || d.tipo !== tipo || d.vinculo !== vinculo || d.vence_em <= agora) return null
  return d.desafio
}

// Passkeys

export interface PasskeyGuardada {
  id: string
  chave_publica: string
  contador: number
  transportes: string
  sincronizavel: number
  sincronizada: number
  apelido: string
  criada_em: number
  usada_em: number | null
}

export function listarPasskeys(db: BancoNewsletter): PasskeyGuardada[] {
  return db.prepare(`SELECT * FROM admin_passkeys ORDER BY criada_em, id`).all() as PasskeyGuardada[]
}

export function acharPasskey(db: BancoNewsletter, id: string): PasskeyGuardada | null {
  return (db.prepare(`SELECT * FROM admin_passkeys WHERE id = ?`).get(id) as PasskeyGuardada | undefined) ?? null
}

export const haPasskey = (db: BancoNewsletter): boolean => db.prepare(`SELECT 1 FROM admin_passkeys LIMIT 1`).get() !== undefined

/** Apelido digitado, sem caractere de controle e com até 60 letras. */
export function limparApelido(v: unknown): string {
  return typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 60) : ''
}

/** Apelido padrão: só a data. Nome de pessoa ou de aparelho nunca é sugerido. */
export function apelidoPadrao(agora: number): string {
  const data = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(agora))
  return `Passkey de ${data}`
}
