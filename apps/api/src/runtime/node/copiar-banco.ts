/**
 * Cópia consistente de um banco em uso, com conferência de integridade.
 *
 *   tsx src/runtime/node/copiar-banco.ts <origem.db> <destino.db>
 */
import { existsSync } from 'node:fs'
import Database from 'better-sqlite3'
import { chamadoDireto, executar } from './ambiente'

export async function copiarBanco(origem: string, destino: string): Promise<void> {
  if (!existsSync(origem)) throw new Error(`banco não encontrado: ${origem}`)
  const db = new Database(origem, { readonly: true, timeout: 60_000 })
  try {
    await db.backup(destino)
  } finally {
    db.close()
  }
  const copia = new Database(destino)
  try {
    // A cópia sai em arquivo único, sem WAL ao lado.
    copia.pragma('journal_mode = DELETE')
    const r = copia.pragma('integrity_check', { simple: true })
    if (r !== 'ok') throw new Error(`integridade de ${origem}: ${String(r)}`)
  } finally {
    copia.close()
  }
}

if (chamadoDireto(import.meta.url)) {
  executar('backup', async () => {
    const [origem, destino] = process.argv.slice(2)
    if (!origem || !destino) throw new Error('informe a origem e o destino')
    await copiarBanco(origem, destino)
  })
}
