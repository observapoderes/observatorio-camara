/**
 * Escada de tramitação das proposições que podem virar norma: PEC, PLP, PL, PDL e PRC.
 *
 * 0 sem avanço comprovado; 1 parecer favorável aprovado em comissão, ou pronta para a pauta do Plenário;
 * 2 aprovada pela Câmara (Plenário ou comissão conclusiva); 3 enviada à sanção ou com veto em apreciação;
 * 4 virou norma. Vale a maior etapa com prova na votação ou na situação oficial. Arquivamento posterior
 * não apaga a etapa: a fonte só publica a última situação, então a prova que ela deu é guardada quando vista
 * (tabela situacoes_vistas) e continua valendo depois de um andamento posterior. Regras e conferência: docs/METODOLOGIA.md e docs/levantamento/03.
 */
import type { BancoFontes } from '../fontes/banco'

export const TIPOS_NORMATIVOS = ['PEC', 'PLP', 'PL', 'PDL', 'PRC'] as const
export type Etapa = 0 | 1 | 2 | 3 | 4

export const ROTULO_ETAPA: Record<Etapa, string> = {
  0: 'Sem avanço comprovado',
  1: 'Parecer favorável ou pronta para o Plenário',
  2: 'Aprovada pela Câmara',
  3: 'Enviada à sanção',
  4: 'Virou norma',
}

export interface Evidencia { etapa: Etapa; data: string | null; origem: 'votacao' | 'situacao'; descricao: string; votacaoId?: string }
export interface Andamento { etapa: Etapa; evidencias: Evidencia[] }

/** Situação oficial (`idSituacao`) que prova etapa. A 924 (pronta para pauta) só vale no Plenário. */
const SITUACOES: Record<number, { etapa: Etapa; descricao: string; soPlenario?: true }> = {
  1140: { etapa: 4, descricao: 'Transformada em norma jurídica' },
  1150: { etapa: 3, descricao: 'Aguardando sanção' },
  939: { etapa: 3, descricao: 'Veto em apreciação' },
  926: { etapa: 2, descricao: 'Aguardando apreciação pelo Senado' },
  1293: { etapa: 2, descricao: 'Aguardando envio ao Senado' },
  1270: { etapa: 2, descricao: 'Aguardando redação final' },
  924: { etapa: 1, descricao: 'Pronta para a pauta do Plenário', soPlenario: true },
}

export const etapaDaSituacao = (situacaoId: number | null, orgao: string | null): { etapa: Etapa; descricao: string } | null => {
  const s = situacaoId === null ? undefined : SITUACOES[situacaoId]
  return s && (!s.soPlenario || orgao === 'PLEN') ? { etapa: s.etapa, descricao: s.descricao } : null
}

const CONTRA = /pela rejei|pela inconstitucional|pela injuridic|pela inadequa|pela incompatib|pela inadmissib|prejudicialidade/
const A_FAVOR = /pela aprovação|pela admissibilidade|pela constitucionalidade|pela adequação|pela compatibilidade|não implicação|pela não implica/

/** Sentido do parecer pelo texto oficial. `null` quando o texto não diz: sem crédito. */
export function parecerFavoravel(texto: string): boolean | null {
  const t = texto.toLowerCase()
  if (CONTRA.test(t) && !t.includes('pela aprovação')) return false
  return A_FAVOR.test(t) ? true : null
}

const PARECER = /^(submetido à votação, foi )?aprovad[oa] o parecer/i
const REDACAO_FINAL = /^aprovad[oa],? a redação final/i
const APROVACAO_PLENARIO = /^aprovad[oa],? (em (segundo|2º) turno,? )?(o projeto|a subemenda substitutiva|o substitutivo|a proposta|em segundo turno)/i
/** Emenda à Constituição só está aprovada pela Câmara depois do segundo turno. */
const SO_PRIMEIRO_TURNO = /em (primeiro|1º) turno/i

export function etapaDaVotacao(orgao: string | null, descricao: string, textoDoParecer: string): Etapa {
  if (PARECER.test(descricao)) return parecerFavoravel(`${textoDoParecer} ${descricao}`) ? 1 : 0
  if (REDACAO_FINAL.test(descricao)) return 2
  if (orgao === 'PLEN' && APROVACAO_PLENARIO.test(descricao) && !SO_PRIMEIRO_TURNO.test(descricao)) return 2
  return 0
}

interface SituacaoVista { proposicao_id: number; etapa: Etapa; status_em: string; descricao: string }

/** Andamento de cada proposição normativa apresentada na janela. Sem evidência, a proposição sai com etapa 0. */
export function andamentos(db: BancoFontes, janela: { inicio: string; fim: string }): Map<number, Andamento> {
  const tipos = TIPOS_NORMATIVOS.map((t) => `'${t}'`).join(', ')
  const mapa = new Map<number, Andamento>()
  const props = db.prepare(
    `SELECT id, orgao, situacao_id, status_em FROM proposicoes WHERE sigla IN (${tipos}) AND substr(apresentacao, 1, 10) BETWEEN ? AND ?`,
  ).all(janela.inicio, janela.fim) as { id: number; orgao: string | null; situacao_id: number | null; status_em: string | null }[]
  for (const p of props) mapa.set(p.id, { etapa: 0, evidencias: [] })

  const vistas = new Map<number, SituacaoVista[]>()
  for (const v of db.prepare(`SELECT proposicao_id, etapa, status_em, descricao FROM situacoes_vistas WHERE substr(status_em, 1, 10) <= ? ORDER BY status_em`).all(janela.fim) as SituacaoVista[]) {
    vistas.set(v.proposicao_id, [...(vistas.get(v.proposicao_id) ?? []), v])
  }

  const votos = db.prepare(
    `SELECT v.id, v.data, v.orgao, v.descricao, v.apresentada, pr.ementa AS parecer
     FROM votacoes v LEFT JOIN proposicoes pr ON pr.id = v.apresentada_id AND pr.sigla IN ('PRL', 'PAR', 'SBT')
     WHERE v.aprovacao = 1 AND v.data BETWEEN ? AND ? AND v.descricao LIKE '%provad%' ORDER BY v.data, v.id`,
  ).all(janela.inicio, janela.fim) as { id: string; data: string; orgao: string | null; descricao: string; apresentada: string | null; parecer: string | null }[]
  const ligadas = db.prepare(`SELECT DISTINCT proposicao_id AS id FROM votacao_proposicoes WHERE votacao_id = ?`)
  for (const v of votos) {
    const etapa = etapaDaVotacao(v.orgao, v.descricao, `${v.parecer ?? ''} ${v.apresentada ?? ''}`)
    if (etapa === 0) continue
    // O número antes do hífen é o da proposição votada; as demais são as que o resultado alcança.
    const ids = new Set([Number(v.id.split('-')[0]), ...(ligadas.all(v.id) as { id: number }[]).map((x) => x.id)])
    for (const id of ids) {
      mapa.get(id)?.evidencias.push({ etapa, data: v.data, origem: 'votacao', votacaoId: v.id, descricao: `${v.orgao ?? ''}: ${v.descricao}`.slice(0, 200) })
    }
  }
  for (const p of props) {
    const a = mapa.get(p.id)!
    const s = etapaDaSituacao(p.situacao_id, p.orgao)
    const quando = p.status_em ?? ''
    // Prova vista antes continua valendo se depois dela veio outro andamento.
    for (const v of vistas.get(p.id) ?? []) if (v.status_em < quando) a.evidencias.push({ etapa: v.etapa, data: v.status_em.slice(0, 10), origem: 'situacao', descricao: v.descricao })
    // Situação posterior ao fim da janela (legislatura encerrada) não conta para ela.
    if (s && quando.slice(0, 10) <= janela.fim) a.evidencias.push({ etapa: s.etapa, data: quando.slice(0, 10) || null, origem: 'situacao', descricao: s.descricao })
    for (const e of a.evidencias) if (e.etapa > a.etapa) a.etapa = e.etapa
  }
  return mapa
}

/**
 * Guarda a primeira vez em que cada etapa foi vista na situação oficial, até o fim da legislatura. Se a fonte corrigir
 * a situação sem novo andamento (mesma data), a prova antiga é apagada.
 */
function guardarSituacoes(db: BancoFontes, fim: string): void {
  const linhas = db.prepare(
    `SELECT id, orgao, situacao_id, status_em FROM proposicoes WHERE sigla IN (${TIPOS_NORMATIVOS.map((t) => `'${t}'`).join(', ')}) AND status_em IS NOT NULL AND substr(status_em, 1, 10) <= ?`,
  ).all(fim) as { id: number; orgao: string | null; situacao_id: number | null; status_em: string }[]
  const corrigir = db.prepare(`DELETE FROM situacoes_vistas WHERE proposicao_id = ? AND status_em >= ? AND etapa <> ?`)
  const guardar = db.prepare(`INSERT OR IGNORE INTO situacoes_vistas (proposicao_id, etapa, status_em, descricao) VALUES (?, ?, ?, ?)`)
  db.transaction(() => {
    for (const p of linhas) {
      const s = etapaDaSituacao(p.situacao_id, p.orgao)
      corrigir.run(p.id, p.status_em, s?.etapa ?? -1)
      if (s) guardar.run(p.id, s.etapa, p.status_em, s.descricao)
    }
  })()
}

/** Guarda o andamento no banco das fontes, para a lista de proposições do perfil não refazer a conta. */
export function gravarAndamentos(db: BancoFontes, janela: { inicio: string; fim: string }): void {
  guardarSituacoes(db, janela.fim)
  const mapa = andamentos(db, janela)
  db.transaction(() => {
    db.exec(`DELETE FROM andamentos`)
    const inserir = db.prepare(`INSERT INTO andamentos (proposicao_id, etapa, evidencia_data, evidencia) VALUES (?, ?, ?, ?)`)
    for (const [id, a] of mapa) {
      // A primeira prova da maior etapa: é a data em que a proposição chegou lá.
      const e = a.evidencias.find((x) => x.etapa === a.etapa)
      inserir.run(id, a.etapa, e?.data ?? null, e?.descricao ?? null)
    }
  })()
}
