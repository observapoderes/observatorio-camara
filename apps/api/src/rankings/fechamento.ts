/**
 * Encerramento da legislatura. Depois de 31 de janeiro o ranking dela continua sendo recalculado até a fonte parar
 * de mudar: congela com dois cálculos iguais em dias seguidos a partir do 15º dia, ou no 30º dia, o que vier antes.
 * O congelado (linhas e planilha) fica no banco com SHA-256 e não muda mais.
 */
import { DIAS_FECHAMENTO_LIMITE, DIAS_FECHAMENTO_MINIMO, type Legislatura } from '../services/legislatura'
import { linhasDoRanking, sha256, type BancoRankings, type CabecalhoRanking } from './banco'
import { montarCsv } from './csv'

const DIA_MS = 86_400_000
const dias = (de: string, ate: string): number => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / DIA_MS)

export type Fechamento = { acao: 'aguardando' | 'ja-encerrada' } | { acao: 'encerrada'; motivo: 'duas-coletas-iguais' | 'limite-de-dias' }

/** Dia a partir do qual o ranking final pode ser congelado. */
export const fechamentoPrevisto = (leg: Legislatura): string =>
  new Date(Date.parse(`${leg.fim}T00:00:00Z`) + DIAS_FECHAMENTO_MINIMO * DIA_MS).toISOString().slice(0, 10)

/** Registra o cálculo do dia e congela, se for a hora. Chamar logo depois de gravar o ranking da legislatura terminada. */
export function registrarFechamento(db: BancoRankings, leg: Legislatura, ranking: CabecalhoRanking, hoje: string): Fechamento {
  if (hoje <= leg.fim) throw new Error(`a ${leg.rotulo} só termina em ${leg.fim}`)
  return db.transaction((): Fechamento => {
    db.prepare(`INSERT OR IGNORE INTO legislaturas (numero, status) VALUES (?, 'fechando')`).run(leg.numero)
    const atual = db.prepare(`SELECT status, coletas FROM legislaturas WHERE numero = ?`).get(leg.numero) as { status: string; coletas: string }
    if (atual.status === 'encerrada') return { acao: 'ja-encerrada' }
    const coletas = (JSON.parse(atual.coletas) as { dia: string; sha256: string }[]).filter((c) => c.dia !== hoje)
    const ontem = coletas.find((c) => dias(c.dia, hoje) === 1)
    coletas.push({ dia: hoje, sha256: ranking.sha256 })
    db.prepare(`UPDATE legislaturas SET coletas = ? WHERE numero = ?`).run(JSON.stringify(coletas), leg.numero)

    const passados = dias(leg.fim, hoje)
    const motivo = passados >= DIAS_FECHAMENTO_LIMITE ? 'limite-de-dias' as const
      : passados >= DIAS_FECHAMENTO_MINIMO && ontem?.sha256 === ranking.sha256 ? 'duas-coletas-iguais' as const : null
    if (!motivo) return { acao: 'aguardando' }

    const csv = montarCsv(linhasDoRanking(db, ranking.id), { calculadoEm: ranking.calculadoEm, dadosAte: ranking.dadosAte, metodologia: ranking.metodologia, legislatura: leg.numero })
    db.prepare(`INSERT INTO arquivos (legislatura, chave, conteudo, sha256, gravado_em) VALUES (?, 'csv', ?, ?, ?)`).run(leg.numero, csv, sha256(csv), ranking.calculadoEm)
    db.prepare(`UPDATE legislaturas SET status = 'encerrada', ranking_id = ?, ranking_sha256 = ?, csv_sha256 = ?, fechada_em = ?, motivo = ? WHERE numero = ?`)
      .run(ranking.id, ranking.sha256, sha256(csv), hoje, motivo, leg.numero)
    return { acao: 'encerrada', motivo }
  })()
}
