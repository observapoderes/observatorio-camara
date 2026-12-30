/**
 * Edição do prêmio, do cálculo à divulgação: apurada, aprovada (com os certificados emitidos) e divulgada.
 * Até a aprovação pode ser apurada de novo; depois dela, categorias e certificados não mudam mais.
 */
import { randomBytes, createHash } from 'node:crypto'
import type { EtapaPelaTramitacao } from '../calculo/etapas'
import { VERSAO } from '../calculo/indice'
import { CONFIG } from '../config'
import type { Avaliacao, CategoriaPremio, CertificadoRevogado, Premiado, RespostaCertificado, RespostaPremio } from '../contrato'
import type { BancoFontes } from '../fontes/banco'
import { sha256, type BancoRankings } from '../rankings/banco'
import { FONTES_EXIGIDAS, montarRanking, type OpcoesCalculo } from '../rankings/calcular'
import { montarCsv } from '../rankings/csv'
import { agora, dataOficialDoPremio, diaBrasilia, hojeBrasilia, reguaVigente, type Legislatura, type Relogio } from '../services/legislatura'
import type { RegistroSituacao } from '../calculo/exercicio'
import { linhaDeCargo, lugarDoCertificado, tratamentoForaDoExercicio } from './certificado-dados'
import { conferirSelo, selar } from './selo'
import { apurar } from './regras'
import type { DadosCertificado } from './tipos'

export type StatusEdicao = 'apurada' | 'aprovada' | 'divulgada'
export type Apuracao = Pick<RespostaPremio, 'titulo' | 'periodo' | 'metodologia' | 'mesesMinReferencia' | 'mesesMinPremio' | 'populacao' | 'categorias'> & {
  /** Propostas cuja etapa veio de evento da tramitação oficial. Fica na edição gravada, para auditoria; a resposta pública não traz. */
  etapasPelaTramitacao?: EtapaPelaTramitacao[]
  /**
   * O arquivo de fontes indicado na apuração, com o SHA-256 dele; ausente quando valeu o banco corrente. Como a lista
   * acima, fica na edição gravada, para auditoria: a resposta pública não traz e o SHA da apuração não o inclui.
   */
  fontes?: OrigemDasFontes
}
/** Só o nome do arquivo, sem a pasta: caminho de máquina não vai para o banco. */
export interface OrigemDasFontes { arquivo: string; sha256: string }
export interface Edicao extends Apuracao {
  id: string
  legislatura: number
  status: StatusEdicao
  sha256: string
  apuradaEm: string
  aprovadaEm: string | null
  divulgadaEm: string | null
}
export interface Certificado {
  codigo: string
  edicaoId: string
  dados: DadosCertificado
  pdfSha256: string
  emitidoEm: string
  revogadoEm: string | null
  motivo: string | null
}
export type GerarCertificado = (dados: DadosCertificado) => Promise<Buffer>

/** Caracteres do SHA-256 da apuração impressos no certificado. */
export const INICIO_SHA = 12

export const idDaEdicao = (leg: Legislatura): string => `L${leg.numero}`

/** Refaz-se com o que a API publica: SHA-256 de `{"categorias":...,"populacao":...}`, na ordem da resposta. */
export const hashDaApuracao = (a: Pick<Apuracao, 'categorias' | 'populacao'>): string =>
  sha256(JSON.stringify({ categorias: a.categorias, populacao: a.populacao }))

interface LinhaEdicao {
  id: string; legislatura: number; status: StatusEdicao; apuracao: string; sha256: string
  apurada_em: string; aprovada_em: string | null; divulgada_em: string | null
}
const paraEdicao = (r: LinhaEdicao): Edicao => ({
  id: r.id, legislatura: r.legislatura, status: r.status, sha256: r.sha256,
  apuradaEm: r.apurada_em, aprovadaEm: r.aprovada_em, divulgadaEm: r.divulgada_em, ...(JSON.parse(r.apuracao) as Apuracao),
})

export function lerEdicao(db: BancoRankings, id: string): Edicao | null {
  const r = db.prepare(`SELECT * FROM premio_edicoes WHERE id = ?`).get(id) as LinhaEdicao | undefined
  return r ? paraEdicao(r) : null
}
function exigir(db: BancoRankings, id: string, status: StatusEdicao, para: string): Edicao {
  const e = lerEdicao(db, id)
  if (!e) throw new Error(`a edição ${id} não foi apurada`)
  if (e.status !== status) throw new Error(`a edição ${id} está ${e.status}: só dá para ${para} a que está ${status}`)
  return e
}

/** Barra a apuração antes do trabalho pesado: edição já aprovada ou data oficial que ainda não terminou. */
export function conferirSePodeApurar(db: BancoRankings, leg: Legislatura, relogio: Relogio): void {
  const e = lerEdicao(db, idDaEdicao(leg))
  if (e && e.status !== 'apurada') throw new Error(`a edição ${e.id} está ${e.status} e não é apurada de novo`)
  const corte = dataOficialDoPremio(leg)
  if (hojeBrasilia(relogio) <= corte) throw new Error(`a data oficial do prêmio da ${leg.rotulo} é ${corte}: apure depois dela`)
}

/** O cálculo aceita coleta velha, porque o ranking diz até quando vão os dados. O prêmio promete ir até a data oficial. */
function conferirColeta(fontes: BancoFontes, corte: string): void {
  const ultima = fontes.prepare(`SELECT max(coletado_em) AS em FROM coletas WHERE fonte = ?`)
  const velhas = FONTES_EXIGIDAS.filter((f) => {
    const { em } = ultima.get(f) as { em: string | null }
    return !em || diaBrasilia(new Date(em)) <= corte
  })
  if (velhas.length > 0) throw new Error(`apuração interrompida: sem coleta depois de ${corte} em ${velhas.join(', ')}`)
}

type OpcoesDaApuracao = Omit<OpcoesCalculo, 'corte'> & { fontes?: OrigemDasFontes }

/**
 * A conta do prêmio: o índice com corte na data oficial, as categorias e a linha de cada deputado avaliado. Não grava edição.
 * `copia` tem de ser cópia descartável do banco das fontes: o cálculo grava nela andamentos e situações vistas.
 * Quem chama coleta antes, na cópia, a tramitação oficial das propostas de `precisamDeTramitacao`; sem ela o cálculo para.
 */
function calcularApuracao(copia: BancoFontes, leg: Legislatura, relogio: Relogio, opcoes: OpcoesDaApuracao): { apuracao: Apuracao; linhas: Avaliacao[] } {
  const { fontes, ...o } = opcoes
  const corte = dataOficialDoPremio(leg)
  if (!o.semConferirFontes) conferirColeta(copia, corte)
  const calculo = montarRanking(copia, leg, relogio, { ...o, corte })
  const linhas: Avaliacao[] = calculo.linhas.map((l) => l.avaliacao)
  const regua = reguaVigente(leg, corte)
  const mesesMinReferencia = regua.mesesMinReferencia!
  const categorias: CategoriaPremio[] = apurar(linhas)
  const apuracao: Apuracao = {
    titulo: `Prêmio ${CONFIG.nome}, ${leg.rotulo}`,
    periodo: { inicio: leg.inicio, fim: corte },
    metodologia: VERSAO,
    mesesMinReferencia,
    mesesMinPremio: regua.mesesMinPosicao!,
    populacao: {
      avaliados: linhas.length,
      referencia: linhas.filter((l) => l.meses >= mesesMinReferencia).length,
      concorrentes: linhas.filter((l) => l.posicao !== null).length,
    },
    categorias,
    etapasPelaTramitacao: calculo.etapasPelaTramitacao ?? [],
    // Só quando a cópia saiu de arquivo indicado por quem apura (`--fontes`).
    ...(fontes ? { fontes } : {}),
  }
  if (apuracao.populacao.concorrentes === 0) throw new Error('apuração sem nenhum concorrente não é gravada')
  return { apuracao, linhas }
}

/** Apura e grava a edição, no lugar da apuração anterior se houver. Sobre `copia`, vale o que está em `calcularApuracao`. */
export function apurarEGravar(copia: BancoFontes, rankings: BancoRankings, leg: Legislatura, relogio: Relogio, opcoes: OpcoesDaApuracao = {}): Edicao {
  conferirSePodeApurar(rankings, leg, relogio)
  const { apuracao } = calcularApuracao(copia, leg, relogio, opcoes)
  // A condição se repete no banco: a edição pode ter sido aprovada enquanto o cálculo rodava.
  const r = rankings.prepare(
    `INSERT INTO premio_edicoes (id, legislatura, status, apuracao, sha256, apurada_em) VALUES (?, ?, 'apurada', ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET apuracao = excluded.apuracao, sha256 = excluded.sha256, apurada_em = excluded.apurada_em WHERE status = 'apurada'`,
  ).run(idDaEdicao(leg), leg.numero, JSON.stringify(apuracao), hashDaApuracao(apuracao), agora(relogio).toISOString())
  if (r.changes !== 1) throw new Error(`a edição ${idDaEdicao(leg)} foi aprovada durante o cálculo e não mudou`)
  return lerEdicao(rankings, idDaEdicao(leg))!
}

/** A chave da planilha do prêmio na tabela `arquivos`, a mesma que guarda a planilha final de cada legislatura. */
const CHAVE_DA_PLANILHA = 'premio-csv'

export interface Planilha { conteudo: string; sha256: string }

/** A planilha gravada de uma edição, ou nulo. */
export function lerPlanilha(db: BancoRankings, legislatura: number): Planilha | null {
  return (db.prepare(`SELECT conteudo, sha256 FROM arquivos WHERE legislatura = ? AND chave = ?`).get(legislatura, CHAVE_DA_PLANILHA) as Planilha | undefined) ?? null
}

/**
 * Grava a planilha do resultado: a nota de cada deputado avaliado, na data oficial, com as colunas da planilha do ranking.
 * As linhas não ficam na edição, então a conta é refeita sobre as mesmas fontes. Só vale se der a apuração gravada, com o
 * mesmo SHA-256; se não der, nada é gravado. A edição e os certificados não mudam. Planilha já gravada não é trocada.
 */
export function gravarPlanilha(copia: BancoFontes, rankings: BancoRankings, leg: Legislatura, relogio: Relogio, opcoes: OpcoesDaApuracao = {}): Planilha {
  const id = idDaEdicao(leg)
  const e = lerEdicao(rankings, id)
  if (!e) throw new Error(`a edição ${id} não foi apurada`)
  if (e.status === 'apurada') throw new Error(`a edição ${id} está apurada e ainda pode mudar: a planilha sai depois da aprovação`)
  const { apuracao, linhas } = calcularApuracao(copia, leg, relogio, opcoes)
  const refeito = hashDaApuracao(apuracao)
  if (refeito !== e.sha256) throw new Error(`a conta refeita deu ${refeito} e a apuração da edição ${id} é ${e.sha256}: a planilha não foi gravada. Indique em --fontes o banco usado na apuração`)
  const conteudo = montarCsv(linhas, { calculadoEm: e.apuradaEm, dadosAte: e.periodo.fim, metodologia: e.metodologia, legislatura: e.legislatura })
  const nova = { conteudo, sha256: sha256(conteudo) }
  rankings.prepare(`INSERT OR IGNORE INTO arquivos (legislatura, chave, conteudo, sha256, gravado_em) VALUES (?, ?, ?, ?, ?)`)
    .run(e.legislatura, CHAVE_DA_PLANILHA, conteudo, nova.sha256, agora(relogio).toISOString())
  const gravada = lerPlanilha(rankings, e.legislatura)!
  if (gravada.sha256 !== nova.sha256) throw new Error(`a edição ${id} já tem planilha, com outro conteúdo (${gravada.sha256}): ela não foi trocada`)
  return gravada
}

/** Base32 de Crockford: sem I, L, O e U, que se confundem no papel. */
const ALFABETO = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'

/** `OC57-` e 8 caracteres sorteados (40 bits). O alfabeto tem 32 letras, então os 5 bits de cada byte não criam viés. */
export function novoCodigo(legislatura: number): string {
  for (;;) {
    const codigo = `OC${legislatura}-${Array.from(randomBytes(8), (b) => ALFABETO[b & 31]).join('')}`
    if (codigo !== codigoDeMinuta(legislatura)) return codigo
  }
}

/** `OC57-00000000`: o código das minutas. Nenhum certificado emitido o recebe, e a consulta não o encontra. */
export const codigoDeMinuta = (legislatura: number): string => `OC${legislatura}-00000000`

/** O código como a pessoa digitou, na forma gravada: caixa, espaços e hífens não importam; O vale 0; I e L valem 1. Nulo se não for código. */
export function normalizarCodigo(bruto: string): string | null {
  const m = /^[O0]C(\d{2})([0-9A-Z]{8})$/.exec(bruto.toUpperCase().replace(/[^0-9A-Z]/g, ''))
  if (!m) return null
  const sorteado = m[2].replace(/O/g, '0').replace(/[IL]/g, '1')
  return sorteado.includes('U') ? null : `OC${m[1]}-${sorteado}`
}

type Concessao = { categoria: CategoriaPremio; premiado: Premiado }
/** Os primeiros lugares, um por categoria com vencedor, na ordem das categorias. */
const vencedores = (e: Edicao): Concessao[] => e.categorias.flatMap((categoria) => categoria.podio.slice(0, 1).map((premiado) => ({ categoria, premiado })))
/** O segundo e o terceiro lugares do Grande Prêmio. As outras categorias só têm certificado de primeiro lugar. */
const podioDoGrandePremio = (e: Edicao): Concessao[] =>
  e.categorias.filter((c) => c.eixo === 'geral').flatMap((categoria) => categoria.podio.slice(1).map((premiado) => ({ categoria, premiado })))

/** O que cada certificado mostra. `fontes` só é lido. */
function dadosDosCertificados(e: Edicao, concessoes: Concessao[], fontes: BancoFontes, emitidoEm: string, codigo: () => string): DadosCertificado[] {
  const naFonte = fontes.prepare(`SELECT sexo FROM deputados WHERE id = ?`)
  const situacoes = fontes.prepare(`SELECT data_hora, situacao FROM historico WHERE deputado_id = ? ORDER BY rowid`)
  const todos: DadosCertificado[] = []
  for (const { categoria: c, premiado: vencedor } of concessoes) {
    // Premiado que o banco não traz é sinal de banco errado: melhor parar do que emitir a linha sem gênero para todos.
    const deputado = naFonte.get(vencedor.deputadoId) as { sexo: string | null } | undefined
    if (!deputado) throw new Error(`o banco das fontes não traz o deputado ${vencedor.deputadoId}, ${vencedor.lugar}º lugar em ${c.titulo}: nada foi emitido`)
    const tratamento = vencedor.emExercicio ? null
      : tratamentoForaDoExercicio(situacoes.all(vencedor.deputadoId) as RegistroSituacao[], { sexo: deputado.sexo, periodo: e.periodo })
    todos.push({
      codigo: codigo(),
      edicao: { id: e.id, legislatura: e.legislatura, titulo: e.titulo, periodo: e.periodo },
      categoria: { id: c.id, eixo: c.eixo, titulo: c.titulo, recorte: c.recorte, concorrentes: c.concorrentes },
      premiado: {
        deputadoId: vencedor.deputadoId, nome: vencedor.nome, partido: vencedor.partido, uf: vencedor.uf,
        meses: vencedor.meses, nota: vencedor.nota, valor: vencedor.valor,
        // O primeiro lugar não leva o campo: certificado já emitido continua com os mesmos dados.
        ...(vencedor.lugar === 2 || vencedor.lugar === 3 ? { lugar: vencedor.lugar } : {}),
      },
      cargo: linhaDeCargo({ uf: vencedor.uf, partido: vencedor.partido, legislatura: e.legislatura, emExercicio: vencedor.emExercicio, sexo: deputado.sexo, tratamento }),
      ...(tratamento ? { tratamento } : {}),
      metodologia: e.metodologia,
      apuracao: e.sha256.slice(0, INICIO_SHA),
      emitidoEm,
    })
  }
  return todos
}

/**
 * Minuta: o que a aprovação gravaria em cada certificado, com o código de zeros, para ver as amostras antes de
 * aprovar. Nada é gravado e a edição continua apurada.
 */
export function dadosDeMinuta(db: BancoRankings, fontes: BancoFontes, id: string, relogio: Relogio): DadosCertificado[] {
  const e = exigir(db, id, 'apurada', 'gerar minuta para')
  if (hashDaApuracao(e) !== e.sha256) throw new Error(`a apuração gravada da edição ${id} não bate com o SHA-256 dela`)
  return dadosDosCertificados(e, vencedores(e), fontes, agora(relogio).toISOString(), () => codigoDeMinuta(e.legislatura))
}

/**
 * Aprova a edição e emite um certificado por categoria, para o primeiro lugar. Se um PDF falhar, nada é gravado.
 * `fontes` só é lido: dele sai o `sexo` de cada vencedor, campo oficial da Câmara, para a linha de cargo do certificado, e o
 * histórico de situação de quem não estava em exercício na data oficial, para o tratamento.
 * O campo não entra na apuração nem em resposta pública: o que fica gravado é a linha pronta.
 */
export async function aprovar(
  db: BancoRankings, fontes: BancoFontes, id: string, relogio: Relogio, gerar: GerarCertificado, o: { segredo?: string | null } = {},
): Promise<Edicao> {
  const e = exigir(db, id, 'apurada', 'aprovar')
  if (hashDaApuracao(e) !== e.sha256) throw new Error(`a apuração gravada da edição ${id} não bate com o SHA-256 dela`)
  const emitidoEm = agora(relogio).toISOString()
  const emitidos = await gerarTodos(dadosDosCertificados(e, vencedores(e), fontes, emitidoEm, () => novoCodigo(e.legislatura)), gerar)
  db.transaction(() => {
    // Gerar os PDFs leva tempo: só vale se a apuração ainda for a que eles mostram.
    const r = db.prepare(`UPDATE premio_edicoes SET status = 'aprovada', aprovada_em = ? WHERE id = ? AND status = 'apurada' AND sha256 = ?`).run(emitidoEm, id, e.sha256)
    if (r.changes !== 1) throw new Error(`a edição ${id} mudou durante a emissão: nada foi gravado`)
    inserirCertificados(db, emitidos, o.segredo)
  }).immediate()
  return lerEdicao(db, id)!
}

/**
 * Emissão complementar: os certificados de segundo e terceiro lugar do Grande Prêmio de uma edição já aprovada ou
 * divulgada. Só acrescenta: a apuração, os certificados de primeiro lugar e os selos deles ficam como estão. Lugar que já
 * tem certificado, mesmo revogado, não ganha outro, então rodar de novo não emite nada. Devolve os emitidos agora.
 *
 * Com selo na edição, exige o segredo dela: a consulta pública responderia "adulterado" para o certificado novo sem selo.
 */
export async function emitirPodio(
  db: BancoRankings, fontes: BancoFontes, id: string, relogio: Relogio, gerar: GerarCertificado, o: { segredo?: string | null } = {},
): Promise<Certificado[]> {
  const e = lerEdicao(db, id)
  if (!e) throw new Error(`a edição ${id} não foi apurada`)
  if (e.status === 'apurada') throw new Error(`a edição ${id} está apurada: os certificados de segundo e terceiro lugar saem depois da aprovação`)
  if (hashDaApuracao(e) !== e.sha256) throw new Error(`a apuração gravada da edição ${id} não bate com o SHA-256 dela`)
  if (o.segredo) {
    const { divergem } = estadoDoSelo(db, id, o.segredo)
    if (divergem.length > 0) throw new Error(`o selo de ${divergem.join(', ')} não confere com o segredo em uso: nada foi emitido`)
  } else if (linhasDoSelo(db, 'edicao_id', id).some((l) => l.selo)) {
    throw new Error(`os certificados da edição ${id} têm selo de integridade e o segredo não foi informado: nada foi emitido`)
  }
  const temCertificado = db.prepare(`SELECT 1 FROM premio_certificados WHERE edicao_id = ? AND categoria_id = ? AND lugar = ?`)
  const falta = (c: Concessao) => temCertificado.get(id, c.categoria.id, c.premiado.lugar) === undefined
  const emitidoEm = agora(relogio).toISOString()
  const emitidos = await gerarTodos(dadosDosCertificados(e, podioDoGrandePremio(e).filter(falta), fontes, emitidoEm, () => novoCodigo(e.legislatura)), gerar)
  db.transaction(() => {
    // Gerar os PDFs leva tempo: outro comando pode ter emitido os mesmos lugares nesse meio.
    if (emitidos.some(({ dados }) => temCertificado.get(id, dados.categoria.id, lugarDoCertificado(dados)) !== undefined)) {
      throw new Error(`os certificados da edição ${id} mudaram durante a emissão: nada foi gravado`)
    }
    inserirCertificados(db, emitidos, o.segredo)
  }).immediate()
  return emitidos.map(({ dados }) => lerCertificado(db, dados.codigo)!)
}

interface Emitido { dados: DadosCertificado; pdf: Buffer }

async function gerarTodos(todos: DadosCertificado[], gerar: GerarCertificado): Promise<Emitido[]> {
  const emitidos: Emitido[] = []
  for (const dados of todos) {
    const pdf = await gerar(dados)
    if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error(`o certificado de ${dados.categoria.titulo} não saiu em PDF`)
    emitidos.push({ dados, pdf })
  }
  return emitidos
}

/** Dentro da transação de quem emite. */
function inserirCertificados(db: BancoRankings, emitidos: Emitido[], segredo: string | null | undefined): void {
  const inserir = db.prepare(
    `INSERT INTO premio_certificados (codigo, edicao_id, categoria_id, deputado_id, lugar, dados, pdf, pdf_sha256, emitido_em, selo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
  for (const { dados, pdf } of emitidos) {
    // O selo é sobre o texto gravado: com o segredo, sai na emissão; sem ele, o certificado fica sem selo.
    const json = JSON.stringify(dados)
    const pdfSha256 = createHash('sha256').update(pdf).digest('hex')
    inserir.run(dados.codigo, dados.edicao.id, dados.categoria.id, dados.premiado.deputadoId, lugarDoCertificado(dados), json, pdf, pdfSha256, dados.emitidoEm,
      segredo ? selar(segredo, { codigo: dados.codigo, pdfSha256, dados: json }) : null)
  }
}

/** Põe o resultado e a consulta de certificados no ar. */
export function divulgar(db: BancoRankings, id: string, relogio: Relogio): Edicao {
  exigir(db, id, 'aprovada', 'divulgar')
  db.prepare(`UPDATE premio_edicoes SET status = 'divulgada', divulgada_em = ? WHERE id = ? AND status = 'aprovada'`).run(agora(relogio).toISOString(), id)
  return lerEdicao(db, id)!
}

/** Tira do ar sem desfazer a aprovação. Os certificados continuam gravados, mas a consulta deles volta a dar 404. */
export function recolher(db: BancoRankings, id: string): Edicao {
  exigir(db, id, 'divulgada', 'recolher')
  db.prepare(`UPDATE premio_edicoes SET status = 'aprovada', divulgada_em = NULL WHERE id = ? AND status = 'divulgada'`).run(id)
  return lerEdicao(db, id)!
}

interface LinhaCertificado {
  codigo: string; edicao_id: string; dados: string; pdf_sha256: string; emitido_em: string; revogado_em: string | null; motivo: string | null
}
const COLUNAS = 'codigo, edicao_id, dados, pdf_sha256, emitido_em, revogado_em, motivo'
const paraCertificado = (r: LinhaCertificado): Certificado => ({
  codigo: r.codigo, edicaoId: r.edicao_id, dados: JSON.parse(r.dados) as DadosCertificado, pdfSha256: r.pdf_sha256,
  emitidoEm: r.emitido_em, revogadoEm: r.revogado_em, motivo: r.motivo,
})

/** Certificados da edição, na ordem da emissão: os das categorias e, depois, os do pódio do Grande Prêmio, se emitidos. O PDF fica de fora: vem de `pdfDoCertificado`, um a um. */
export const certificadosDaEdicao = (db: BancoRankings, id: string): Certificado[] =>
  (db.prepare(`SELECT ${COLUNAS} FROM premio_certificados WHERE edicao_id = ? ORDER BY rowid`).all(id) as LinhaCertificado[]).map(paraCertificado)

export function lerCertificado(db: BancoRankings, bruto: string): Certificado | null {
  const r = db.prepare(`SELECT ${COLUNAS} FROM premio_certificados WHERE codigo = ?`).get(normalizarCodigo(bruto)) as LinhaCertificado | undefined
  return r ? paraCertificado(r) : null
}

/** O PDF como foi emitido, byte a byte: o SHA-256 dele é o `pdfSha256` que a consulta pública mostra. */
export function pdfDoCertificado(db: BancoRankings, bruto: string): Buffer | null {
  const r = db.prepare(`SELECT pdf FROM premio_certificados WHERE codigo = ?`).get(normalizarCodigo(bruto)) as { pdf: Buffer } | undefined
  return r?.pdf ?? null
}

/** Revoga sem apagar. O motivo é público e a revogação não se desfaz. */
export function revogar(db: BancoRankings, bruto: string, motivo: string, relogio: Relogio): Certificado {
  const texto = motivo.trim()
  if (!texto) throw new Error('a revogação precisa de motivo, que aparece na consulta do certificado')
  const c = lerCertificado(db, bruto)
  if (!c) throw new Error(`certificado não encontrado: ${bruto}`)
  if (c.revogadoEm) throw new Error(`o certificado ${c.codigo} já foi revogado em ${c.revogadoEm}`)
  db.prepare(`UPDATE premio_certificados SET revogado_em = ?, motivo = ? WHERE codigo = ? AND revogado_em IS NULL`).run(agora(relogio).toISOString(), texto, c.codigo)
  return lerCertificado(db, c.codigo)!
}

// ─── Selo de integridade ────────────────────────────────────────────────────

interface LinhaDoSelo { codigo: string; pdfSha256: string; dados: string; selo: string | null }
/** Código, SHA-256 do PDF, dados como estão gravados e selo. Banco que ainda não ganhou a coluna responde como se ninguém tivesse selo. */
function linhasDoSelo(db: BancoRankings, coluna: 'codigo' | 'edicao_id', valor: string): LinhaDoSelo[] {
  const tem = db.prepare(`SELECT 1 FROM pragma_table_info('premio_certificados') WHERE name = 'selo'`).get() !== undefined
  return db.prepare(`SELECT codigo, pdf_sha256 AS pdfSha256, dados, ${tem ? 'selo' : 'NULL AS selo'} FROM premio_certificados WHERE ${coluna} = ? ORDER BY rowid`).all(valor) as LinhaDoSelo[]
}

/** O selo nos certificados da edição: quantos são, quantos ainda não têm selo e os códigos dos que não conferem. */
export function estadoDoSelo(db: BancoRankings, id: string, segredo: string): { total: number; semSelo: number; divergem: string[] } {
  const linhas = linhasDoSelo(db, 'edicao_id', id)
  return {
    total: linhas.length, semSelo: linhas.filter((l) => !l.selo).length,
    divergem: linhas.filter((l) => l.selo && !conferirSelo(segredo, l, l.selo)).map((l) => l.codigo),
  }
}

/**
 * Sela os certificados da edição emitidos sem selo. Só grava o selo de quem não tem: PDF, código, dados e SHA-256
 * ficam como estão, e selo que já existe não é refeito, confira ou não. Rodar de novo não muda nada.
 */
export function selarCertificados(db: BancoRankings, id: string, segredo: string): { selados: number; conferem: number; divergem: string[] } {
  let selados = 0
  const gravar = db.prepare(`UPDATE premio_certificados SET selo = ? WHERE codigo = ? AND selo IS NULL`)
  db.transaction(() => {
    for (const l of linhasDoSelo(db, 'edicao_id', id)) if (!l.selo) selados += gravar.run(selar(segredo, l), l.codigo).changes
  }).immediate()
  const { total, divergem } = estadoDoSelo(db, id, segredo)
  return { selados, conferem: total - selados - divergem.length, divergem }
}

/** O que a API mostra do prêmio da legislatura; nulo enquanto não estiver divulgado. */
export function premioDivulgado(db: BancoRankings, legislatura: number): RespostaPremio | null {
  const r = db.prepare(`SELECT * FROM premio_edicoes WHERE legislatura = ? AND status = 'divulgada'`).get(legislatura) as LinhaEdicao | undefined
  if (!r) return null
  const e = paraEdicao(r)
  const planilha = lerPlanilha(db, e.legislatura)
  return {
    legislatura: e.legislatura, edicao: e.id, titulo: e.titulo, periodo: e.periodo, metodologia: e.metodologia,
    apuradoEm: e.apuradaEm, divulgadoEm: e.divulgadaEm!, sha256: e.sha256,
    mesesMinReferencia: e.mesesMinReferencia, mesesMinPremio: e.mesesMinPremio, populacao: e.populacao, categorias: e.categorias,
    // Na ordem das categorias. Fica fora do SHA-256: revogar não refaz a apuração.
    revogados: db.prepare(
      `SELECT categoria_id AS categoria, lugar, codigo, revogado_em AS revogadoEm, motivo FROM premio_certificados
       WHERE edicao_id = ? AND revogado_em IS NOT NULL ORDER BY rowid`,
    ).all(e.id) as CertificadoRevogado[],
    ...(planilha ? { planilha: { sha256: planilha.sha256 } } : {}),
  }
}

/** A consulta pública de um código. Certificado de edição não divulgada não existe para quem pergunta. */
export function certificadoDivulgado(db: BancoRankings, bruto: string, segredo?: string | null): RespostaCertificado | null {
  const c = lerCertificado(db, bruto)
  const e = c ? lerEdicao(db, c.edicaoId) : null
  if (!c || !e || e.status !== 'divulgada') return null
  // Com o segredo, o registro tem de conferir com o selo; sem ele, a consulta é a de antes do selo.
  const integro = !segredo || linhasDoSelo(db, 'codigo', c.codigo).every((l) => conferirSelo(segredo, l, l.selo))
  const { edicao, categoria, premiado } = c.dados
  return {
    codigo: c.codigo, situacao: !integro ? 'adulterado' : c.revogadoEm ? 'revogado' : 'valido', revogadoEm: c.revogadoEm, motivo: c.motivo,
    edicao: { id: edicao.id, titulo: edicao.titulo, periodo: edicao.periodo, sha256: e.sha256 },
    categoria: { id: categoria.id, titulo: categoria.titulo },
    lugar: lugarDoCertificado(c.dados),
    premiado: { deputadoId: premiado.deputadoId, nome: premiado.nome, partido: premiado.partido, uf: premiado.uf },
    valor: premiado.valor, emitidoEm: c.emitidoEm, pdfSha256: c.pdfSha256,
  }
}

/** Muda a cada divulgação, recolhimento e revogação: entra na chave das respostas guardadas pela API. Nunca devolve nulo. */
export const SQL_VERSAO_PREMIO = `(SELECT coalesce(group_concat(id || '@' || divulgada_em), '') FROM premio_edicoes WHERE status = 'divulgada')
  || '/' || (SELECT count(*) FROM premio_certificados WHERE revogado_em IS NOT NULL)
  || '/' || (SELECT count(*) FROM premio_certificados WHERE selo IS NOT NULL)
  || '/' || (SELECT count(*) FROM arquivos WHERE chave = '${CHAVE_DA_PLANILHA}')`
