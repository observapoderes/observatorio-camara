import {
  browserSupportsWebAuthn, sendSignal, startAuthentication, startRegistration, WebAuthnError,
  type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON,
} from '@simplewebauthn/browser'
import { pedir, SEM_API, type Entrada, type ListaDePasskeys, type Passkey, type Resposta } from './admin'
import { DOMINIO } from './config'

/**
 * As duas cerimônias de passkey do painel: entrar e cadastrar. O desafio vem da API e a resposta do aparelho volta
 * para ela; o navegador não decide nada.
 */

/** Só a presença da API do navegador. O que faltar no aparelho, o próprio navegador diz na hora de usar. */
export const navegadorTemPasskey = (): boolean => browserSupportsWebAuthn()

const falha = (erro: string): Resposta<never> => ({ ok: false, status: 0, erro, confirmar: false, motivo: null })

/** Os navegadores usam o mesmo erro para cancelamento e tempo esgotado. */
function explicar(err: unknown, acao: 'entrada' | 'cadastro'): string {
  const nome = err instanceof Error ? err.name : ''
  const codigo = err instanceof WebAuthnError ? err.code : ''
  if (codigo === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED' || nome === 'InvalidStateError') return 'Este aparelho já tem uma passkey deste painel.'
  if (nome === 'NotAllowedError' || nome === 'AbortError') {
    return acao === 'entrada'
      ? 'A confirmação foi cancelada ou o tempo acabou. Tente de novo ou entre com a senha.'
      : 'O cadastro foi cancelado ou o tempo acabou. Nada foi gravado.'
  }
  if (nome === 'SecurityError') return `A passkey só funciona no endereço principal do site, ${DOMINIO}.`
  if (nome === 'NotSupportedError' || nome === 'ConstraintError') return 'Este aparelho não consegue criar passkey com digital, rosto ou PIN.'
  if (err instanceof TypeError) return SEM_API
  return acao === 'entrada' ? 'Não foi possível usar a passkey. Tente de novo ou entre com a senha.' : 'Não foi possível criar a passkey neste aparelho.'
}

const SEM_SUPORTE = 'Este navegador não tem passkey. Entre com a senha.'

export async function entrarComPasskey(): Promise<Resposta<Entrada>> {
  if (!navegadorTemPasskey()) return falha(SEM_SUPORTE)
  const o = await pedir<PublicKeyCredentialRequestOptionsJSON>('/entrada/opcoes', { metodo: 'POST' })
  if (!o.ok) return o
  let resposta
  try {
    resposta = await startAuthentication({ optionsJSON: o.dados })
  } catch (err) {
    return falha(explicar(err, 'entrada'))
  }
  return pedir<Entrada>('/entrada', { corpo: resposta })
}

export async function cadastrarPasskey(apelido: string): Promise<Resposta<Passkey>> {
  if (!navegadorTemPasskey()) return falha('Este navegador não tem passkey.')
  const o = await pedir<PublicKeyCredentialCreationOptionsJSON>('/cadastro/opcoes', { metodo: 'POST' })
  if (!o.ok) return o
  let resposta
  try {
    resposta = await startRegistration({ optionsJSON: o.dados })
  } catch (err) {
    return falha(explicar(err, 'cadastro'))
  }
  return pedir<Passkey>('/cadastro', { corpo: { resposta, apelido } })
}

/** Conta ao gerenciador de senhas quais passkeys ainda valem. Nem todo navegador tem isso; a remoção já valeu no servidor. */
export async function avisarGerenciador(lista: ListaDePasskeys): Promise<void> {
  await sendSignal({
    signalName: 'allAcceptedCredentials', rpID: lista.rpId, userID: lista.conta, allAcceptedCredentialIDs: lista.passkeys.map((p) => p.id),
  }).catch(() => undefined)
}
