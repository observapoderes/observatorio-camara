import Database from 'better-sqlite3'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Avaliacao, Fase, RespostaDeputado } from '../contrato'

export type BancoRankings = Database.Database

const ESQUEMA = join(dirname(fileURLToPath(import.meta.url)), 'esquema.sql')

/** Abre e completa o esquema. Vale para a API e para os jobs: o código nunca roda sobre banco sem tabela. */
export function abrirRankings(caminho: string, opcoes: { somenteLeitura?: boolean } = {}): BancoRankings {
  if (opcoes.somenteLeitura) {
    const db = new Database(caminho, { readonly: true, fileMustExist: true })
    db.pragma('busy_timeout = 5000')
    return db
  }
  if (caminho !== ':memory:') mkdirSync(dirname(caminho), { recursive: true })
  const db = new Database(caminho)
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('busy_timeout = 10000')
  db.pragma('foreign_keys = ON')
  db.exec(readFileSync(ESQUEMA, 'utf8'))
  // Coluna que o esquema anterior não criava: CREATE TABLE IF NOT EXISTS não muda tabela que já existe.
  if (!db.prepare(`SELECT 1 FROM pragma_table_info('premio_certificados') WHERE name = 'selo'`).get()) db.exec(`ALTER TABLE premio_certificados ADD COLUMN selo TEXT`)
  return db
}

export const sha256 = (texto: string): string => createHash('sha256').update(texto, 'utf8').digest('hex')

/** Detalhe do perfil gravado com o ranking: o que a API devolve em `detalhe`, mais a nota sem encolhimento. */
export type DetalheGravado = Omit<RespostaDeputado['detalhe'], 'cargos'> & { notaBruta: number | null }

export interface CabecalhoRanking {
  id: number
  legislatura: number
  calculadoEm: string
  dadosAte: string
  metodologia: string
  fase: Fase
  publicaNota: boolean
  mesesMinPosicao: number | null
  total: number
  comPosicao: number
  sha256: string
}

export interface LinhaRanking { avaliacao: Avaliacao; detalhe: DetalheGravado }

/** Mesmo dado, mesmo hash: a data do cálculo fica fora e as linhas entram em ordem de id. */
export const hashDoRanking = (linhas: LinhaRanking[]): string =>
  sha256(JSON.stringify([...linhas].sort((a, b) => a.avaliacao.deputadoId - b.avaliacao.deputadoId).map((l) => [l.avaliacao, l.detalhe])))

export function gravarRanking(db: BancoRankings, c: Omit<CabecalhoRanking, 'id' | 'total' | 'comPosicao' | 'sha256'>, linhas: LinhaRanking[]): CabecalhoRanking {
  if (linhas.length === 0) throw new Error('ranking vazio não é gravado')
  const comPosicao = linhas.filter((l) => l.avaliacao.posicao !== null).length
  const hash = hashDoRanking(linhas)
  const id = db.transaction(() => {
    const r = db.prepare(
      `INSERT INTO rankings (legislatura, calculado_em, dados_ate, metodologia, fase, publica_nota, meses_min_posicao, total, com_posicao, sha256)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(c.legislatura, c.calculadoEm, c.dadosAte, c.metodologia, c.fase, c.publicaNota ? 1 : 0, c.mesesMinPosicao, linhas.length, comPosicao, hash)
    const inserir = db.prepare(`INSERT INTO ranking_linhas (ranking_id, deputado_id, posicao, nota, linha, detalhe) VALUES (?, ?, ?, ?, ?, ?)`)
    for (const l of linhas) {
      inserir.run(r.lastInsertRowid, l.avaliacao.deputadoId, l.avaliacao.posicao, l.avaliacao.nota, JSON.stringify(l.avaliacao), JSON.stringify(l.detalhe))
    }
    return Number(r.lastInsertRowid)
  })()
  return { ...c, id, total: linhas.length, comPosicao, sha256: hash }
}

interface LinhaCabecalho {
  id: number; legislatura: number; calculado_em: string; dados_ate: string; metodologia: string; fase: Fase
  publica_nota: number; meses_min_posicao: number | null; total: number; com_posicao: number; sha256: string
}
const cabecalho = (r: LinhaCabecalho): CabecalhoRanking => ({
  id: r.id, legislatura: r.legislatura, calculadoEm: r.calculado_em, dadosAte: r.dados_ate, metodologia: r.metodologia, fase: r.fase,
  publicaNota: r.publica_nota === 1, mesesMinPosicao: r.meses_min_posicao, total: r.total, comPosicao: r.com_posicao, sha256: r.sha256,
})

/** O ranking mais recente da legislatura; na encerrada, o que foi congelado. */
export function rankingVigente(db: BancoRankings, legislatura: number): CabecalhoRanking | null {
  const congelado = db.prepare(`SELECT ranking_id AS id FROM legislaturas WHERE numero = ? AND status = 'encerrada'`).get(legislatura) as { id: number | null } | undefined
  const r = (congelado?.id
    ? db.prepare(`SELECT * FROM rankings WHERE id = ?`).get(congelado.id)
    : db.prepare(`SELECT * FROM rankings WHERE legislatura = ? ORDER BY calculado_em DESC, id DESC LIMIT 1`).get(legislatura)) as LinhaCabecalho | undefined
  return r ? cabecalho(r) : null
}

export const linhasDoRanking = (db: BancoRankings, id: number): Avaliacao[] =>
  (db.prepare(`SELECT linha FROM ranking_linhas WHERE ranking_id = ?`).all(id) as { linha: string }[]).map((r) => JSON.parse(r.linha) as Avaliacao)

export function linhaDoDeputado(db: BancoRankings, id: number, deputado: number): LinhaRanking | null {
  const r = db.prepare(`SELECT linha, detalhe FROM ranking_linhas WHERE ranking_id = ? AND deputado_id = ?`).get(id, deputado) as { linha: string; detalhe: string } | undefined
  return r ? { avaliacao: JSON.parse(r.linha) as Avaliacao, detalhe: JSON.parse(r.detalhe) as DetalheGravado } : null
}
