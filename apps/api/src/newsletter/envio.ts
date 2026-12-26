/**
 * Envio dos e-mails da newsletter. Quem envia é uma função que a API recebe pronta: em produção, a do provedor;
 * nos testes, uma que só guarda a mensagem. Nenhum teste fala com o provedor.
 */
import { pedir, type Provedor } from '../premio/envio'

export interface Mensagem {
  de: string
  para: string
  resposta: string
  assunto: string
  html: string
  texto: string
  cabecalhos?: Record<string, string>
  /** Separa os envios no painel do provedor. */
  tipo: 'confirmacao' | 'boas-vindas' | 'edicao' | 'boletim' | 'previa' | 'aviso'
  /** O mesmo pedido repetido com a mesma chave não gera segundo e-mail. */
  idempotencia: string
}

/**
 * `parar`: o provedor recusou por algo que vale para todos (cota, ritmo, chave, remetente), e quem envia em lote para.
 * `incerto`: não dá para saber se o e-mail saiu (erro do servidor, prazo esgotado, resposta sem identificador).
 */
export type Entrega = { ok: true } | { ok: false; erro: string; parar?: boolean; incerto?: boolean }
export type Transporte = (m: Mensagem) => Promise<Entrega>

/** Quem se inscreve espera a resposta na tela: o prazo é mais curto que o do envio em lote do prêmio. */
export const PRAZO_MS = 15_000

/** O corpo JSON do pedido. Um destinatário, sem cópia nem cópia oculta. */
export function corpoDoEnvio(m: Mensagem) {
  return {
    from: m.de,
    to: [m.para],
    reply_to: m.resposta,
    subject: m.assunto,
    html: m.html,
    text: m.texto,
    ...(m.cabecalhos ? { headers: m.cabecalhos } : {}),
    tags: [{ name: 'projeto', value: 'observatorio-camara' }, { name: 'tipo', value: `newsletter-${m.tipo}` }],
  }
}

/** Só o aceite do provedor conta como entrega. A recusa leva adiante o que ele disse sobre parar e sobre a certeza. */
export function transporteDoProvedor(p: Provedor): Transporte {
  return async (m) => {
    const r = await pedir({ ...p, prazoMs: p.prazoMs ?? PRAZO_MS }, corpoDoEnvio(m), m.idempotencia)
    if (r.tipo === 'aceito') return { ok: true }
    if (r.tipo === 'incerto') return { ok: false, erro: r.erro, incerto: true }
    return { ok: false, erro: r.erro, ...(r.parar ? { parar: true } : {}) }
  }
}
