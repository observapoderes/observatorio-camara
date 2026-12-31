/**
 * Envio dos certificados aos gabinetes pelo Resend (API HTTP): quem recebe, o registro de cada tentativa e o pedido.
 *
 * Um e-mail por premiado e por remessa, para o endereço institucional que a Câmara publica. Quem não tem endereço lá só recebe
 * por `enviarAvulso`, um de cada vez, em endereço público informado à mão. A linha entra em `premio_envios`
 * como 'enviando' antes do pedido e vira 'aceito' ou 'falhou' com a resposta. Sem resposta clara (queda de rede,
 * prazo esgotado, erro 5xx, 409 da chave de idempotência), a linha continua 'enviando': é o resultado incerto, que
 * ocupa a vaga do envio oficial e só se repete a pedido, com a mesma chave de idempotência.
 *
 * Do provedor (resend.com/docs/api-reference, lido em 24/12/2026): `POST /emails` com `Authorization: Bearer`;
 * `Idempotency-Key` de até 256 caracteres, guardada por 24 horas; a mesma chave com outro corpo responde 409;
 * cota e ritmo respondem 429; a cota diária volta à meia-noite UTC; os anexos somam até 40 MB depois do Base64.
 */
import { createHash } from 'node:crypto'
import { CONFIG } from '../config'
import type { BancoFontes } from '../fontes/banco'
import type { BancoRankings } from '../rankings/banco'
import { agora, type Relogio } from '../services/legislatura'
import { lugarDoCertificado, nomeDoArquivo } from './certificado-dados'
import { certificadosDaEdicao, lerEdicao, pdfDoCertificado, type Certificado, type Edicao } from './edicoes'
import { montarEmail, type Email } from './email'
import type { DadosCertificado } from './tipos'

/** O único domínio que recebe o envio em fila. */
export const DOMINIO_OFICIAL = '@camara.leg.br'
/** Pausa entre uma mensagem e a seguinte. */
export const PAUSA_MS = 1000
/** Quanto se espera a resposta do provedor. */
export const PRAZO_MS = 60_000
/** Plano gratuito do provedor: e-mails por dia, somados aos do outro projeto do mesmo domínio. */
export const COTA_DIARIA = 100
/** Mensagens por execução quando `--limite` não vem: metade da cota do dia. */
export const LIMITE_PADRAO = 50
/** O provedor guarda a chave de idempotência por 24 horas; a repetição do incerto para uma hora antes. */
export const JANELA_DE_REPETICAO_MS = 23 * 3_600_000
/** Envio mais novo que isto pode estar em curso em outro processo. */
export const ESPERA_MINIMA_MS = 2 * PRAZO_MS
const TETO_DOS_ANEXOS = 40 * 1024 * 1024
const FALHAS_SEGUIDAS = 3

/**
 * O que uma mensagem leva: 'vencedores', os certificados de primeiro lugar; 'podio', o de segundo ou terceiro lugar no
 * Grande Prêmio, emitido depois. Cada remessa tem fila, registro e chave de idempotência próprios: enviar uma não alcança a outra.
 */
export type Remessa = 'vencedores' | 'podio'
const remessaDoCertificado = (d: DadosCertificado): Remessa => (lugarDoCertificado(d) === 1 ? 'vencedores' : 'podio')

export interface Envio {
  id: number
  edicaoId: string
  deputadoId: number
  destinatario: string
  tipo: 'prova' | 'oficial'
  remessa: Remessa
  status: 'enviando' | 'aceito' | 'falhou'
  provedorId: string | null
  erro: string | null
  iniciadoEm: string
  concluidoEm: string | null
}
interface LinhaEnvio {
  id: number; edicao_id: string; deputado_id: number; destinatario: string; tipo: Envio['tipo']; status: Envio['status']
  provedor_id: string | null; erro: string | null; iniciado_em: string; concluido_em: string | null
  /** Ausente em banco aberto só para leitura antes de ganhar a coluna. */
  remessa?: Remessa
}

/** Todas as tentativas da edição, oficiais e de prova, na ordem em que foram feitas. */
export const enviosDaEdicao = (db: BancoRankings, edicaoId: string): Envio[] =>
  (db.prepare(`SELECT * FROM premio_envios WHERE edicao_id = ? ORDER BY id`).all(edicaoId) as LinhaEnvio[]).map((r) => ({
    id: r.id, edicaoId: r.edicao_id, deputadoId: r.deputado_id, destinatario: r.destinatario, tipo: r.tipo, remessa: r.remessa ?? 'vencedores', status: r.status,
    provedorId: r.provedor_id, erro: r.erro, iniciadoEm: r.iniciado_em, concluidoEm: r.concluido_em,
  }))

const OFICIAL = /^[a-z0-9][a-z0-9._+-]*@camara\.leg\.br$/

/** O e-mail publicado pela Câmara, se for um endereço só e de @camara.leg.br; senão, nulo. */
export function enderecoOficial(publicado: string | null | undefined): string | null {
  const e = (publicado ?? '').trim().toLowerCase()
  return OFICIAL.test(e) ? e : null
}

const SIMPLES = /^[^\s@<>(),;:"'\\]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/i

/** Endereço de conferência da prova: um só, e nunca da Câmara. */
export function enderecoDeProva(bruto: string): string {
  const e = bruto.trim()
  if (!SIMPLES.test(e)) throw new Error('a prova precisa de um endereço de e-mail, um só')
  if (/[@.]camara\.leg\.br$/i.test(e)) throw new Error('a prova não vai a endereço da Câmara: use um endereço de conferência')
  return e
}

/** Endereço do envio avulso: um só, e nunca da Câmara, que é o caminho da fila. */
export function enderecoAvulso(bruto: string): string {
  const e = bruto.trim().toLowerCase()
  if (!SIMPLES.test(e)) throw new Error('o envio avulso precisa de um endereço de e-mail, um só')
  if (/[@.]camara\.leg\.br$/.test(e)) throw new Error('o envio avulso não vai a endereço da Câmara: esse sai do cadastro, por "enviar"')
  return e
}

export type Situacao = 'pendente' | 'enviado' | 'incerto' | 'sem-endereco'

export interface Gabinete {
  deputadoId: number
  nome: string
  partido: string
  uf: string
  /** Os certificados válidos do premiado na remessa, na ordem das categorias. Revogado não entra. */
  certificados: Certificado[]
  endereco: string | null
  /** Por que não há endereço oficial; nulo quando há. */
  semEndereco: string | null
  situacao: Situacao
  /** O envio oficial que decide a situação: o aceito, o incerto ou, no pendente, a última falha. */
  envio: Envio | null
  /** Quando saiu o primeiro pedido oficial ao gabinete nesta remessa, com qualquer resultado; nulo sem pedido. */
  primeiroPedidoEm: string | null
  /** Na remessa do pódio, quando o provedor aceitou a mensagem dos primeiros lugares do mesmo gabinete; nulo se não houve. */
  anterior: string | null
}
export interface Plano { edicao: Edicao; remessa: Remessa; gabinetes: Gabinete[]; envios: Envio[] }

/** Quem receberia, com o quê e em que pé está, numa das remessas da edição. Não usa rede e não grava nada. */
export function planejar(rankings: BancoRankings, fontes: BancoFontes, edicaoId: string, remessa: Remessa = 'vencedores'): Plano {
  const edicao = lerEdicao(rankings, edicaoId)
  if (!edicao) throw new Error(`a edição ${edicaoId} não foi apurada`)
  const todos = enviosDaEdicao(rankings, edicaoId)
  const envios = todos.filter((e) => e.remessa === remessa)
  const porDeputado = new Map<number, Certificado[]>()
  for (const c of certificadosDaEdicao(rankings, edicaoId)) {
    if (c.revogadoEm || remessaDoCertificado(c.dados) !== remessa) continue
    const id = c.dados.premiado.deputadoId
    porDeputado.set(id, [...(porDeputado.get(id) ?? []), c])
  }
  const email = fontes.prepare(`SELECT email FROM deputados WHERE id = ?`)
  const gabinetes = [...porDeputado].map(([deputadoId, certificados]): Gabinete => {
    const { nome, partido, uf } = certificados[0].dados.premiado
    const publicado = ((email.get(deputadoId) as { email: string | null } | undefined)?.email ?? '').trim()
    const endereco = enderecoOficial(publicado)
    const semEndereco = endereco ? null : publicado ? `o e-mail publicado não é de ${DOMINIO_OFICIAL}` : 'sem e-mail publicado pela Câmara'
    const oficiais = envios.filter((e) => e.tipo === 'oficial' && e.deputadoId === deputadoId)
    const aceito = oficiais.find((e) => e.status === 'aceito')
    const incerto = oficiais.find((e) => e.status === 'enviando')
    const situacao: Situacao = aceito ? 'enviado' : incerto ? 'incerto' : endereco ? 'pendente' : 'sem-endereco'
    const primeiroPedidoEm = oficiais.reduce<string | null>((m, e) => (m === null || e.iniciadoEm < m ? e.iniciadoEm : m), null)
    const anterior = remessa === 'podio'
      ? todos.find((e) => e.remessa === 'vencedores' && e.tipo === 'oficial' && e.status === 'aceito' && e.deputadoId === deputadoId)?.concluidoEm ?? null
      : null
    return {
      deputadoId, nome, partido, uf, certificados, endereco, semEndereco, situacao, envio: aceito ?? incerto ?? oficiais.at(-1) ?? null, primeiroPedidoEm, anterior,
    }
  })
  return { edicao, remessa, gabinetes, envios }
}

/**
 * Incerto que dá para repetir: tem endereço, não está em curso e a chave de idempotência ainda vale no provedor.
 *
 * A chave é a mesma em todo pedido oficial ao gabinete, e daqui não se sabe em qual deles o provedor começou a
 * contar as 24 horas. Por isso a janela conta do primeiro pedido oficial da edição, com qualquer resultado, e não
 * da tentativa incerta: contada da última, uma repetição em cadeia passaria do prazo da chave e a mensagem que já
 * tivesse saído sairia de novo. Fora da janela, o caso se fecha pelo painel do provedor, com `resolver`.
 */
export function repetivel(g: Gabinete, instante: number): boolean {
  if (g.situacao !== 'incerto' || !g.endereco || !g.envio) return false
  const emCurso = instante - Date.parse(g.envio.iniciadoEm) < ESPERA_MINIMA_MS
  const desdeOPrimeiro = instante - Date.parse(g.primeiroPedidoEm ?? g.envio.iniciadoEm)
  return !emCurso && desdeOPrimeiro <= JANELA_DE_REPETICAO_MS
}

/** A fila do envio oficial: os pendentes e, a pedido, os incertos repetíveis antes deles. */
export function filaDeEnvio(plano: Plano, instante: number, repetirIncertos = false): Gabinete[] {
  const pendentes = plano.gabinetes.filter((g) => g.situacao === 'pendente')
  return repetirIncertos ? [...plano.gabinetes.filter((g) => repetivel(g, instante)), ...pendentes] : pendentes
}

/** Fixa por edição, deputado e remessa: o provedor não entrega duas vezes o pedido que chegar repetido em 24 horas. */
export const chaveDeIdempotencia = (edicaoId: string, deputadoId: number, remessa: Remessa = 'vencedores'): string =>
  `premio-camara/${edicaoId}/oficial/${deputadoId}${remessa === 'podio' ? '/podio' : ''}`

export interface Anexo { codigo: string; nome: string; pdf: Buffer }
export interface Mensagem { de: string; para: string; resposta: string; email: Email; anexos: Anexo[]; cabecalhos: Record<string, string> }

/** O e-mail de um premiado, com os PDFs lidos do banco e conferidos com o hash da emissão. */
export function montarMensagem(rankings: BancoRankings, g: Gabinete, para: string, o: { prova?: boolean } = {}): Mensagem {
  const anexos = g.certificados.map((c): Anexo => {
    const pdf = pdfDoCertificado(rankings, c.codigo)
    if (!pdf || pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error(`o certificado ${c.codigo} está sem PDF no banco`)
    if (createHash('sha256').update(pdf).digest('hex') !== c.pdfSha256) throw new Error(`o PDF do certificado ${c.codigo} não bate com o SHA-256 da emissão`)
    return { codigo: c.codigo, nome: nomeDoArquivo(c.dados), pdf }
  })
  if (new Set(anexos.map((a) => a.nome)).size !== anexos.length) throw new Error(`dois anexos de ${g.nome} sairiam com o mesmo nome`)
  if (anexos.reduce((s, a) => s + Math.ceil(a.pdf.length / 3) * 4, 0) > TETO_DOS_ANEXOS) throw new Error(`os anexos de ${g.nome} passam de 40 MB, o teto do provedor`)
  return {
    de: CONFIG.emailRemetente,
    para,
    resposta: CONFIG.emailResposta,
    email: montarEmail(g.certificados.map((c) => c.dados), { ...o, anterior: g.anterior }),
    anexos,
    cabecalhos: { 'List-Unsubscribe': `<mailto:${CONFIG.emailResposta}?subject=${encodeURIComponent('Não receber mensagens')}>` },
  }
}

/** O corpo JSON do pedido. Um destinatário, sem cópia nem cópia oculta. */
export function corpoDoPedido(m: Mensagem, etiquetas: Record<string, string> = {}) {
  return {
    from: m.de,
    to: [m.para],
    reply_to: m.resposta,
    subject: m.email.assunto,
    html: m.email.html,
    text: m.email.texto,
    attachments: m.anexos.map((a) => ({ filename: a.nome, content: a.pdf.toString('base64'), content_type: 'application/pdf' })),
    headers: m.cabecalhos,
    // Separam, no painel do provedor, estes envios dos do outro projeto. Só letras, números, traço e sublinhado.
    tags: Object.entries(etiquetas).map(([name, value]) => ({ name, value: value.replace(/[^A-Za-z0-9_-]/g, '-') })),
  }
}

export interface Provedor { url: string; chave: string; prazoMs?: number }

export type Resultado =
  | { tipo: 'aceito'; id: string }
  /** O provedor respondeu que não enviou. `parar` diz por que a fila não deve seguir; nulo se o problema é só desta mensagem. */
  | { tipo: 'falhou'; erro: string; parar: string | null }
  /** Não dá para saber se saiu. `orientado` marca o erro que já diz como fechar o caso. */
  | { tipo: 'incerto'; erro: string; orientado?: true }

/** Texto que vai a registro e a tela: uma linha, curto e sem a chave, mesmo que a resposta a devolva. */
const limpar = (s: string, chave: string): string =>
  (chave ? s.split(chave).join('[chave]') : s).replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, 300)

/** O que o 409 pede: quem diz se a mensagem saiu é o painel do provedor, e o caso se fecha à mão. */
const FECHAR_409 = 'o provedor já recebeu um pedido com esta chave de idempotência: confira no painel do provedor se a mensagem saiu e feche com "resolver"'

/** Faz o pedido e classifica a resposta. Não repete nada sozinho. */
export async function pedir(p: Provedor, corpo: unknown, idempotencia: string): Promise<Resultado> {
  const prazo = p.prazoMs ?? PRAZO_MS
  let resposta: Response
  try {
    resposta = await fetch(`${p.url}/emails`, {
      method: 'POST',
      // Redirecionamento não é seguido: a chave só vai ao endereço configurado.
      redirect: 'manual',
      signal: AbortSignal.timeout(prazo),
      headers: {
        Authorization: `Bearer ${p.chave}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencia,
        'User-Agent': 'observatorio-camara',
      },
      body: JSON.stringify(corpo),
    })
  } catch (e) {
    const nome = e instanceof Error ? e.name : ''
    const causa = e instanceof Error ? (e.cause as { code?: unknown } | undefined)?.code : undefined
    return {
      tipo: 'incerto',
      erro: nome === 'TimeoutError' || nome === 'AbortError'
        ? `sem resposta do provedor em ${prazo / 1000} s`
        : limpar(`a conexão com o provedor caiu antes da resposta${typeof causa === 'string' ? ` (${causa})` : ''}`, p.chave),
    }
  }
  const status = resposta.status
  let bruto = ''
  try { bruto = await resposta.text() } catch { /* o status já chegou; o corpo fica vazio */ }
  // A documentação não fixa o corpo do erro: `name` e `message` são lidos se vierem, e a decisão sai do status.
  let nome = ''
  let mensagem = ''
  let id: unknown
  try {
    const j = JSON.parse(bruto) as { id?: unknown; name?: unknown; message?: unknown }
    id = j.id
    if (typeof j.name === 'string') nome = j.name
    if (typeof j.message === 'string') mensagem = j.message
  } catch { /* corpo que não é JSON */ }

  if (status >= 200 && status < 300) {
    return typeof id === 'string' && id ? { tipo: 'aceito', id: limpar(id, p.chave) } : { tipo: 'incerto', erro: `resposta ${status} sem o id da mensagem` }
  }
  const rotulo = limpar(`${status}${nome ? ` ${nome}` : ''}`, p.chave)
  const erro = limpar(`${status}${nome ? ` ${nome}` : ''}: ${mensagem || bruto || 'sem corpo'}`, p.chave)
  // Todo 409 é da chave de idempotência: o provedor já recebeu um pedido com ela, ainda em curso
  // (concurrent_idempotent_requests) ou com outro corpo (invalid_idempotent_request). Nos dois casos o primeiro pedido
  // chegou lá e daqui não se sabe se a mensagem saiu. Como falha, o gabinete voltaria a pendente e, vencida a chave,
  // receberia o e-mail de novo.
  if (status === 409) return { tipo: 'incerto', erro: `${erro.slice(0, 150)}; ${FECHAR_409}`, orientado: true }
  if (status >= 500) return { tipo: 'incerto', erro }
  if (status === 429) {
    return {
      tipo: 'falhou', erro,
      parar: `o provedor recusou por cota ou ritmo (${rotulo}). A cota é de ${COTA_DIARIA} e-mails por dia, somados aos do outro projeto do domínio, e volta à meia-noite UTC (21h de Brasília)`,
    }
  }
  if (status === 401 || status === 403) return { tipo: 'falhou', erro, parar: `o provedor recusou a chave ou o remetente (${rotulo})` }
  if (status < 400 || status === 404 || status === 405) return { tipo: 'falhou', erro, parar: `o endereço do provedor não é o da API de envio (${rotulo}): confira RESEND_URL` }
  return { tipo: 'falhou', erro, parar: null }
}

/** Grava a linha 'enviando'. Devolve nulo se o envio oficial do deputado já está aceito ou em curso. */
function abrir(db: BancoRankings, e: Pick<Envio, 'edicaoId' | 'deputadoId' | 'destinatario' | 'tipo' | 'remessa'>, quando: string, repetir: boolean): number | null {
  try {
    return db.transaction(() => {
      if (repetir) {
        db.prepare(
          `UPDATE premio_envios SET status = 'falhou', erro = coalesce(erro, 'incerto: sem resposta registrada') || '; repetido com a mesma chave', concluido_em = ?
           WHERE edicao_id = ? AND deputado_id = ? AND remessa = ? AND tipo = 'oficial' AND status = 'enviando'`,
        ).run(quando, e.edicaoId, e.deputadoId, e.remessa)
      }
      const r = db.prepare(`INSERT INTO premio_envios (edicao_id, deputado_id, destinatario, tipo, remessa, status, iniciado_em) VALUES (?, ?, ?, ?, ?, 'enviando', ?)`)
        .run(e.edicaoId, e.deputadoId, e.destinatario, e.tipo, e.remessa, quando)
      return Number(r.lastInsertRowid)
    }).immediate()
  } catch (err) {
    if ((err as { code?: string }).code === 'SQLITE_CONSTRAINT_UNIQUE') return null
    throw err
  }
}

/** Fecha a linha com a resposta. O incerto continua 'enviando', com o motivo. */
function fechar(db: BancoRankings, id: number, r: Resultado, quando: string): void {
  if (r.tipo === 'aceito') {
    db.prepare(`UPDATE premio_envios SET status = 'aceito', provedor_id = ?, concluido_em = ? WHERE id = ? AND status = 'enviando'`).run(r.id, quando, id)
  } else if (r.tipo === 'falhou') {
    db.prepare(`UPDATE premio_envios SET status = 'falhou', erro = ?, concluido_em = ? WHERE id = ? AND status = 'enviando'`).run(r.erro, quando, id)
  } else {
    db.prepare(`UPDATE premio_envios SET erro = ? WHERE id = ? AND status = 'enviando'`).run(`incerto: ${r.erro}`, id)
  }
}

export interface Contexto {
  rankings: BancoRankings
  fontes: BancoFontes
  edicaoId: string
  /** Sem ela, a dos primeiros lugares. */
  remessa?: Remessa
  relogio: Relogio
  provedor: Provedor
  /** Recebe uma linha por mensagem tratada. */
  dizer?: (linha: string) => void
  /** A pausa entre mensagens; os testes trocam por uma que não espera. */
  esperar?: (ms: number) => Promise<void>
}

/** O e-mail aponta para /premiacao/ e para a verificação do código, que só respondem depois da divulgação. */
function exigirDivulgada(e: Edicao): void {
  if (e.status !== 'divulgada') throw new Error(`a edição ${e.id} está ${e.status}: o e-mail só sai depois de divulgada`)
}

async function enviarUm(c: Contexto, g: Gabinete, para: string, tipo: Envio['tipo'], repetir: boolean): Promise<Resultado | null> {
  // Montar antes de registrar: PDF que falta ou não bate interrompe sem deixar linha aberta.
  const mensagem = montarMensagem(c.rankings, g, para, { prova: tipo === 'prova' })
  const remessa = c.remessa ?? 'vencedores'
  const id = abrir(c.rankings, { edicaoId: c.edicaoId, deputadoId: g.deputadoId, destinatario: para, tipo, remessa }, agora(c.relogio).toISOString(), repetir)
  if (id === null) return null
  // A prova tem chave própria, por tentativa: não ocupa a do envio oficial.
  const chave = tipo === 'oficial' ? chaveDeIdempotencia(c.edicaoId, g.deputadoId, remessa) : `premio-camara/${c.edicaoId}/prova/${g.deputadoId}/${id}`
  const corpo = corpoDoPedido(mensagem, { projeto: 'observatorio-camara', envio: `premio-${tipo}`, edicao: c.edicaoId, ...(remessa === 'podio' ? { remessa } : {}) })
  const r = await pedir(c.provedor, corpo, chave)
  fechar(c.rankings, id, r, agora(c.relogio).toISOString())
  return r
}

export interface Resumo { naFila: number; aceitos: number; falhas: number; incertos: number; pulados: number; parouPor: string | null }

/**
 * Envio oficial, uma mensagem por vez. Só anda se `confirmar` for o tamanho da fila que `lista` mostrou.
 * Para na hora em cota, chave recusada, resultado incerto ou três falhas seguidas.
 */
export async function enviarOficiais(c: Contexto, o: { confirmar: number; limite?: number; repetirIncertos?: boolean }): Promise<Resumo> {
  const plano = planejar(c.rankings, c.fontes, c.edicaoId, c.remessa)
  exigirDivulgada(plano.edicao)
  const fila = filaDeEnvio(plano, agora(c.relogio).getTime(), o.repetirIncertos ?? false)
  if (!Number.isInteger(o.confirmar) || o.confirmar !== fila.length) {
    throw new Error(`a confirmação não bate: há ${fila.length} ${fila.length === 1 ? 'gabinete' : 'gabinetes'} na fila e veio ${o.confirmar}. Rode "lista" e confira`)
  }
  const limite = o.limite ?? LIMITE_PADRAO
  if (!Number.isInteger(limite) || limite < 1 || limite > COTA_DIARIA) throw new Error(`o limite por execução vai de 1 a ${COTA_DIARIA}, a cota diária do provedor`)
  const dizer = c.dizer ?? (() => undefined)
  const esperar = c.esperar ?? ((ms: number) => new Promise<void>((ok) => { setTimeout(ok, ms) }))
  const resumo: Resumo = { naFila: fila.length, aceitos: 0, falhas: 0, incertos: 0, pulados: 0, parouPor: null }
  let seguidas = 0
  for (const [i, g] of fila.slice(0, limite).entries()) {
    if (i > 0) await esperar(PAUSA_MS)
    const quem = `${g.nome} (${g.partido}-${g.uf}), ${g.endereco}`
    const r = await enviarUm(c, g, g.endereco!, 'oficial', g.situacao === 'incerto')
    if (r === null) {
      resumo.pulados++
      dizer(`${quem}: já há envio aceito ou em curso; não foi repetido`)
    } else if (r.tipo === 'aceito') {
      resumo.aceitos++
      seguidas = 0
      dizer(`${quem}: aceito pelo provedor (${r.id})`)
    } else if (r.tipo === 'incerto') {
      resumo.incertos++
      dizer(`${quem}: resultado incerto (${r.erro})`)
      resumo.parouPor = `resultado incerto no envio a ${g.nome}: ${r.erro}${r.orientado ? '' : '. Confira no painel do provedor antes de repetir'}`
      break
    } else {
      resumo.falhas++
      seguidas++
      dizer(`${quem}: falhou (${r.erro})`)
      if (r.parar) { resumo.parouPor = r.parar; break }
      if (seguidas >= FALHAS_SEGUIDAS) { resumo.parouPor = `${FALHAS_SEGUIDAS} falhas seguidas`; break }
    }
  }
  return resumo
}

/** Envia o e-mail de um premiado a um endereço de conferência, com a faixa "PROVA". Fica registrado como prova e não conta como envio oficial. */
export async function enviarProva(c: Contexto, deputadoId: number, para: string): Promise<Resultado> {
  const destino = enderecoDeProva(para)
  const plano = planejar(c.rankings, c.fontes, c.edicaoId, c.remessa)
  exigirDivulgada(plano.edicao)
  const g = plano.gabinetes.find((x) => x.deputadoId === deputadoId)
  if (!g) throw new Error(`o deputado ${deputadoId} não tem certificado válido na edição ${c.edicaoId}, nesta remessa`)
  const r = await enviarUm(c, g, destino, 'prova', false)
  if (!r) throw new Error('a prova não foi registrada')
  return r
}

/**
 * Envio oficial a um premiado sem endereço publicado pela Câmara, em endereço público informado à mão. Ocupa a mesma vaga
 * e a mesma chave do envio em fila: quem já recebeu, tem pedido incerto ou tem endereço oficial é recusado antes da rede.
 */
export async function enviarAvulso(c: Contexto, deputadoId: number, para: string): Promise<Resultado> {
  const destino = enderecoAvulso(para)
  const plano = planejar(c.rankings, c.fontes, c.edicaoId, c.remessa)
  exigirDivulgada(plano.edicao)
  const g = plano.gabinetes.find((x) => x.deputadoId === deputadoId)
  if (!g) throw new Error(`o deputado ${deputadoId} não tem certificado válido na edição ${c.edicaoId}, nesta remessa`)
  if (g.situacao !== 'sem-endereco') throw new Error(`${g.nome} está como "${g.situacao}": o envio avulso é só para quem não tem endereço oficial nem envio registrado`)
  const r = await enviarUm(c, g, destino, 'oficial', false)
  if (!r) throw new Error('já há envio aceito ou em curso; não foi repetido')
  return r
}

/**
 * Fecha um resultado incerto depois de conferido no painel do provedor: 'aceito' se a mensagem saiu,
 * 'falhou' se não saiu (o gabinete volta a ficar pendente).
 */
export function resolverIncerto(db: BancoRankings, edicaoId: string, deputadoId: number, como: 'aceito' | 'falhou', relogio: Relogio, provedorId: string | null = null, remessa: Remessa = 'vencedores'): void {
  const r = db.prepare(
    `UPDATE premio_envios SET status = ?, provedor_id = coalesce(?, provedor_id), concluido_em = ?,
       erro = coalesce(erro, 'incerto: sem resposta registrada') || '; conferido à mão: ' || ?
     WHERE edicao_id = ? AND deputado_id = ? AND remessa = ? AND tipo = 'oficial' AND status = 'enviando'`,
  ).run(como, provedorId, agora(relogio).toISOString(), como, edicaoId, deputadoId, remessa)
  if (r.changes !== 1) throw new Error(`não há envio incerto do deputado ${deputadoId} na edição ${edicaoId}`)
}
