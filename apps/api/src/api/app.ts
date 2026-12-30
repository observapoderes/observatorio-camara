/** API pública. Só leitura, menos a newsletter (inscrever, confirmar, cancelar e vetar) e o painel de administração, que exige entrada. Tipos em contrato.ts. */
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { cors } from 'hono/cors'
import { etag } from 'hono/etag'
import { secureHeaders } from 'hono/secure-headers'
import type { Dimensao, Envelope, Etapa, RespostaDeputado, RespostaLegislatura, RespostaRanking } from '../contrato'
import { rotasDoPainel, type ContextoAdmin } from '../admin/rotas'
import { CONFIG, origensPermitidas } from '../config'
import { API_URL } from '../fontes/api-camara'
import type { BancoFontes } from '../fontes/banco'
import { TIPOS_NORMATIVOS } from '../calculo/etapas'
import { rotasDaNewsletter, type ContextoNewsletter } from '../newsletter/rotas'
import { certificadoDivulgado, lerCertificado, lerPlanilha, normalizarCodigo, pdfDoCertificado, premioDivulgado, SQL_VERSAO_PREMIO } from '../premio/edicoes'
import { nomeDoArquivo } from '../premio/certificado-dados'
import { linhaDoDeputado, linhasDoRanking, rankingVigente, type BancoRankings, type CabecalhoRanking } from '../rankings/banco'
import { montarCsv } from '../rankings/csv'
import { fechamentoPrevisto } from '../rankings/fechamento'
import { hojeBrasilia, legislatura, legislaturaCorrente, notaAPartirDe, reguaVigente, type Legislatura, type Relogio } from '../services/legislatura'
import * as consultas from './consultas'
import { criarLimitePorJanela, criarMemoria, redeDoIp } from './limite'

export interface Contexto {
  rankings: BancoRankings
  /** Banco das fontes da legislatura, aberto só para leitura; nulo se ainda não houve coleta. */
  fontes: (numero: number) => BancoFontes | null
  relogio: Relogio
  limitePorMinuto?: number
  /** Segredo do selo de integridade dos certificados; sem ele, a consulta não confere selo. */
  segredoDoSelo?: string | null
  /** Pedidos por minuto, de todos somados, que podem ir ao banco. */
  limiteGeral?: number
  /** Banco, segredo e envio da newsletter. Sem isto, as rotas dela respondem 503. */
  newsletter?: ContextoNewsletter
  /** Senha, origens e banco do painel de administração. Sem isto, as rotas dele respondem 503. */
  admin?: ContextoAdmin
}

/** Todo parâmetro que alguma rota lê. Os outros são ignorados e não criam cópia na memória. */
const PARAMETROS = ['legislatura', 'pagina', 'porPagina', 'ano', 'tipo', 'etapa'] as const

/** Pedido que não faz sentido: vira 400 ou 404 com a mensagem, sem detalhe interno. */
class Recusa extends Error {
  constructor(readonly status: 400 | 404, mensagem: string) { super(mensagem) }
}

const LOTE = 'https://dadosabertos.camara.leg.br/swagger/api.html#staticfile'
/** Ranking com mais dias que isto sem recálculo é sinal de rotina parada: o recálculo é semanal. */
export const DIAS_ATRASO = 8
/** Páginas HTML da newsletter: só estilo embutido e formulário para a própria API, sem script nem imagem. */
const CSP_DAS_PAGINAS = "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
const NEWSLETTER = '/api/newsletter/'
const PAINEL = '/api/admin/'

export function criarApp(ctx: Contexto): Hono {
  const app = new Hono()
  const permitir = criarLimitePorJanela(ctx.limitePorMinuto ?? 120, 60_000)
  // O banco é síncrono: a consulta mais pesada ocupa o processo por uns 30 ms. Com este teto, sobra folga mesmo se muitos endereços insistirem.
  const permitirGeral = criarLimitePorJanela(ctx.limiteGeral ?? 900, 60_000)
  const lerVersao = ctx.rankings.prepare(`SELECT (SELECT max(id) FROM rankings) || ':' || (SELECT count(*) FROM legislaturas WHERE status = 'encerrada') || ':' || ${SQL_VERSAO_PREMIO} AS v`)
  /** Muda a cada ranking gravado, a cada encerramento, a cada mudança pública do prêmio e à meia-noite: a cópia em memória nunca atravessa nenhum deles. */
  const versao = () => `${(lerVersao.get() as { v: string | null }).v}:${hojeBrasilia(ctx.relogio)}`
  const memoria = criarMemoria(300_000, 48 * 1024 * 1024)
  const lidos = new Map<number, ReturnType<typeof linhasDoRanking>>()
  const linhas = (r: CabecalhoRanking) => {
    const guardado = lidos.get(r.id)
    if (guardado) return guardado
    const v = linhasDoRanking(ctx.rankings, r.id).sort((a, b) => (a.posicao ?? Infinity) - (b.posicao ?? Infinity) || a.nome.localeCompare(b.nome, 'pt-BR'))
    if (lidos.size >= 4) lidos.delete(lidos.keys().next().value!)
    lidos.set(r.id, v)
    return v
  }

  const arquivada = (numero: number) => ctx.rankings.prepare(
    `SELECT status, ranking_sha256 AS rankingSha256, csv_sha256 AS csvSha256, fechada_em AS fechadaEm FROM legislaturas WHERE numero = ?`,
  ).get(numero) as Envelope['arquivo'] | undefined

  const daConsulta = (c: Context): Legislatura => {
    const v = c.req.query('legislatura')
    const corrente = legislaturaCorrente(ctx.relogio)
    if (v === undefined || v === '' || Number(v) === corrente.numero) return corrente
    const n = Number(v)
    if (!/^\d{2}$/.test(v) || n > corrente.numero || !rankingVigente(ctx.rankings, n)) throw new Recusa(404, 'Legislatura sem dados neste site.')
    return legislatura(n)
  }
  /** A fase é a do ranking no ar, não a do calendário: na virada de fase, até o recálculo, o site não anuncia nota que não existe. */
  const reguaNoAr = (leg: Legislatura) => {
    const hoje = hojeBrasilia(ctx.relogio)
    return reguaVigente(leg, rankingVigente(ctx.rankings, leg.numero)?.dadosAte ?? (hoje <= leg.fim ? hoje : leg.fim))
  }
  const envelope = (leg: Legislatura): Envelope => {
    const hoje = hojeBrasilia(ctx.relogio)
    const regua = reguaNoAr(leg)
    const a = arquivada(leg.numero)
    return {
      legislatura: leg.numero, fase: regua.fase, publicaNota: regua.publicaNota,
      arquivo: hoje <= leg.fim ? null : { status: a?.status ?? 'fechando', fechadaEm: a?.fechadaEm ?? null, rankingSha256: a?.rankingSha256 ?? null, csvSha256: a?.csvSha256 ?? null },
    }
  }

  /** Deputado, legislatura e bancos de um pedido de perfil. */
  const alvo = (c: Context) => {
    const leg = daConsulta(c)
    const texto = c.req.param('id') ?? ''
    if (!/^\d{1,9}$/.test(texto)) throw new Recusa(400, 'Identificador de deputado inválido.')
    const ranking = rankingVigente(ctx.rankings, leg.numero)
    const fontes = ctx.fontes(leg.numero)
    const linha = ranking && fontes ? linhaDoDeputado(ctx.rankings, ranking.id, Number(texto)) : null
    if (!ranking || !fontes || !linha) throw new Recusa(404, 'Deputado sem registro nesta legislatura.')
    return { leg, ranking, fontes, linha, id: Number(texto), janela: { inicio: leg.inicio, fim: ranking.dadosAte } }
  }
  const inteiro = (c: Context, nome: string, padrao: number, min: number, max: number): number => {
    const v = c.req.query(nome)
    if (v === undefined || v === '') return padrao
    if (!/^\d{1,6}$/.test(v) || Number(v) < min || Number(v) > max) throw new Recusa(400, `Parâmetro "${nome}" fora do intervalo de ${min} a ${max}.`)
    return Number(v)
  }
  const pagina = (c: Context) => ({ pagina: inteiro(c, 'pagina', 1, 1, 10_000), porPagina: inteiro(c, 'porPagina', 20, 1, 100) })
  /** Sem `ano`, o último da janela. */
  const ano = (c: Context, j: { inicio: string; fim: string }) => inteiro(c, 'ano', Number(j.fim.slice(0, 4)), Number(j.inicio.slice(0, 4)), Number(j.fim.slice(0, 4)))

  // Registrado antes dos cabeçalhos de segurança, que gravam os deles na volta: esta troca é a última a rodar.
  app.use(`${NEWSLETTER}*`, async (c, next) => {
    await next()
    if ((c.res.headers.get('Content-Type') ?? '').includes('text/html')) c.res.headers.set('Content-Security-Policy', CSP_DAS_PAGINAS)
  })
  app.use('*', secureHeaders({ crossOriginResourcePolicy: 'cross-origin', contentSecurityPolicy: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }))
  const origin = origensPermitidas(ctx.relogio.ENVIRONMENT)
  const corsDeLeitura = cors({ origin, allowMethods: ['GET', 'HEAD', 'OPTIONS'], maxAge: 86_400 })
  // O formulário do site manda JSON por POST: o navegador pergunta antes, e a resposta libera o método e o cabeçalho.
  const corsDaNewsletter = cors({ origin, allowMethods: ['GET', 'HEAD', 'POST', 'OPTIONS'], allowHeaders: ['Content-Type'], maxAge: 86_400 })
  // O painel é o único lugar em que o navegador manda cookie: credenciais só para as origens dele, e nenhuma outra rota as aceita.
  const corsDoPainel = cors({ origin: ctx.admin?.origens ?? [], credentials: true, allowMethods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'], allowHeaders: ['Content-Type'], maxAge: 600 })
  app.use('*', (c, next) => (c.req.path.startsWith(PAINEL) ? corsDoPainel : c.req.path.startsWith(NEWSLETTER) ? corsDaNewsletter : corsDeLeitura)(c, next))
  // Só leitura, menos a newsletter, que recebe POST, e o painel, que decide os próprios métodos. OPTIONS já foi respondido pelo CORS.
  app.use('*', async (c, next) => {
    const escrita = (c.req.method === 'POST' && c.req.path.startsWith(NEWSLETTER)) || c.req.path.startsWith(PAINEL)
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD' && !escrita) return c.json({ erro: 'Esta API é só de leitura.' }, 405, { Allow: 'GET, HEAD, OPTIONS' })
    await next()
  })
  // O painel vem antes do cache e da memória das rotas de leitura: resposta particular, nunca guardada. Quem decide a entrada é admin/rotas.ts.
  app.use(`${PAINEL}*`, async (c, next) => {
    if (!permitir(redeDoIp(c.req.header('cf-connecting-ip') ?? 'local'))) {
      return c.json({ erro: 'Muitos pedidos em um minuto. Tente de novo em instantes.' }, 429, { 'Retry-After': '60' })
    }
    await next()
    c.header('Cache-Control', 'private, no-store')
  })
  app.use(`${PAINEL}*`, bodyLimit({ maxSize: 64 * 1024, onError: (c) => c.json({ erro: 'Pedido grande demais.' }, 413) }))
  app.route('/api/admin', rotasDoPainel(ctx.admin))
  // A newsletter também vem antes: a resposta depende do token e nunca é guardada.
  app.use(`${NEWSLETTER}*`, async (c, next) => {
    if (!permitir(redeDoIp(c.req.header('cf-connecting-ip') ?? 'local'))) {
      return c.json({ erro: 'Muitos pedidos em um minuto. Tente de novo em instantes.' }, 429, { 'Retry-After': '60' })
    }
    if (!permitirGeral('todos')) return c.json({ erro: 'Muitos acessos ao mesmo tempo. Tente de novo em instantes.' }, 503, { 'Retry-After': '30' })
    await next()
    c.header('Cache-Control', 'no-store')
  })
  app.use(`${NEWSLETTER}*`, bodyLimit({ maxSize: 4 * 1024, onError: (c) => c.json({ erro: 'Pedido grande demais.' }, 413) }))
  app.route('/api/newsletter', rotasDaNewsletter(ctx.newsletter))
  app.use('/api/*', async (c, next) => {
    if (!permitir(redeDoIp(c.req.header('cf-connecting-ip') ?? 'local'))) {
      return c.json({ erro: 'Muitos pedidos em um minuto. Tente de novo em instantes.' }, 429, { 'Retry-After': '60' })
    }
    await next()
    if (c.res.ok) c.header('Cache-Control', 'public, max-age=300')
  })
  app.use('/api/*', etag())
  app.use('/api/*', async (c, next) => {
    const chave = `${versao()}|${c.req.path}?${PARAMETROS.map((p) => `${p}=${c.req.query(p) ?? ''}`).join('&')}`
    const guardada = memoria.ler(chave)
    if (guardada) return c.body(guardada.corpo, 200, guardada.cabecalhos)
    if (!permitirGeral('todos')) return c.json({ erro: 'Muitos acessos ao mesmo tempo. Tente de novo em instantes.' }, 503, { 'Retry-After': '30' })
    await next()
    if (c.res.status !== 200) return
    const corpo = new Uint8Array(await c.res.clone().arrayBuffer())
    const cabecalhos: Record<string, string> = {}
    for (const n of ['content-type', 'content-disposition']) if (c.res.headers.has(n)) cabecalhos[n] = c.res.headers.get(n)!
    memoria.guardar(chave, { corpo, cabecalhos })
  })
  app.onError((err, c) => {
    if (err instanceof Recusa) return c.json({ erro: err.message }, err.status)
    // O caminho da conferência de certificado traz o código digitado: o registro guarda a rota, não o código.
    console.error('[api]', c.req.path.replace(/(\/premio\/certificado\/).+$/, '$1[código]'), err)
    return c.json({ erro: 'Erro interno.' }, 500)
  })
  app.notFound((c) => c.json({ erro: 'Endereço não encontrado.' }, 404))

  app.get('/', (c) => c.json({ nome: CONFIG.nome, site: CONFIG.siteUrl, codigo: `${CONFIG.siteUrl}/codigo/`, metodologia: `${CONFIG.siteUrl}/metodologia/` }))

  app.get('/health', (c) => {
    const leg = legislaturaCorrente(ctx.relogio)
    const r = rankingVigente(ctx.rankings, leg.numero)
    const dias = r ? (Date.now() - Date.parse(r.calculadoEm)) / 86_400_000 : null
    return c.json({ ok: true, legislatura: leg.numero, calculadoEm: r?.calculadoEm ?? null, metodologia: r?.metodologia ?? null, total: r?.total ?? 0, atrasado: dias === null || dias > DIAS_ATRASO }, 200, { 'Cache-Control': 'no-store' })
  })

  app.get('/api/legislatura', (c) => {
    const leg = legislaturaCorrente(ctx.relogio)
    const regua = reguaNoAr(leg)
    const anteriores = (ctx.rankings.prepare(`SELECT DISTINCT legislatura AS n FROM rankings WHERE legislatura < ? ORDER BY n DESC`).all(leg.numero) as { n: number }[]).map((r) => legislatura(r.n))
    const r: RespostaLegislatura = {
      corrente: {
        numero: leg.numero, inicio: leg.inicio, fim: leg.fim, anos: leg.anos, rotulo: leg.rotulo, fase: regua.fase, publicaNota: regua.publicaNota,
        mesesMinReferencia: regua.mesesMinReferencia, mesesMinPosicao: regua.mesesMinPosicao, notaAPartirDe: notaAPartirDe(leg),
      },
      arquivadas: anteriores.map((l) => {
        const a = arquivada(l.numero)
        return {
          numero: l.numero, inicio: l.inicio, fim: l.fim, status: a?.status ?? 'fechando', fechadaEm: a?.fechadaEm ?? null,
          rankingSha256: a?.rankingSha256 ?? null, csvSha256: a?.csvSha256 ?? null, fechamentoPrevisto: fechamentoPrevisto(l),
        }
      }),
    }
    return c.json(r)
  })

  app.get('/api/ranking', (c) => {
    const leg = daConsulta(c)
    const r = rankingVigente(ctx.rankings, leg.numero)
    const corpo: RespostaRanking = {
      ...envelope(leg), metodologia: r?.metodologia ?? null, calculadoEm: r?.calculadoEm ?? null, dadosAte: r?.dadosAte ?? null,
      total: r?.total ?? 0, comPosicao: r?.comPosicao ?? 0, data: r ? linhas(r) : [],
    }
    return c.json(corpo)
  })

  app.get('/api/ranking.csv', (c) => {
    const leg = daConsulta(c)
    const r = rankingVigente(ctx.rankings, leg.numero)
    if (!r) throw new Recusa(404, 'Ainda não há planilha desta legislatura.')
    const guardado = ctx.rankings.prepare(`SELECT conteudo FROM arquivos WHERE legislatura = ? AND chave = 'csv'`).get(leg.numero) as { conteudo: string } | undefined
    const csv = guardado?.conteudo ?? montarCsv(linhas(r), { ...r, legislatura: leg.numero })
    return c.body(csv, 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="observatorio-da-camara-L${leg.numero}-${r.dadosAte}.csv"` })
  })

  app.get('/api/fontes', (c) => {
    const leg = daConsulta(c)
    const db = ctx.fontes(leg.numero)
    return c.json({ legislatura: leg.numero, data: db ? consultas.fontesColetadas(db) : [] })
  })

  app.get('/api/deputado/:id', (c) => {
    const { leg, ranking, fontes, linha, id } = alvo(c)
    const comPosicao = linhas(ranking).filter((l) => l.posicao !== null && l.dimensoes)
    const media = (d: Dimensao) => Math.round((10 * comPosicao.reduce((a, l) => a + l.dimensoes![d], 0)) / comPosicao.length) / 10
    const { notaBruta, ...detalhe } = linha.detalhe
    const corpo: RespostaDeputado = {
      ...linha.avaliacao, ...envelope(leg), metodologia: ranking.metodologia, calculadoEm: ranking.calculadoEm, dadosAte: ranking.dadosAte, comPosicao: ranking.comPosicao, notaBruta,
      medias: comPosicao.length > 0 ? { produtividade: media('produtividade'), efetividade: media('efetividade'), participacao: media('participacao'), fiscalizacao: media('fiscalizacao'), cota: media('cota') } : null,
      detalhe: { ...detalhe, cargos: consultas.cargos(fontes, id) },
      perfil: consultas.perfil(fontes, id),
    }
    return c.json(corpo)
  })

  /** Junta à fatia o que toda lista do perfil traz. */
  const lista = <T extends object>(a: ReturnType<typeof alvo>, p: consultas.Pagina, fonte: string, coleta: [string, string?], f: T) =>
    ({ legislatura: a.leg.numero, ...p, fonte, coletadoEm: consultas.coletadoEm(a.fontes, ...coleta), ...f })

  app.get('/api/deputado/:id/proposicoes', (c) => {
    const a = alvo(c)
    const p = pagina(c)
    const tipo = c.req.query('tipo') || undefined
    if (tipo && !(TIPOS_NORMATIVOS as readonly string[]).includes(tipo)) throw new Recusa(400, `Parâmetro "tipo" deve ser ${TIPOS_NORMATIVOS.join(', ')}.`)
    const etapa = c.req.query('etapa') ? inteiro(c, 'etapa', 0, 0, 4) as Etapa : undefined
    return c.json(lista(a, p, LOTE, ['proposicoes'], consultas.proposicoes(a.fontes, a.id, a.janela, p, { tipo, etapa })))
  })
  app.get('/api/deputado/:id/relatorias', (c) => {
    const a = alvo(c)
    const p = pagina(c)
    return c.json(lista(a, p, LOTE, ['proposicoes'], consultas.relatorias(a.fontes, a.id, a.janela, p)))
  })
  app.get('/api/deputado/:id/votacoes', (c) => {
    const a = alvo(c)
    const p = pagina(c)
    const qual = ano(c, a.janela)
    return c.json(lista(a, p, LOTE, ['votacoesVotos'], { ano: qual, ...consultas.votacoes(a.fontes, a.id, a.janela, a.linha.detalhe.exercicio, p, qual) }))
  })
  app.get('/api/deputado/:id/comissoes', (c) => {
    const a = alvo(c)
    const p = pagina(c)
    return c.json(lista(a, p, LOTE, ['orgaosDeputados'], consultas.comissoes(a.fontes, a.id, a.janela, p)))
  })
  app.get('/api/deputado/:id/fiscalizacao', (c) => {
    const a = alvo(c)
    const p = pagina(c)
    return c.json(lista(a, p, LOTE, ['proposicoes'], consultas.fiscalizacao(a.fontes, a.id, a.janela, p)))
  })
  app.get('/api/deputado/:id/discursos', (c) => {
    const a = alvo(c)
    const p = pagina(c)
    return c.json(lista(a, p, `${API_URL}/deputados/${a.id}/discursos`, ['discursos', String(a.id)], consultas.discursos(a.fontes, a.id, a.janela, p, ano(c, a.janela))))
  })
  app.get('/api/deputado/:id/despesas', (c) => {
    const a = alvo(c)
    const p = pagina(c)
    const qual = ano(c, a.janela)
    const tipo = c.req.query('tipo')?.slice(0, 200) || undefined
    const dep = { id: a.id, uf: a.linha.avaliacao.uf, exercicio: a.linha.detalhe.exercicio }
    return c.json(lista(a, p, `${API_URL}/deputados/${a.id}/despesas?ano=${qual}`, ['despesas', `${a.id}:${qual}`], { ano: qual, ...consultas.despesas(a.fontes, dep, a.janela, p, qual, tipo) }))
  })

  app.get('/api/premio', (c) => {
    const premio = premioDivulgado(ctx.rankings, daConsulta(c).numero)
    if (!premio) throw new Recusa(404, 'O resultado do prêmio desta legislatura não está divulgado.')
    return c.json(premio)
  })
  // A planilha gravada com a edição, como está: só existe para o público depois da divulgação.
  app.get('/api/premio.csv', (c) => {
    const leg = daConsulta(c)
    const planilha = premioDivulgado(ctx.rankings, leg.numero) ? lerPlanilha(ctx.rankings, leg.numero) : null
    if (!planilha) throw new Recusa(404, 'Não há planilha do prêmio divulgada para esta legislatura.')
    return c.body(planilha.conteudo, 200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="premio-observatorio-da-camara-L${leg.numero}.csv"` })
  })
  app.get('/api/premio/certificado/:codigo', (c) => {
    const codigo = normalizarCodigo(c.req.param('codigo'))
    if (!codigo) throw new Recusa(400, 'Código de certificado inválido.')
    const certificado = certificadoDivulgado(ctx.rankings, codigo, ctx.segredoDoSelo)
    if (!certificado) throw new Recusa(404, 'Nenhum certificado divulgado tem este código.')
    return c.json(certificado)
  })
  // O arquivo como foi emitido. Só com o código, só de edição divulgada e só se vale: revogado ou adulterado não é entregue.
  app.get('/api/premio/certificado/:codigo/pdf', (c) => {
    const codigo = normalizarCodigo(c.req.param('codigo'))
    if (!codigo) throw new Recusa(400, 'Código de certificado inválido.')
    const valido = certificadoDivulgado(ctx.rankings, codigo, ctx.segredoDoSelo)?.situacao === 'valido'
    const pdf = valido ? pdfDoCertificado(ctx.rankings, codigo) : null
    if (!pdf) throw new Recusa(404, 'Nenhum certificado válido tem este código.')
    return c.body(new Uint8Array(pdf), 200, {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${nomeDoArquivo(lerCertificado(ctx.rankings, codigo)!.dados)}"`,
    })
  })

  return app
}
