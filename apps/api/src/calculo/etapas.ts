/**
 * Escada de tramitação das proposições que podem virar norma: PEC, PLP, PL, PDL e PRC.
 *
 * 0 sem avanço comprovado; 1 parecer favorável aprovado em comissão, ou pronta para a pauta do Plenário;
 * 2 aprovada pela Câmara (Plenário ou comissão conclusiva); 3 enviada à sanção ou com veto em apreciação;
 * 4 virou norma. Vale a maior etapa com prova na votação ou na situação oficial. Arquivamento posterior
 * não apaga a etapa: a fonte só publica a última situação, então a prova que ela deu é guardada quando vista
 * (tabela situacoes_vistas) e continua valendo depois de um andamento posterior. Regras e conferência: docs/METODOLOGIA.md e docs/levantamento/03.
 *
 * Com corte anterior ao dia do cálculo (prêmio), a situação publicada pode ter data posterior ao corte: a data dela é a do
 * último andamento, não a do dia em que a proposta chegou lá. Nesse caso a etapa só conta se um evento datado da tramitação
 * oficial, até o corte, a estabelece (EVENTOS_DE_ETAPA). O ranking do site não passa por esse caminho.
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

export interface Evidencia { etapa: Etapa; data: string | null; origem: 'votacao' | 'situacao' | 'tramitacao'; descricao: string; votacaoId?: string }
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

/**
 * Evento da tramitação oficial que estabelece etapa, pelo tipo (`codTipoTramitacao`) e, quando indicado, pelo órgão.
 * O campo de situação daquela lista não serve: não é histórico, repete a situação atual da proposta em cada órgão.
 *
 * Entra o tipo que acerta a situação em pelo menos 95% dos casos, com pelo menos 10 casos. A medida, no banco das fontes
 * de 24/12/2026: entre as normativas cujo último evento é do tipo (fora as apensadas, em "Tramitando em Conjunto", e as
 * arquivadas), quantas estão na situação que ele estabeleceria.
 */
export const EVENTOS_DE_ETAPA: readonly { tipo: number; orgao?: string; etapa: Etapa }[] = [
  // Transformação em Norma Jurídica: 35 de 35 na situação 1140.
  { tipo: 251, etapa: 4 },
  // Transformado em Norma Jurídica com Veto Parcial: 27 de 28 na 1140 (96,4%); a outra aguardava autógrafos.
  { tipo: 1012, etapa: 4 },
  // Encerramento de Prazo na Mesa, o do recurso contra a apreciação conclusiva: 413 de 434 na 1270, aguardando envio à
  // redação final (95,2%). As demais: 10 com recurso, 8 retiradas pelo autor, 2 já no Senado e 1 devolvida ao autor.
  { tipo: 600, orgao: 'MESA', etapa: 2 },
]
/*
 * Avaliados e deixados de fora, com a mesma medida:
 * - 196, Aprovação de Urgência, para a 924 no Plenário: 11 de 12 (91,7%); a outra ficou em "Aguardando Parecer".
 * - 128, Remessa ao Senado Federal, para a 926: 4 de 4, menos de 10 casos.
 * - 1013, Vetado Totalmente, para a 939: 5 de 5, menos de 10 casos.
 * - 190, Expedição de Documento, que registra as remessas ao Senado e à sanção: 261 de 310 na 926 (84,2%).
 * - 113, Envio para a redação Final, e 239, Aprovação da Redação Final: nenhuma proposta os tem como último evento,
 *   então não há medida. A redação final aprovada quase sempre já conta pela votação: nas 84 listas lidas na apuração
 *   da 57ª, 7 das 8 propostas com o 239 até o corte; a oitava virou norma antes dele.
 * A remessa à sanção não apareceu com tipo próprio: nas listas lidas vem como 190 ou 100.
 */

export const etapaDoEvento = (tipoId: number | null, orgao: string | null): Etapa | null =>
  EVENTOS_DE_ETAPA.find((r) => r.tipo === tipoId && (r.orgao === undefined || r.orgao === orgao))?.etapa ?? null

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
type Janela = { inicio: string; fim: string }
/** Proposta cuja situação de prova tem data posterior ao fim da janela e vale mais que a etapa contada sem ela. */
interface Posterior { id: number; teto: Etapa }

export interface OpcoesAndamentos {
  /** Corte anterior ao dia do cálculo: a situação datada depois dele só prova etapa por evento da tramitação oficial. */
  pelaTramitacao?: boolean
}
/** Proposta cuja etapa veio da tramitação oficial: o que a apuração guarda para auditoria. */
export interface EtapaPelaTramitacao { id: number; sigla: string; numero: number | null; ano: number | null; antes: Etapa; etapa: Etapa; data: string; evento: string }

/** Andamento pelas votações e pela situação datada até o fim da janela, e as propostas com situação de prova posterior a ele. */
function contar(db: BancoFontes, janela: Janela): { mapa: Map<number, Andamento>; posteriores: Posterior[] } {
  const tipos = TIPOS_NORMATIVOS.map((t) => `'${t}'`).join(', ')
  const mapa = new Map<number, Andamento>()
  const props = db.prepare(
    `SELECT id, orgao, situacao_id, status_em FROM proposicoes WHERE sigla IN (${tipos}) AND substr(apresentacao, 1, 10) BETWEEN ? AND ?`,
  ).all(janela.inicio, janela.fim) as { id: number; orgao: string | null; situacao_id: number | null; status_em: string | null }[]
  for (const p of props) mapa.set(p.id, { etapa: 0, evidencias: [] })
  const posteriores: Posterior[] = []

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
    if (s && quando.slice(0, 10) > janela.fim && s.etapa > a.etapa) posteriores.push({ id: p.id, teto: s.etapa })
  }
  return { mapa, posteriores }
}

/** Só a proposta com deputado como primeiro autor entra na nota de alguém (brutos.ts): as outras não pedem consulta à fonte. */
function naNota(db: BancoFontes, posteriores: Posterior[]): Posterior[] {
  const tem = db.prepare(
    `SELECT 1 FROM proposicoes p WHERE p.id = ? AND coalesce(p.cod_tipo, 0) <> 400
       AND EXISTS (SELECT 1 FROM autores a WHERE a.proposicao_id = p.id AND a.proponente = 1 AND a.ordem = 1 AND a.deputado_id IS NOT NULL)`,
  )
  return posteriores.filter((p) => tem.get(p.id))
}

/** Propostas de que a apuração com corte em `janela.fim` precisa ler a tramitação oficial antes de calcular. */
export const precisamDeTramitacao = (db: BancoFontes, janela: Janela): number[] =>
  naNota(db, contar(db, janela).posteriores).map((p) => p.id).sort((a, b) => a - b)

/**
 * A etapa no corte é a que uma coleta feita naquele dia teria mostrado. Evento posterior ao corte não conta, e a etapa
 * nunca passa da que a situação de hoje prova. Sem a lista de alguma proposta, para: nota com buraco não se apura.
 */
function provarPelaTramitacao(db: BancoFontes, fim: string, mapa: Map<number, Andamento>, pendentes: Posterior[]): EtapaPelaTramitacao[] {
  const coletada = db.prepare(`SELECT 1 FROM coletas WHERE fonte = 'tramitacoes' AND chave = ?`)
  const faltam = pendentes.filter((p) => !coletada.get(String(p.id)))
  if (faltam.length > 0) {
    throw new Error(`apuração interrompida: falta a tramitação oficial de ${faltam.length} proposta(s) (${faltam.slice(0, 5).map((p) => p.id).join(', ')})`)
  }
  const eventos = db.prepare(
    `SELECT data_hora, orgao, tipo_id, tipo FROM tramitacoes WHERE proposicao_id = ? AND substr(data_hora, 1, 10) <= ? ORDER BY data_hora, sequencia`,
  )
  const identificar = db.prepare(`SELECT sigla, numero, ano FROM proposicoes WHERE id = ?`)
  const provas: EtapaPelaTramitacao[] = []
  for (const p of pendentes) {
    const a = mapa.get(p.id)!
    const antes = a.etapa
    for (const e of eventos.all(p.id, fim) as { data_hora: string; orgao: string | null; tipo_id: number | null; tipo: string | null }[]) {
      const etapa = etapaDoEvento(e.tipo_id, e.orgao)
      if (etapa === null) continue
      a.evidencias.push({
        etapa: Math.min(etapa, p.teto) as Etapa, data: e.data_hora.slice(0, 10), origem: 'tramitacao',
        descricao: `Tramitação oficial, ${e.orgao ?? 'sem órgão'}: ${e.tipo ?? e.tipo_id}`.slice(0, 200),
      })
    }
    for (const e of a.evidencias) if (e.etapa > a.etapa) a.etapa = e.etapa
    if (a.etapa === antes) continue
    // Acima da etapa de antes só há prova da tramitação, e a primeira é a data em que a proposta chegou lá.
    const prova = a.evidencias.find((e) => e.etapa === a.etapa)!
    const { sigla, numero, ano } = identificar.get(p.id) as { sigla: string; numero: number | null; ano: number | null }
    provas.push({ id: p.id, sigla, numero, ano, antes, etapa: a.etapa, data: prova.data!, evento: prova.descricao })
  }
  return provas
}

function apurarAndamentos(db: BancoFontes, janela: Janela, o: OpcoesAndamentos): { mapa: Map<number, Andamento>; provas: EtapaPelaTramitacao[] } {
  const { mapa, posteriores } = contar(db, janela)
  return { mapa, provas: o.pelaTramitacao ? provarPelaTramitacao(db, janela.fim, mapa, naNota(db, posteriores)) : [] }
}

/** Andamento de cada proposição normativa apresentada na janela. Sem evidência, a proposição sai com etapa 0. */
export function andamentos(db: BancoFontes, janela: Janela, o: OpcoesAndamentos = {}): Map<number, Andamento> {
  return apurarAndamentos(db, janela, o).mapa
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

/** Guarda o andamento no banco das fontes, para a lista de proposições do perfil não refazer a conta. Devolve as etapas que vieram da tramitação. */
export function gravarAndamentos(db: BancoFontes, janela: Janela, o: OpcoesAndamentos = {}): EtapaPelaTramitacao[] {
  guardarSituacoes(db, janela.fim)
  const { mapa, provas } = apurarAndamentos(db, janela, o)
  db.transaction(() => {
    db.exec(`DELETE FROM andamentos`)
    const inserir = db.prepare(`INSERT INTO andamentos (proposicao_id, etapa, evidencia_data, evidencia) VALUES (?, ?, ?, ?)`)
    for (const [id, a] of mapa) {
      // A primeira prova da maior etapa: é a data em que a proposição chegou lá.
      const e = a.evidencias.find((x) => x.etapa === a.etapa)
      inserir.run(id, a.etapa, e?.data ?? null, e?.descricao ?? null)
    }
  })()
  return provas
}
