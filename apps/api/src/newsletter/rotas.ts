/**
 * Rotas da newsletter, montadas em /api/newsletter.
 *
 *   POST /inscricao             pedido de inscrição (JSON com `email`); grava pendente e manda a confirmação
 *                               o 503 traz `motivo`: "fechada" (inscrição desligada), "limite-do-dia" ou "envio"
 *   GET  /confirmar?token=      página com o botão de confirmar
 *   POST /confirmar             ativa a inscrição
 *   GET  /cancelar?token=       página com o botão de cancelar
 *   POST /cancelar              cancela; aceita o clique único do programa de e-mail (RFC 8058)
 *   GET  /veto?edicao=&sig=     página com o botão de vetar a edição
 *   POST /veto                  veta a edição
 *
 * O GET nunca muda nada: antivírus e leitores automáticos de e-mail abrem os links sozinhos.
 */
import { Hono, type Context } from 'hono'
import { redeDoIp } from '../api/limite'
import { CONFIG } from '../config'
import { TOKEN, verificarVeto } from './assinatura'
import type { BancoNewsletter } from './banco'
import { semEsquema } from './email'
import type { Transporte } from './envio'
import { cancelar, confirmar, edicaoGuardada, emailValido, inscrever, pendenteValido, situacaoDoToken, vetarEdicao } from './inscricao'
import { formularioDeVeto, paginaAcao, paginaMensagem } from './paginas'

export interface ContextoNewsletter {
  /** Nulo enquanto o banco não existe: nada foi ligado ainda, e todas as rotas respondem 503. */
  db: BancoNewsletter | null
  /** Segredo do HMAC dos pseudônimos e do veto. Sem ele, inscrição e veto respondem 503. */
  segredo: string | null
  /** Quem envia os e-mails. Nulo sem a chave do provedor: a inscrição responde 503. */
  enviar: Transporte | null
  /** A inscrição aceita pedidos. Confirmar e cancelar não dependem disto. */
  ligada: boolean
  /** Confirmações por dia, de todos somados. Sem valor, o padrão de inscricao.ts. */
  tetoDiario?: number
  /** Inscrições por rede, por dia. Sem valor, o padrão de inscricao.ts. */
  redeDiario?: number
  /** Recebe o envio da confirmação, que termina depois da resposta. Só os testes usam. */
  emSegundoPlano?: (envio: Promise<void>) => void
  agora?: () => number
}

/** O campo isca do formulário. O nome não diz nada, para o preenchimento automático do navegador não pôr valor nele. */
export const CAMPO_ISCA = 'k7q'

const VERIFIQUE = 'Verifique seu e-mail para confirmar a inscrição.'
const FECHADA = 'A inscrição na newsletter não está aberta no momento.'
const CHEIA = 'A newsletter chegou ao limite de inscrições de hoje. Tente de novo amanhã. Nada foi gravado.'

const SITUACAO_DA_EDICAO: Record<string, string> = {
  enviando: 'está sendo enviada neste momento',
  enviada: 'já foi enviada aos inscritos',
  vetada: 'já foi vetada e não sai no envio automático',
  descartada: 'foi descartada',
}

/** Lê o token do link (consulta) ou do formulário (corpo). Só passa o formato que o sistema gera. */
async function lerToken(c: Context): Promise<string> {
  let token = c.req.query('token') ?? ''
  if (!token && c.req.method === 'POST') {
    const corpo = await c.req.parseBody().catch(() => ({} as Record<string, unknown>))
    token = String(corpo.token ?? '')
  }
  return TOKEN.test(token) ? token : ''
}

export function rotasDaNewsletter(n: ContextoNewsletter | undefined): Hono {
  const r = new Hono()
  const agora = (): number => n?.agora?.() ?? Date.now()
  /** Teto atingido vai ao registro uma vez por hora, não a cada pedido recusado. */
  let avisadoEm = -Infinity
  const avisar = (texto: string): void => {
    if (agora() - avisadoEm < 3_600_000) return
    avisadoEm = agora()
    console.warn(`[newsletter] ${texto}`)
  }
  const pagina = (c: Context, status: 200 | 400 | 404 | 409 | 503, titulo: string, texto: string, extra = '') => c.html(paginaMensagem(titulo, texto, extra), status)
  const foraDoAr = (c: Context) => pagina(c, 503, 'Newsletter fora do ar', 'A newsletter não está disponível neste momento. Tente de novo mais tarde.')
  const usado = `Este link já foi usado ou venceu. Se você ainda não recebe a newsletter, faça a inscrição de novo em ${semEsquema(CONFIG.siteUrl)}.`

  r.post('/inscricao', async (c) => {
    // Antes de ler o pedido: com a inscrição desligada, sem segredo ou sem provedor, nada é gravado.
    if (!n?.db || !n.ligada || !n.segredo || !n.enviar) return c.json({ erro: FECHADA, motivo: 'fechada' }, 503)
    const lido: unknown = await c.req.json().catch(() => null)
    const corpo = (lido && typeof lido === 'object' ? lido : {}) as Record<string, unknown>
    // Campo isca: fica invisível no formulário, e só programa o preenche. Recebe a resposta de sucesso e mais nada.
    // "website" é o nome antigo do campo: ainda vale para a página que estiver aberta na troca de versão.
    if (corpo[CAMPO_ISCA] || corpo.website) return c.json({ ok: true, mensagem: VERIFIQUE })
    const email = typeof corpo.email === 'string' ? corpo.email.trim().toLowerCase() : ''
    if (!emailValido(email)) return c.json({ erro: 'E-mail inválido.' }, 400)

    const rede = redeDoIp(c.req.header('cf-connecting-ip') ?? 'local')
    const resultado = await inscrever(
      { db: n.db, segredo: n.segredo, enviar: n.enviar, agora: agora(), tetoDiario: n.tetoDiario, redeDiario: n.redeDiario, emSegundoPlano: n.emSegundoPlano }, email, rede,
    )
    if (resultado === 'rede') return c.json({ erro: 'Muitas tentativas a partir desta conexão. Tente de novo em uma hora.' }, 429, { 'Retry-After': '3600' })
    if (resultado === 'rede-dia') {
      return c.json({ erro: 'Muitas inscrições a partir desta conexão hoje. Tente de novo amanhã.', motivo: 'rede-dia' }, 429, { 'Retry-After': '86400' })
    }
    if (resultado === 'dia') {
      avisar('teto diário de confirmações atingido: inscrição recusada até amanhã')
      return c.json({ erro: CHEIA, motivo: 'limite-do-dia' }, 503, { 'Retry-After': '86400' })
    }
    if (resultado === 'teto') avisar('teto de confirmações por hora atingido: inscrição sem envio')
    return c.json({ ok: true, mensagem: VERIFIQUE })
  })

  r.get('/confirmar', async (c) => {
    if (!n?.db) return foraDoAr(c)
    const token = await lerToken(c)
    if (!token) return pagina(c, 400, 'Link inválido', 'O link de confirmação está incompleto.')
    if (!pendenteValido(n.db, token, agora())) return pagina(c, 404, 'Link inválido', usado)
    return c.html(paginaAcao('Confirmar inscrição', `Para receber a newsletter do ${CONFIG.nome}, confirme a inscrição.`, 'Confirmar inscrição', '/api/newsletter/confirmar', token))
  })

  r.post('/confirmar', async (c) => {
    if (!n?.db) return foraDoAr(c)
    const token = await lerToken(c)
    if (!token) return pagina(c, 400, 'Link inválido', 'O link de confirmação está incompleto.')
    if (!(await confirmar({ db: n.db, enviar: n.enviar, agora: agora() }, token))) return pagina(c, 404, 'Link inválido', usado)
    return pagina(c, 200, 'Inscrição confirmada', 'Você vai receber a próxima edição da newsletter.')
  })

  r.get('/cancelar', async (c) => {
    if (!n?.db) return foraDoAr(c)
    const token = await lerToken(c)
    if (!token) return pagina(c, 400, 'Link inválido', 'O link de cancelamento está incompleto.')
    const situacao = situacaoDoToken(n.db, token)
    if (situacao === null) return pagina(c, 404, 'Link inválido', 'Este link não é mais válido.')
    if (situacao === 'cancelado') return pagina(c, 200, 'Inscrição cancelada', 'Esta inscrição já estava cancelada.')
    return c.html(paginaAcao('Cancelar inscrição', `Você deixará de receber a newsletter do ${CONFIG.nome}.`, 'Cancelar inscrição', '/api/newsletter/cancelar', token))
  })

  // Clique único do programa de e-mail (RFC 8058): POST com o token no endereço e o corpo "List-Unsubscribe=One-Click".
  r.post('/cancelar', async (c) => {
    if (!n?.db) return foraDoAr(c)
    const token = await lerToken(c)
    if (!token) return pagina(c, 400, 'Link inválido', 'O link de cancelamento está incompleto.')
    if (!cancelar(n.db, token, agora())) return pagina(c, 404, 'Link inválido', 'Este link não é mais válido.')
    return pagina(c, 200, 'Inscrição cancelada', `Sua inscrição foi cancelada. Você não receberá mais a newsletter do ${CONFIG.nome}.`)
  })

  /** Edição e assinatura do link de veto, já conferidas. */
  const lerVeto = (segredo: string, fonte: Record<string, unknown>): { edicao: string; sig: string } | null => {
    const edicao = String(fonte.edicao ?? '')
    const sig = String(fonte.sig ?? '')
    return verificarVeto(segredo, edicao, sig) ? { edicao, sig } : null
  }

  r.get('/veto', (c) => {
    if (!n?.db || !n.segredo) return foraDoAr(c)
    const v = lerVeto(n.segredo, c.req.query())
    if (!v) return pagina(c, 400, 'Link inválido', 'Este link de veto não é válido.')
    const edicao = edicaoGuardada(n.db, v.edicao)
    if (!edicao) return pagina(c, 404, 'Edição não encontrada', `A edição ${v.edicao} não existe.`)
    if (edicao.status !== 'previa') return pagina(c, 200, `Edição ${v.edicao}`, `Esta edição ${SITUACAO_DA_EDICAO[edicao.status] ?? 'não está mais à espera do envio'}.`)
    return pagina(c, 200, `Vetar a edição ${v.edicao}?`, `“${edicao.assunto}” está à espera do envio automático. Vetada, ela não sai.`, formularioDeVeto('/api/newsletter/veto', v.edicao, v.sig))
  })

  r.post('/veto', async (c) => {
    if (!n?.db || !n.segredo) return foraDoAr(c)
    const v = lerVeto(n.segredo, await c.req.parseBody().catch(() => ({} as Record<string, unknown>)))
    if (!v) return pagina(c, 400, 'Link inválido', 'Este link de veto não é válido.')
    if (vetarEdicao(n.db, v.edicao, agora())) {
      console.log(`[newsletter] edição ${v.edicao} vetada pelo link do e-mail`)
      return pagina(c, 200, 'Edição vetada', `A edição ${v.edicao} não sai no envio automático.`)
    }
    const edicao = edicaoGuardada(n.db, v.edicao)
    if (!edicao) return pagina(c, 404, 'Edição não encontrada', `A edição ${v.edicao} não existe.`)
    return pagina(c, 409, 'Não foi possível vetar', `A edição ${v.edicao} ${SITUACAO_DA_EDICAO[edicao.status] ?? 'não está mais à espera do envio'}.`)
  })

  return r
}
