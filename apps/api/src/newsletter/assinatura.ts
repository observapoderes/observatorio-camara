/**
 * Tokens e HMAC-SHA256 da newsletter: o link de veto da edição e o pseudônimo de rede e de e-mail usado nos limites.
 * O segredo vem de arquivo (NEWSLETTER_SEGREDO_ARQUIVO) e nunca vai a banco, registro nem resposta.
 */
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const hmac = (segredo: string, texto: string): string => createHmac('sha256', segredo).update(texto, 'utf8').digest('hex')

/** O formato que o sistema gera. Outro valor nem chega ao banco. */
export const TOKEN = /^[0-9a-f]{48}$/
/** Identificador da edição: o mês de que ela trata, AAAA-MM. */
export const EDICAO = /^\d{4}-(?:0[1-9]|1[0-2])$/
const ASSINATURA = /^[0-9a-f]{64}$/

/** 192 bits de acaso: o link de confirmação e o de cancelamento. */
export const novoToken = (): string => randomBytes(24).toString('hex')

/** Identificador estável do balde de limite. Sem o segredo, não volta ao IP nem ao e-mail. */
export const pseudonimo = (segredo: string, valor: string): string => hmac(segredo, `newsletter-limite:${valor}`).slice(0, 32)

export const assinarVeto = (segredo: string, edicao: string): string => hmac(segredo, `newsletter-veto:${edicao}`)

/** Comparação em tempo constante. */
export function verificarVeto(segredo: string, edicao: string, assinatura: string): boolean {
  if (!EDICAO.test(edicao) || !ASSINATURA.test(assinatura)) return false
  return timingSafeEqual(Buffer.from(assinarVeto(segredo, edicao), 'hex'), Buffer.from(assinatura, 'hex'))
}
