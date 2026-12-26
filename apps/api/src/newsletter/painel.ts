/**
 * Painel da newsletter, montado em /api/admin/newsletter e sempre atrás da sessão do painel (admin/rotas.ts).
 *
 *   GET    /resumo                     contagens, situação da inscrição e saldo de envios do dia
 *   GET    /inscritos?busca=&pagina=   lista com endereço, 100 por página
 *   DELETE /inscritos/:id              apaga o registro, a pedido da pessoa
 *   GET    /edicoes                    edições guardadas, sem o corpo
 *   GET    /edicoes/:edicao            a edição com o HTML, para a prévia
 *   POST   /edicoes/:edicao/vetar      só enquanto está em prévia
 *   POST   /edicoes/:edicao/aprovar    { confirmar: "AAAA-MM" }: aprova para o envio agendado; a edição segue em prévia até a hora
 *   POST   /edicoes/:edicao/enviar     { confirmar: "AAAA-MM" }: manda um lote agora; repetir manda o seguinte
 *   GET    /boletins                   boletins escritos no painel
 *   POST   /boletins/previa            { assunto, texto }: devolve o HTML, sem enviar
 *   POST   /boletins/teste             { assunto, texto, para }: um e-mail de teste
 *   POST   /boletins                   { assunto, texto, confirmar: true, chave }: grava e manda o primeiro lote; a mesma chave não cria outro
 *   POST   /boletins/:id/enviar        manda o lote seguinte
 *
 * O boletim chega como texto simples e a API monta o HTML: nenhum HTML digitado no painel vai aos inscritos.
 * Edição ou boletim sem link de cancelamento não sai. O registro do servidor não recebe endereço.
 */
import { Hono, type Context } from 'hono'
import { CONFIG } from '../config'
import { EDICAO } from './assinatura'
import { instante, type BancoNewsletter, type SituacaoEdicao } from './banco'
import { emailDaEdicao, emailDoBoletim, MARCA_CANCELAR, remetente } from './email'
import type { Entrega, Transporte } from './envio'
import { BALDE_CONFIRMACAO_FALHOU, contagens, emailValido, excluirInscrito, pedidosDoDia, vetarEdicao } from './inscricao'
import { contarEventosDesde } from './limite'
import { acertarRemessa, comTravaDeEnvio, contarEnvio, edicaoDaVez, enviarLote, type EstadoDaRemessa, incertasPorRemessa, inicioDoDia, restantes, saldoDoDia, semCerteza, totais } from './remessa'

/** "manual": a edição agendada só sai se for aprovada aqui. "automatico": sai se não for vetada. */
export type ModoDeEnvio = 'manual' | 'automatico'

export interface ContextoDoPainel {
  db: BancoNewsletter
  enviar: Transporte | null
  /** A inscrição pública está aberta? Só para o resumo. */
  ligada: boolean
  enviosPorDia: number
  /** Modo do envio agendado da edição. Só para a tela. */
  envio?: ModoDeEnvio
  /** Teto diário de pedidos de inscrição em vigor. Só para o resumo; sem valor, o padrão. */
  tetoDiario?: number
  pausaMs?: number
  agora: () => number
}

const POR_PAGINA = 100
interface LinhaEdicao { assunto: string; html: string; markdown: string | null; status: SituacaoEdicao }
interface LinhaBoletim { id: number; assunto: string; texto: string; status: 'enviando' | 'enviado' }

/** Assunto em uma linha e texto sem caractere de controle. Devolve a frase do erro quando não serve. */
function lerBoletim(corpo: unknown): { assunto: string; texto: string } | string {
  const o = (corpo ?? {}) as { assunto?: unknown; texto?: unknown }
  const assunto = typeof o.assunto === 'string' ? o.assunto.replace(/[\p{Cc}\p{Cf}]/gu, ' ').replace(/\s+/g, ' ').trim() : ''
  const texto = typeof o.texto === 'string' ? o.texto.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n]/gu, ' ').trim() : ''
  if (assunto.length < 3 || assunto.length > 150) return 'O assunto precisa ter de 3 a 150 caracteres.'
  if (texto.length < 1 || texto.length > 20_000) return 'O texto precisa ter de 1 a 20.000 caracteres.'
  return { assunto, texto }
}

export function painelDaNewsletter(p: ContextoDoPainel): Hono {
  const app = new Hono()
  const { db } = p
  /** Um envio por vez: dois lotes juntos passariam do saldo do dia. */
  // A trava fica no banco: vale também contra o envio agendado, que corre em outro processo.
  const sozinho = async (c: Context, fazer: () => Promise<Response>): Promise<Response> =>
    (await comTravaDeEnvio(db, fazer)) ?? c.json({ erro: 'Já há um envio em andamento. Espere ele terminar.' }, 409)
  const saldo = () => saldoDoDia(db, p.enviosPorDia, p.agora())
  const semEnvio = (c: Context) => c.json({ erro: 'O envio de e-mail não está configurado neste servidor.' }, 503)
  const semSaldo = (c: Context) => c.json({ erro: 'O limite de envios de hoje foi atingido. Continue amanhã.', motivo: 'limite-do-dia' }, 429, { 'Retry-After': '86400' })
  // Fechada a remessa, quantos ficaram sem receber, com as tentativas esgotadas: a tela não diz só que o envio terminou.
  const fecho = (e: EstadoDaRemessa) => (e.status === 'enviando' ? {} : { semReceber: e.falhas })
  const semInscritos = (c: Context) => c.json({ erro: 'Não há inscritos ativos. Nada foi enviado.' }, 409)
  const lote = (enviar: Transporte) => ({ db, enviar, agora: p.agora(), enviosPorDia: p.enviosPorDia, pausaMs: p.pausaMs })

  app.get('/resumo', (c) => {
    // A conta que fecha o formulário: atingido o teto, ninguém novo se inscreve até os pedidos mais antigos fazerem 24 horas.
    const { pedidos, teto } = pedidosDoDia(db, p.agora(), p.tetoDiario)
    return c.json({
      ...contagens(db), inscricaoLigada: p.ligada, envioPronto: p.enviar !== null, enviosPorDia: p.enviosPorDia, saldoDoDia: saldo(), envio: p.envio ?? 'manual',
      // Confirmações que o provedor recusou hoje: quem pediu viu a mensagem de sucesso e não recebeu nada.
      confirmacoesFalhasHoje: contarEventosDesde(db, BALDE_CONFIRMACAO_FALHOU, inicioDoDia(p.agora())),
      pedidosDeInscricao: pedidos, tetoDeInscricao: teto,
    })
  })

  // Inscritos

  app.get('/inscritos', (c) => {
    const pagina = /^[1-9]\d{0,5}$/.test(c.req.query('pagina') ?? '') ? Number(c.req.query('pagina')) : 1
    const busca = (c.req.query('busca') ?? '').trim().toLowerCase().slice(0, 200)
    const filtro = busca ? `WHERE email LIKE ? ESCAPE '\\'` : ''
    const args = busca ? [`%${busca.replace(/[\\%_]/g, '\\$&')}%`] : []
    const total = (db.prepare(`SELECT count(*) AS n FROM inscritos ${filtro}`).get(...args) as { n: number }).n
    const inscritos = db.prepare(
      `SELECT id, email, status, criado_em AS criadoEm, confirmado_em AS confirmadoEm, cancelado_em AS canceladoEm
       FROM inscritos ${filtro} ORDER BY id DESC LIMIT ? OFFSET ?`,
    ).all(...args, POR_PAGINA, (pagina - 1) * POR_PAGINA)
    return c.json({ total, pagina, porPagina: POR_PAGINA, inscritos })
  })

  /** Exclusão a pedido: apaga o registro e as entregas dele, sem deixar o endereço nos bytes do banco. */
  app.delete('/inscritos/:id', (c) => {
    const id = c.req.param('id')
    if (!/^[1-9]\d{0,11}$/.test(id) || !excluirInscrito(db, Number(id))) return c.json({ erro: 'Inscrito não encontrado.' }, 404)
    console.log('[newsletter] inscrito apagado pelo painel')
    return c.json({ ok: true })
  })

  // Edições

  app.get('/edicoes', (c) => {
    const edicoes = db.prepare(
      `SELECT edicao, assunto, status, enviados, falhas, caminho, gerada_em AS geradaEm, aprovada_em AS aprovadaEm, enviada_em AS enviadaEm, vetada_em AS vetadaEm
       FROM edicoes ORDER BY edicao DESC LIMIT 60`,
    ).all() as ({ edicao: string; status: SituacaoEdicao } & Record<string, unknown>)[]
    // `agendavel`: é a edição que o envio das 14h manda. `incertas`: entregas sem certeza, também na edição já fechada
    // (a versão anterior fechava com elas). Em envio: quantos faltam; sem fila e sem fecho, a edição precisa de conferência.
    const daVez = edicaoDaVez(p.agora())
    const incertas = incertasPorRemessa(db)
    return c.json({
      edicoes: edicoes.map((e) => ({
        ...e, agendavel: e.edicao === daVez, incertas: incertas.get(`edicao:${e.edicao}`) ?? 0,
        ...(e.status === 'enviando' ? { restantes: restantes(db, `edicao:${e.edicao}`) } : {}),
      })),
    })
  })

  app.get('/edicoes/:edicao', (c) => {
    const edicao = c.req.param('edicao')
    const e = EDICAO.test(edicao)
      ? db.prepare(
          `SELECT edicao, assunto, preheader, html, status, enviados, falhas, caminho, modelo, observacao, gerada_em AS geradaEm,
             previa_enviada_em AS previaEnviadaEm, aprovada_em AS aprovadaEm, enviada_em AS enviadaEm, vetada_em AS vetadaEm
           FROM edicoes WHERE edicao = ?`,
        ).get(edicao) as ({ html: string } & Record<string, unknown>) | undefined
      : undefined
    if (!e) return c.json({ erro: 'Edição não encontrada.' }, 404)
    const remessa = `edicao:${edicao}`
    return c.json({
      ...e, agendavel: edicao === edicaoDaVez(p.agora()), temCancelamento: e.html.includes(MARCA_CANCELAR),
      restantes: restantes(db, remessa), incertas: totais(db, remessa).incertos, semCerteza: semCerteza(db, remessa),
    })
  })

  app.post('/edicoes/:edicao/vetar', (c) => {
    const edicao = c.req.param('edicao')
    if (!EDICAO.test(edicao) || !db.prepare(`SELECT 1 FROM edicoes WHERE edicao = ?`).get(edicao)) return c.json({ erro: 'Edição não encontrada.' }, 404)
    if (!vetarEdicao(db, edicao, p.agora())) return c.json({ erro: 'Esta edição não está mais em prévia e não pode ser vetada.' }, 409)
    return c.json({ ok: true, status: 'vetada' })
  })

  /** Aprovação para o envio agendado. A edição continua em prévia e ainda pode ser vetada até a hora. */
  app.post('/edicoes/:edicao/aprovar', async (c) => {
    const edicao = c.req.param('edicao')
    const corpo = await c.req.json<{ confirmar?: unknown }>().catch(() => null)
    const linha = EDICAO.test(edicao)
      ? db.prepare(`SELECT html FROM edicoes WHERE edicao = ?`).get(edicao) as { html: string } | undefined
      : undefined
    if (!linha) return c.json({ erro: 'Edição não encontrada.' }, 404)
    if (corpo?.confirmar !== edicao) return c.json({ erro: 'Confirme a edição que vai ser aprovada.' }, 400)
    if (!linha.html.includes(MARCA_CANCELAR)) return c.json({ erro: 'A edição não traz o link de cancelamento e não pode ser aprovada.' }, 409)
    // O envio das 14h só manda a edição do mês anterior: aprovar outra seria prometer um envio que não acontece.
    const daVez = edicaoDaVez(p.agora())
    if (edicao !== daVez) return c.json({ erro: `Só a edição do mês anterior (${daVez}) sai no envio das 14h, e a ${edicao} não é ela. Para mandá-la, use "Enviar agora".` }, 409)
    const aprovou = db.prepare(`UPDATE edicoes SET aprovada_em = coalesce(aprovada_em, ?) WHERE edicao = ? AND status = 'previa'`).run(instante(p.agora()), edicao)
    if (aprovou.changes === 0) return c.json({ erro: 'Esta edição não está mais em prévia e não pode ser aprovada.' }, 409)
    console.log(`[newsletter] edição ${edicao} aprovada no painel`)
    const { aprovadaEm } = db.prepare(`SELECT aprovada_em AS aprovadaEm FROM edicoes WHERE edicao = ?`).get(edicao) as { aprovadaEm: string }
    return c.json({ ok: true, status: 'previa', aprovadaEm })
  })

  app.post('/edicoes/:edicao/enviar', async (c) => {
    const edicao = c.req.param('edicao')
    const corpo = await c.req.json<{ confirmar?: unknown }>().catch(() => null)
    const linha = EDICAO.test(edicao)
      ? db.prepare(`SELECT assunto, html, markdown, status FROM edicoes WHERE edicao = ?`).get(edicao) as LinhaEdicao | undefined
      : undefined
    if (!linha) return c.json({ erro: 'Edição não encontrada.' }, 404)
    if (corpo?.confirmar !== edicao) return c.json({ erro: 'Confirme a edição que vai ser enviada.' }, 400)
    const foraDeHora = () => c.json({ erro: 'Esta edição não está à espera de envio.' }, 409)
    if (linha.status !== 'previa' && linha.status !== 'enviando') return foraDeHora()
    if (!linha.html.includes(MARCA_CANCELAR)) return c.json({ erro: 'A edição não traz o link de cancelamento. Nada foi enviado.' }, 409)
    const enviar = p.enviar
    if (!enviar) return semEnvio(c)
    if (contagens(db).ativos === 0) return semInscritos(c)
    const remessa = `edicao:${edicao}`
    return sozinho(c, async () => {
      if (saldo() === 0) return semSaldo(c)
      // A troca é uma só: se o veto chegou antes, o envio não começa.
      if (db.prepare(`UPDATE edicoes SET status = 'enviando' WHERE edicao = ? AND status IN ('previa', 'enviando')`).run(edicao).changes === 0) return foraDeHora()
      const r = await enviarLote(lote(enviar), remessa, 'edicao', (token) => emailDaEdicao(linha, token))
      // Sem ninguém ter recebido, ou com entrega sem certeza, a edição não vira enviada: fica em envio, para alguém conferir o provedor.
      const estado = acertarRemessa(db, remessa, p.agora())!
      return c.json({ ok: true, ...r, aConferir: estado.incertos, ...fecho(estado), status: estado.status })
    })
  })

  // Boletim escrito no painel

  app.get('/boletins', (c) => {
    const linhas = db.prepare(
      `SELECT id, assunto, status, enviados, falhas, criado_em AS criadoEm, enviado_em AS enviadoEm FROM boletins ORDER BY id DESC LIMIT 30`,
    ).all() as ({ id: number; status: string } & Record<string, unknown>)[]
    // Quantos ficaram sem certeza e quem são, para a conferência no provedor, também no boletim já fechado (a versão
    // anterior fechava com eles). Em envio: quantos faltam.
    const incertas = incertasPorRemessa(db)
    return c.json({
      boletins: linhas.map((b) => {
        const remessa = `boletim:${b.id}`
        return { ...b, restantes: b.status === 'enviando' ? restantes(db, remessa) : 0, incertas: incertas.get(remessa) ?? 0, semCerteza: incertas.has(remessa) ? semCerteza(db, remessa) : [] }
      }),
    })
  })

  app.post('/boletins/previa', async (c) => {
    const b = lerBoletim(await c.req.json().catch(() => null))
    if (typeof b === 'string') return c.json({ erro: b }, 400)
    return c.json({ html: emailDoBoletim(b.assunto, b.texto, null).html })
  })

  app.post('/boletins/teste', async (c) => {
    const corpo = await c.req.json<{ para?: unknown }>().catch(() => null)
    const b = lerBoletim(corpo)
    if (typeof b === 'string') return c.json({ erro: b }, 400)
    const para = typeof corpo?.para === 'string' ? corpo.para.trim().toLowerCase() : ''
    if (!emailValido(para)) return c.json({ erro: 'Escreva um endereço de e-mail válido para o teste.' }, 400)
    const enviar = p.enviar
    if (!enviar) return semEnvio(c)
    if (saldo() === 0) return semSaldo(c)
    const email = emailDoBoletim(b.assunto, b.texto, null)
    contarEnvio(db, p.agora())
    let r: Entrega
    try {
      r = await enviar({
        de: remetente('newsletter'), para, resposta: CONFIG.emailResposta, assunto: `[teste] ${email.assunto}`, html: email.html, texto: email.texto,
        tipo: 'boletim', idempotencia: `newsletter-teste-${p.agora()}`,
      })
    } catch {
      r = { ok: false, erro: 'falha no envio' }
    }
    if (!r.ok) return c.json({ erro: 'O provedor de e-mail não aceitou o teste. Tente de novo em instantes.' }, 502)
    return c.json({ ok: true, saldoDoDia: saldo() })
  })

  const mandarBoletim = async (enviar: Transporte, b: Pick<LinhaBoletim, 'id' | 'assunto' | 'texto'>) => {
    const remessa = `boletim:${b.id}`
    const r = await enviarLote(lote(enviar), remessa, 'boletim', (token) => emailDoBoletim(b.assunto, b.texto, token))
    const estado = acertarRemessa(db, remessa, p.agora())!
    return { ok: true, boletim: b.id, ...r, aConferir: estado.incertos, ...fecho(estado), status: estado.status }
  }

  /** A chave vem da tela, uma por boletim escrito: o mesmo pedido repetido (dois cliques, resposta perdida) não cria nem envia outro. */
  app.post('/boletins', async (c) => {
    const corpo = await c.req.json<{ confirmar?: unknown; chave?: unknown }>().catch(() => null)
    const b = lerBoletim(corpo)
    if (typeof b === 'string') return c.json({ erro: b }, 400)
    if (corpo?.confirmar !== true) return c.json({ erro: 'Confirme o envio a todos os inscritos.' }, 400)
    const chave = typeof corpo.chave === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(corpo.chave) ? corpo.chave : null
    if (!chave) return c.json({ erro: 'O pedido veio sem a chave de envio. Recarregue a página e tente de novo.' }, 400)
    const enviar = p.enviar
    if (!enviar) return semEnvio(c)
    if (contagens(db).ativos === 0) return semInscritos(c)
    return sozinho(c, async () => {
      const feito = db.prepare(`SELECT id, status, assunto, texto FROM boletins WHERE chave = ?`).get(chave) as LinhaBoletim | undefined
      if (feito) {
        // A chave é de um pedido só: com outro assunto ou outro texto, responder "repetido" faria valer o texto antigo sem ninguém ver.
        if (feito.assunto !== b.assunto || feito.texto !== b.texto) {
          return c.json({ erro: 'A chave deste pedido já foi usada por um boletim com outro assunto ou outro texto, e nada foi enviado. Envie de novo.', motivo: 'chave-usada' }, 409)
        }
        return c.json({
          ok: true, boletim: feito.id, repetido: true, enviados: 0, falhas: 0, incertos: 0, restantes: restantes(db, `boletim:${feito.id}`), saldoDoDia: saldo(), interrompido: false,
          aConferir: totais(db, `boletim:${feito.id}`).incertos, ...(feito.status === 'enviado' ? { semReceber: totais(db, `boletim:${feito.id}`).falhas } : {}), status: feito.status,
        })
      }
      if (saldo() === 0) return semSaldo(c)
      const id = Number(db.prepare(`INSERT INTO boletins (assunto, texto, criado_em, chave) VALUES (?, ?, ?, ?)`).run(b.assunto, b.texto, instante(p.agora()), chave).lastInsertRowid)
      return c.json(await mandarBoletim(enviar, { id, ...b }), 201)
    })
  })

  app.post('/boletins/:id/enviar', async (c) => {
    const id = c.req.param('id')
    const b = /^[1-9]\d{0,11}$/.test(id)
      ? db.prepare(`SELECT id, assunto, texto, status FROM boletins WHERE id = ?`).get(id) as LinhaBoletim | undefined
      : undefined
    if (!b) return c.json({ erro: 'Boletim não encontrado.' }, 404)
    if (b.status !== 'enviando') return c.json({ erro: 'Este boletim já foi enviado a todos.' }, 409)
    const enviar = p.enviar
    if (!enviar) return semEnvio(c)
    return sozinho(c, async () => {
      if (saldo() === 0) return semSaldo(c)
      return c.json(await mandarBoletim(enviar, b))
    })
  })

  return app
}
