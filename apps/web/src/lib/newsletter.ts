import { API_URL } from './config'

export const CAMINHO_NEWSLETTER = '/newsletter/'
/** Rota da API que recebe o pedido de inscrição. */
export const ROTA_DA_INSCRICAO = '/api/newsletter/inscricao'

/**
 * O que o formulário mostra depois de um pedido.
 * - ok: a API aceitou; falta o clique na mensagem de confirmação.
 * - aviso: o pedido não entrou por uma condição do serviço (inscrição ainda fechada, limite do dia). Não é defeito
 *   nem erro de quem preencheu: aparece em caixa de aviso.
 * - erro: algo a corrigir ou a tentar de novo. `noCampo` diz se o problema é do endereço digitado.
 */
export type Resultado =
  | { tipo: 'ok'; mensagem: string }
  | { tipo: 'aviso'; titulo: string; texto: string }
  | { tipo: 'erro'; frase: string; noCampo: boolean }

const VERIFIQUE = 'Verifique seu e-mail para confirmar a inscrição.'
const ERRO_VAZIO = 'digite o seu e-mail.'
const ERRO_FORMATO = 'o endereço parece incompleto. Confira e tente de novo.'

/** A frase entra depois de "Erro:", em minúscula. */
const depoisDeErro = (frase: string): string => frase.charAt(0).toLowerCase() + frase.slice(1)

/** Problema do endereço que dá para ver antes de enviar; nulo se parece um e-mail. Quem decide é a API. */
export function problemaDoEmail(texto: string): string | null {
  const email = texto.trim()
  if (!email) return ERRO_VAZIO
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) ? null : ERRO_FORMATO
}

/** Traduz a resposta da API. O 503 diz o motivo em `motivo`: inscrição fechada e limite do dia não são falha. */
export function interpretar(status: number, corpo: unknown): Resultado {
  const c = (corpo && typeof corpo === 'object' ? corpo : {}) as { mensagem?: unknown; erro?: unknown; motivo?: unknown }
  const daApi = typeof c.erro === 'string' && c.erro.trim() ? depoisDeErro(c.erro.trim()) : null
  if (status >= 200 && status < 300) return { tipo: 'ok', mensagem: typeof c.mensagem === 'string' && c.mensagem.trim() ? c.mensagem.trim() : VERIFIQUE }
  if (status === 503 && c.motivo === 'fechada') {
    return {
      tipo: 'aviso',
      titulo: 'A inscrição ainda não está aberta',
      texto: 'A newsletter ainda não está recebendo inscrições. O seu e-mail não foi gravado. Tente de novo em outro dia.',
    }
  }
  if (status === 503 && c.motivo === 'limite-do-dia') {
    return {
      tipo: 'aviso',
      titulo: 'As inscrições de hoje se esgotaram',
      texto: 'A newsletter aceita um número limitado de inscrições por dia, e o de hoje acabou. O seu e-mail não foi gravado. Tente de novo amanhã.',
    }
  }
  if (status === 429) return { tipo: 'erro', frase: daApi ?? 'muitas tentativas a partir desta conexão. Tente de novo em uma hora.', noCampo: false }
  if (status === 400) return { tipo: 'erro', frase: ERRO_FORMATO, noCampo: true }
  return { tipo: 'erro', frase: 'não foi possível concluir a inscrição agora. Tente de novo em alguns minutos.', noCampo: false }
}

/**
 * Pede a inscrição. `isca` é o valor do campo que as pessoas não veem: vai junto, e a API ignora quem o preenche.
 * Nada fica guardado no navegador.
 */
export async function inscrever(email: string, isca: string, buscar: typeof fetch = fetch): Promise<Resultado> {
  let resposta: Response
  try {
    resposta = await buscar(`${API_URL}${ROTA_DA_INSCRICAO}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim(), k7q: isca }),
    })
  } catch {
    return { tipo: 'erro', frase: 'sem conexão com o servidor. Confira a sua internet e tente de novo.', noCampo: false }
  }
  return interpretar(resposta.status, await resposta.json().catch(() => null))
}
