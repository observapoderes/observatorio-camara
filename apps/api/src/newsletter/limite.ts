/**
 * Limites da inscrição, guardados no banco da newsletter: reiniciar a API não devolve a ninguém as tentativas já gastas.
 * O limite em memória de api/limite.ts não serve aqui porque não desfaz uma tentativa nem sobrevive ao reinício.
 */
import type { BancoNewsletter } from './banco'

/** Nenhum limite olha além de um dia: evento mais velho é apagado. */
export const GUARDA_DOS_EVENTOS_MS = 24 * 3_600_000

export function contarEventos(db: BancoNewsletter, balde: string, janelaMs: number, agora: number): number {
  return (db.prepare(`SELECT count(*) AS n FROM limite_eventos WHERE balde = ? AND em > ?`).get(balde, agora - janelaMs) as { n: number }).n
}

/** Eventos do balde a partir de um instante, inclusive. */
export function contarEventosDesde(db: BancoNewsletter, balde: string, desde: number): number {
  return (db.prepare(`SELECT count(*) AS n FROM limite_eventos WHERE balde = ? AND em >= ?`).get(balde, desde) as { n: number }).n
}

/** Registra uma tentativa e devolve o número dela, para desfazer se a falha for do serviço. */
export function registrarEvento(db: BancoNewsletter, balde: string, agora: number): number {
  limparEventos(db, agora)
  return Number(db.prepare(`INSERT INTO limite_eventos (balde, em) VALUES (?, ?)`).run(balde, agora).lastInsertRowid)
}

export function desfazerEvento(db: BancoNewsletter, id: number): void {
  db.prepare(`DELETE FROM limite_eventos WHERE id = ?`).run(id)
}

export function limparEventos(db: BancoNewsletter, agora: number): number {
  return db.prepare(`DELETE FROM limite_eventos WHERE em < ?`).run(agora - GUARDA_DOS_EVENTOS_MS).changes
}
