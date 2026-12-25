import Database from 'better-sqlite3'
import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export type BancoFontes = Database.Database

const ESQUEMA = join(dirname(fileURLToPath(import.meta.url)), 'esquema.sql')

/** Abre (e cria, se preciso) o banco das fontes. A API abre só para leitura; os jobs, para escrita. */
export function abrirFontes(caminho: string, opcoes: { somenteLeitura?: boolean } = {}): BancoFontes {
  if (opcoes.somenteLeitura) {
    const db = new Database(caminho, { readonly: true, fileMustExist: true })
    db.pragma('busy_timeout = 5000')
    return db
  }
  if (caminho !== ':memory:') mkdirSync(dirname(caminho), { recursive: true })
  const db = new Database(caminho)
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('busy_timeout = 15000')
  completarColunas(db)
  db.exec(readFileSync(ESQUEMA, 'utf8'))
  return db
}

/** As tabelas que o esquema cria: é por elas que se reconhece um banco das fontes. */
export const tabelasDoEsquema = (): string[] =>
  [...readFileSync(ESQUEMA, 'utf8').matchAll(/^CREATE TABLE IF NOT EXISTS (\w+)/gm)].map((m) => m[1])

/**
 * Banco criado por versão anterior: acrescenta a coluna que falta e esquece a coleta daquele arquivo,
 * para a próxima execução importá-lo de novo com o campo preenchido.
 */
const COLUNAS_NOVAS: { tabela: string; coluna: string; tipo: string; fonte: string }[] = [
  { tabela: 'votacoes', coluna: 'apresentada_id', tipo: 'INTEGER', fonte: 'votacoes' },
  { tabela: 'votacoes', coluna: 'apresentada', tipo: 'TEXT', fonte: 'votacoes' },
]
function completarColunas(db: BancoFontes): void {
  for (const c of COLUNAS_NOVAS) {
    const colunas = db.prepare(`SELECT name FROM pragma_table_info(?)`).all(c.tabela) as { name: string }[]
    if (colunas.length === 0 || colunas.some((x) => x.name === c.coluna)) continue
    db.exec(`ALTER TABLE ${c.tabela} ADD COLUMN ${c.coluna} ${c.tipo}`)
    db.prepare(`DELETE FROM coletas WHERE fonte = ?`).run(c.fonte)
  }
}

/** Registra o que foi coletado. Chamar na mesma transação que grava as linhas. */
export function registrarColeta(
  db: BancoFontes,
  c: { fonte: string; chave: string; url?: string; linhas: number; modificadoEm?: string | null; coletadoEm?: string },
): void {
  db.prepare(
    `INSERT INTO coletas (fonte, chave, url, coletado_em, modificado_em, linhas) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(fonte, chave) DO UPDATE SET url = excluded.url, coletado_em = excluded.coletado_em,
       modificado_em = excluded.modificado_em, linhas = excluded.linhas`,
  ).run(c.fonte, c.chave, c.url ?? null, c.coletadoEm ?? new Date().toISOString(), c.modificadoEm ?? null, c.linhas)
}

export function ultimaColeta(db: BancoFontes, fonte: string, chave: string): { coletado_em: string; modificado_em: string | null; linhas: number } | null {
  return (db.prepare(`SELECT coletado_em, modificado_em, linhas FROM coletas WHERE fonte = ? AND chave = ?`).get(fonte, chave) as
    { coletado_em: string; modificado_em: string | null; linhas: number } | undefined) ?? null
}

/** Um arquivo por legislatura: a seguinte começa em banco novo e o da encerrada nunca é sobrescrito. */
export const caminhoFontes = (raiz: string, legislatura: number): string => join(raiz, 'dados', `fontes-L${legislatura}.db`)
