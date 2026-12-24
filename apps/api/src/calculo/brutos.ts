/**
 * Contagens oficiais de cada deputado na legislatura, antes de qualquer nota.
 * Tudo sai do banco das fontes, com os andamentos já gravados (etapas.ts); nada aqui depende de rede. Fórmulas: docs/METODOLOGIA.md.
 */
import type { BancoFontes } from '../fontes/banco'
import { TIPOS_NORMATIVOS, type Etapa } from './etapas'
import { estavaEmExercicio, exercicioDeTodos, mesesDe, type Intervalo } from './exercicio'
import { limiteDoMes, mesesFechados } from './limites-cota'

export const PESO_TIPO: Record<(typeof TIPOS_NORMATIVOS)[number], number> = { PEC: 3, PLP: 2, PL: 1.5, PDL: 1.2, PRC: 1 }
/** Proposição de homenagem ou data comemorativa (tema oficial da Câmara) vale um quinto. */
export const FATOR_HOMENAGEM = 0.2
export const TEMA_HOMENAGEM = 'Homenagens e Datas Comemorativas'

/**
 * Pareceres assinados pelo relator: em comissão (PRL, PRR, PRV e PES) e em Plenário (PRLP, PPP, PPR, PRLE, PEP e PSS).
 * Fora daqui, PAR é o parecer já da comissão e PRO é plano de trabalho.
 */
export const PARECERES = ['PRL', 'PRR', 'PRV', 'PES', 'PRLP', 'PPP', 'PPR', 'PRLE', 'PEP', 'PSS'] as const

/**
 * Quanto a Câmara pagou por documento: o líquido da fonte com o sinal do documento, porque ela publica o líquido ora
 * positivo, ora negativo. Documento menos glosa não serve: conta despesa que passou do limite e não foi reembolsada.
 */
export const VALOR_PAGO = `(CASE WHEN documento < 0 THEN -1 ELSE 1 END * abs(coalesce(liquido_fonte, documento - glosa)))`

/** Pareceres de relator contam só sobre matéria legislativa. Ficam fora requerimentos, indicações e concessões de rádio e TV. */
export const TIPOS_RELATORIA = ['PEC', 'PLP', 'PL', 'PDL', 'PRC', 'MPV', 'PLN', 'PDC'] as const

export const INSTRUMENTOS: { chave: string; rotulo: string; tipos: number[] }[] = [
  { chave: 'ric', rotulo: 'Requerimentos de informação', tipos: [148, 1017] },
  { chave: 'pfc', rotulo: 'Propostas de fiscalização e controle', tipos: [138] },
  { chave: 'convocacao', rotulo: 'Convocações de autoridade', tipos: [523, 356] },
  { chave: 'tcu', rotulo: 'Solicitações ao TCU', tipos: [151] },
  { chave: 'externa', rotulo: 'Comissões externas', tipos: [349] },
  { chave: 'cpi', rotulo: 'Pedidos de CPI', tipos: [143, 317, 400] },
]

/** Menos reuniões que isto como titular não formam uma taxa: valem só Plenário e votação. */
export const MINIMO_REUNIOES = 5

export interface Brutos {
  id: number
  nome: string
  partido: string
  uf: string
  foto: string | null
  condicao: string | null
  exercicio: Intervalo[]
  meses: number
  autoria: { total: number; primeiroAutor: number; porTipo: Record<string, number>; pontos: number; homenagens: number }
  relatorias: { total: number }
  efetividade: { propostas: number; porEtapa: Record<Etapa, number>; /** Soma dos pesos das propostas em cada etapa. */ pesoPorEtapa: Record<Etapa, number>; peso: number; pesoQuadrado: number }
  participacao: {
    dias: number; diasPresente: number; diasJustificados: number
    votacoes: number; votou: number
    reunioes: number; reunioesPresente: number
  }
  fiscalizacao: { total: number; pontos: number; porInstrumento: Record<string, number> }
  cota: { gasto: number; limite: number; divulgacao: number; porTipo: Record<string, number>; ultimoMes: string | null }
  tribuna: { total: number; porTipo: Record<string, number> }
}

export const LISTA = (v: readonly (string | number)[]): string => v.map((x) => (typeof x === 'number' ? x : `'${x}'`)).join(', ')

/** Reunião que aconteceu. A encerrada com "termo" não teve quórum para abrir: não há votação, e a página oficial de presença não a conta. */
export const REALIZADA = `e.situacao LIKE 'Encerrada%' AND e.situacao <> 'Encerrada (Termo)'`

export interface Janela { inicio: string; fim: string }

/**
 * Dias em que cada um presidiu a Câmara. Pelo art. 17 do Regimento, o presidente só vota em escrutínio secreto ou para
 * desempatar: a votação em que ele não aparece na lista não é falta, e sai da conta.
 */
export function presidentesDaCamara(db: BancoFontes): (deputado: number, dia: string) => boolean {
  const cargos = db.prepare(
    `SELECT deputado_id AS dep, substr(inicio, 1, 10) AS de, coalesce(substr(fim, 1, 10), '9999-12-31') AS ate FROM membros WHERE orgao = 'MESA' AND cargo = 'Presidente'`,
  ).all() as { dep: number; de: string; ate: string }[]
  return (deputado, dia) => cargos.some((c) => c.dep === deputado && dia >= c.de && dia <= c.ate)
}

/** Condição no último registro de exercício da janela. O campo atual do cadastro muda depois da saída: quem perdeu o mandato aparece como "Não Eleito". */
function condicoes(db: BancoFontes, janela: Janela): Map<number, string> {
  const linhas = db.prepare(
    `SELECT deputado_id AS dep, condicao FROM historico WHERE situacao = 'Exercício' AND condicao <> '' AND substr(data_hora, 1, 10) BETWEEN ? AND ? ORDER BY data_hora, rowid`,
  ).all(janela.inicio, janela.fim) as { dep: number; condicao: string }[]
  return new Map(linhas.map((l) => [l.dep, l.condicao.charAt(0).toUpperCase() + l.condicao.slice(1).toLowerCase()]))
}

export function calcularBrutos(db: BancoFontes, janela: Janela, hoje: string): Brutos[] {
  const exercicio = exercicioDeTodos(db, janela)
  const condicao = condicoes(db, janela)
  const mapa = new Map<number, Brutos>()
  for (const d of db.prepare(`SELECT id, nome, partido, uf, url_foto, condicao FROM deputados ORDER BY id`).all() as
    { id: number; nome: string; partido: string | null; uf: string | null; url_foto: string | null; condicao: string | null }[]) {
    const intervalos = exercicio.get(d.id)
    if (!intervalos) continue
    mapa.set(d.id, {
      id: d.id, nome: d.nome, partido: d.partido ?? 'S/PARTIDO', uf: d.uf ?? '', foto: d.url_foto, condicao: condicao.get(d.id) ?? d.condicao,
      exercicio: intervalos, meses: mesesDe(intervalos),
      autoria: { total: 0, primeiroAutor: 0, porTipo: {}, pontos: 0, homenagens: 0 },
      relatorias: { total: 0 },
      efetividade: { propostas: 0, porEtapa: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 }, pesoPorEtapa: { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0 }, peso: 0, pesoQuadrado: 0 },
      participacao: { dias: 0, diasPresente: 0, diasJustificados: 0, votacoes: 0, votou: 0, reunioes: 0, reunioesPresente: 0 },
      fiscalizacao: { total: 0, pontos: 0, porInstrumento: {} },
      cota: { gasto: 0, limite: 0, divulgacao: 0, porTipo: {}, ultimoMes: null },
      tribuna: { total: 0, porTipo: {} },
    })
  }
  if (mapa.size === 0) throw new Error('nenhum deputado com exercício na janela: rode a coleta antes do cálculo')

  autoriaEEfetividade(db, janela, mapa)
  relatorias(db, janela, mapa)
  participacao(db, janela, mapa)
  fiscalizacao(db, janela, mapa)
  cota(db, janela, hoje, mapa)
  tribuna(db, janela, mapa)
  return [...mapa.values()]
}

/** O pedido de CPI por projeto de resolução (tipo 400) conta em fiscalização, não aqui também. */
export const NORMATIVA = `p.sigla IN (${LISTA(TIPOS_NORMATIVOS)}) AND coalesce(p.cod_tipo, 0) <> 400`
export const NA_JANELA = `substr(p.apresentacao, 1, 10) BETWEEN ? AND ?`
/** Proponentes de cada proposição, sejam deputados ou não: o crédito é dividido entre todos. */
export const PROPONENTES = `(SELECT COUNT(*) FROM autores x WHERE x.proposicao_id = p.id AND x.proponente = 1)`

function autoriaEEfetividade(db: BancoFontes, janela: Janela, mapa: Map<number, Brutos>): void {
  const linhas = db.prepare(
    `SELECT a.deputado_id AS dep, p.id, p.sigla, a.ordem, ${PROPONENTES} AS n,
       EXISTS(SELECT 1 FROM temas t WHERE t.proposicao_id = p.id AND t.tema = ?) AS homenagem,
       coalesce((SELECT etapa FROM andamentos d WHERE d.proposicao_id = p.id), 0) AS etapa
     FROM proposicoes p JOIN autores a ON a.proposicao_id = p.id AND a.proponente = 1 AND a.deputado_id IS NOT NULL
     WHERE ${NORMATIVA} AND ${NA_JANELA} GROUP BY a.deputado_id, p.id`,
  ).all(TEMA_HOMENAGEM, janela.inicio, janela.fim) as { dep: number; id: number; sigla: keyof typeof PESO_TIPO; ordem: number | null; n: number; homenagem: number; etapa: Etapa }[]
  for (const l of linhas) {
    const b = mapa.get(l.dep)
    if (!b) continue
    const peso = PESO_TIPO[l.sigla] * (l.homenagem ? FATOR_HOMENAGEM : 1)
    b.autoria.total++
    b.autoria.porTipo[l.sigla] = (b.autoria.porTipo[l.sigla] ?? 0) + 1
    b.autoria.pontos += peso / l.n
    if (l.homenagem) b.autoria.homenagens++
    if (l.ordem !== 1) continue
    // Só o primeiro autor responde pelo andamento: uma PEC com 171 assinaturas entraria em 171 carteiras.
    b.autoria.primeiroAutor++
    const { etapa } = l
    b.efetividade.propostas++
    b.efetividade.porEtapa[etapa]++
    b.efetividade.pesoPorEtapa[etapa] += peso
    b.efetividade.peso += peso
    b.efetividade.pesoQuadrado += peso * peso
  }
}

function relatorias(db: BancoFontes, janela: Janela, mapa: Map<number, Brutos>): void {
  // O parecer do relator é uma proposição assinada por ele. Refazer o parecer da mesma matéria, ou levá-lo ao Plenário, não soma.
  const linhas = db.prepare(
    `SELECT a.deputado_id AS dep, COUNT(DISTINCT p.principal_id) AS n
     FROM proposicoes p JOIN autores a ON a.proposicao_id = p.id AND a.deputado_id IS NOT NULL
     LEFT JOIN proposicoes m ON m.id = p.principal_id LEFT JOIN principais q ON q.id = p.principal_id
     WHERE p.sigla IN (${LISTA(PARECERES)}) AND ${NA_JANELA} AND coalesce(m.sigla, q.sigla) IN (${LISTA(TIPOS_RELATORIA)})
     GROUP BY a.deputado_id`,
  ).all(janela.inicio, janela.fim) as { dep: number; n: number }[]
  for (const l of linhas) {
    const b = mapa.get(l.dep)
    if (b) b.relatorias.total = l.n
  }
}

function participacao(db: BancoFontes, janela: Janela, mapa: Map<number, Brutos>): void {
  // Dias de sessão deliberativa do Plenário, pela lista oficial de presença. A Câmara já diz se a ausência foi justificada.
  const justificados = new Map<number, Set<string>>()
  const vistos = new Set<string>()
  const dias = db.prepare(
    `SELECT deputado_id AS dep, data, frequencia FROM presenca_plenario WHERE deputado_id IS NOT NULL AND data BETWEEN ? AND ?
     ORDER BY CASE frequencia WHEN 'presenca' THEN 0 WHEN 'justificada' THEN 1 ELSE 2 END`,
  ).all(janela.inicio, janela.fim) as { dep: number; data: string; frequencia: string }[]
  for (const d of dias) {
    const b = mapa.get(d.dep)
    const chave = `${d.dep}|${d.data}`
    if (!b || vistos.has(chave) || !estavaEmExercicio(b.exercicio, d.data)) continue
    vistos.add(chave)
    if (d.frequencia === 'justificada') {
      b.participacao.diasJustificados++
      justificados.set(d.dep, (justificados.get(d.dep) ?? new Set()).add(d.data))
      continue
    }
    b.participacao.dias++
    if (d.frequencia === 'presenca') b.participacao.diasPresente++
  }
  const conta = (b: Brutos, dia: string) => estavaEmExercicio(b.exercicio, dia) && !justificados.get(b.id)?.has(dia)

  // Votações nominais do Plenário: conta quem aparece na lista, com qualquer voto, obstrução ou presidindo (Artigo 17).
  const votos = new Map<string, Set<number>>()
  for (const v of db.prepare(
    `SELECT v.votacao_id AS id, v.deputado_id AS dep FROM votos v JOIN votacoes x ON x.id = v.votacao_id WHERE x.orgao = 'PLEN' AND x.data BETWEEN ? AND ?`,
  ).iterate(janela.inicio, janela.fim) as Iterable<{ id: string; dep: number }>) {
    votos.set(v.id, (votos.get(v.id) ?? new Set()).add(v.dep))
  }
  const preside = presidentesDaCamara(db)
  const dataDaVotacao = db.prepare(`SELECT data FROM votacoes WHERE id = ?`)
  for (const [id, quem] of votos) {
    const { data } = dataDaVotacao.get(id) as { data: string }
    for (const b of mapa.values()) {
      if (!conta(b, data)) continue
      const registrado = quem.has(b.id)
      if (!registrado && preside(b.id, data)) continue
      b.participacao.votacoes++
      if (registrado) b.participacao.votou++
    }
  }

  // Reuniões deliberativas de comissão permanente em que o deputado era titular (presidente e vice são titulares).
  const presentes = new Map<number, Set<number>>()
  for (const p of db.prepare(`SELECT evento_id AS e, deputado_id AS d FROM presencas`).iterate() as Iterable<{ e: number; d: number }>) {
    presentes.set(p.e, (presentes.get(p.e) ?? new Set()).add(p.d))
  }
  const titulares = new Map<number, { dep: number; de: string; ate: string }[]>()
  for (const m of db.prepare(
    `SELECT m.orgao_id AS o, m.deputado_id AS dep, substr(m.inicio, 1, 10) AS de, coalesce(substr(m.fim, 1, 10), '9999-12-31') AS ate
     FROM membros m JOIN orgaos g ON g.id = m.orgao_id WHERE g.tipo = 'Comissão Permanente' AND (m.cargo IN ('Titular', 'Presidente') OR m.cargo LIKE '%Vice-Presidente')`,
  ).all() as { o: number; dep: number; de: string; ate: string }[]) {
    titulares.set(m.o, [...(titulares.get(m.o) ?? []), m])
  }
  const reunioes = db.prepare(
    `SELECT e.id, substr(e.inicio, 1, 10) AS dia, group_concat(DISTINCT eo.orgao_id) AS orgaos
     FROM eventos e JOIN evento_orgaos eo ON eo.evento_id = e.id JOIN orgaos g ON g.id = eo.orgao_id AND g.tipo = 'Comissão Permanente'
     WHERE e.tipo IN ('Reunião Deliberativa', 'Audiência Pública e Deliberação') AND ${REALIZADA} AND substr(e.inicio, 1, 10) BETWEEN ? AND ? GROUP BY e.id`,
  ).all(janela.inicio, janela.fim) as { id: number; dia: string; orgaos: string }[]
  for (const r of reunioes) {
    const quem = presentes.get(r.id)
    if (!quem) continue // reunião sem lista de presença publicada
    const esperados = new Set<number>()
    for (const o of r.orgaos.split(',')) for (const t of titulares.get(Number(o)) ?? []) if (r.dia >= t.de && r.dia <= t.ate) esperados.add(t.dep)
    for (const dep of esperados) {
      const b = mapa.get(dep)
      if (!b || !conta(b, r.dia)) continue
      b.participacao.reunioes++
      if (quem.has(dep)) b.participacao.reunioesPresente++
    }
  }
}

function fiscalizacao(db: BancoFontes, janela: Janela, mapa: Map<number, Brutos>): void {
  const linhas = db.prepare(
    `SELECT a.deputado_id AS dep, p.cod_tipo AS tipo, ${PROPONENTES} AS n
     FROM proposicoes p JOIN autores a ON a.proposicao_id = p.id AND a.proponente = 1 AND a.deputado_id IS NOT NULL
     WHERE p.cod_tipo IN (${LISTA(INSTRUMENTOS.flatMap((i) => i.tipos))}) AND ${NA_JANELA} GROUP BY a.deputado_id, p.id`,
  ).all(janela.inicio, janela.fim) as { dep: number; tipo: number; n: number }[]
  for (const l of linhas) {
    const b = mapa.get(l.dep)
    const i = INSTRUMENTOS.find((x) => x.tipos.includes(l.tipo))
    if (!b || !i) continue
    b.fiscalizacao.total++
    b.fiscalizacao.pontos += 1 / l.n
    b.fiscalizacao.porInstrumento[i.chave] = (b.fiscalizacao.porInstrumento[i.chave] ?? 0) + 1
  }
}

const DIVULGACAO = /divulga[çc][ãa]o da atividade/i

function cota(db: BancoFontes, janela: Janela, hoje: string, mapa: Map<number, Brutos>): void {
  const meses = mesesFechados(janela.inicio, janela.fim, hoje)
  if (meses.length === 0) return
  const ultimo = meses[meses.length - 1]
  const chave = (ano: number, mes: number) => ano * 100 + mes
  const linhas = db.prepare(
    `SELECT deputado_id AS dep, tipo, SUM(${VALOR_PAGO}) AS valor FROM despesas WHERE ano * 100 + mes BETWEEN ? AND ? GROUP BY deputado_id, tipo`,
  ).all(chave(meses[0].ano, meses[0].mes), chave(ultimo.ano, ultimo.mes)) as { dep: number; tipo: string; valor: number }[]
  for (const b of mapa.values()) {
    b.cota.ultimoMes = `${ultimo.ano}-${String(ultimo.mes).padStart(2, '0')}`
    for (const m of meses) b.cota.limite += limiteDoMes(b.uf, m, b.exercicio)
  }
  for (const l of linhas) {
    const b = mapa.get(l.dep)
    if (!b) continue
    b.cota.gasto += l.valor
    b.cota.porTipo[l.tipo] = l.valor
    if (DIVULGACAO.test(l.tipo)) b.cota.divulgacao += l.valor
  }
}

function tribuna(db: BancoFontes, janela: Janela, mapa: Map<number, Brutos>): void {
  for (const l of db.prepare(
    `SELECT deputado_id AS dep, coalesce(tipo, 'Sem tipo') AS tipo, COUNT(*) AS n FROM discursos WHERE substr(data_hora, 1, 10) BETWEEN ? AND ? GROUP BY deputado_id, tipo`,
  ).all(janela.inicio, janela.fim) as { dep: number; tipo: string; n: number }[]) {
    const b = mapa.get(l.dep)
    if (!b) continue
    b.tribuna.total += l.n
    b.tribuna.porTipo[l.tipo] = l.n
  }
}
