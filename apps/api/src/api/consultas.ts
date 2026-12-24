/**
 * Listas do perfil, direto do banco das fontes. Cada filtro repete o do cálculo (calculo/brutos.ts):
 * o total da lista tem de bater com a contagem publicada no ranking.
 */
import type { BancoFontes } from '../fontes/banco'
import { INSTRUMENTOS, LISTA, NA_JANELA, NORMATIVA, PARECERES, PROPONENTES, presidentesDaCamara, TEMA_HOMENAGEM, TIPOS_RELATORIA, VALOR_PAGO, type Janela } from '../calculo/brutos'
import { ROTULO_ETAPA, type Etapa } from '../calculo/etapas'
import { estavaEmExercicio, type Intervalo } from '../calculo/exercicio'
import { LIMITE_CONFERIDO_ATE, limiteDoMes } from '../calculo/limites-cota'
import type {
  ItemComissao, ItemDespesa, ItemDiscurso, ItemFiscalizacao, ItemProposicao, ItemRelatoria, ItemVotacao, RespostaDeputado, RespostaDespesas, RespostaFontes,
} from '../contrato'

export interface Pagina { pagina: number; porPagina: number }
export interface Fatia<T> { total: number; data: T[] }

const ficha = (id: number): string => `https://www.camara.leg.br/proposicoesWeb/fichadetramitacao?idProposicao=${id}`
const titulo = (sigla: string, numero: number | null, ano: number | null): string => (numero ? `${sigla} ${numero}/${ano || 's.a.'}` : sigla)
const fatiar = <T>(itens: T[], { pagina, porPagina }: Pagina): Fatia<T> => ({ total: itens.length, data: itens.slice((pagina - 1) * porPagina, pagina * porPagina) })
const centavos = (v: number): number => Math.round(v * 100) / 100
const contar = (db: BancoFontes, sql: string, args: unknown[]): number => (db.prepare(sql).get(...args) as { n: number }).n
const limite = ({ pagina, porPagina }: Pagina): [number, number] => [porPagina, (pagina - 1) * porPagina]

export function proposicoes(db: BancoFontes, dep: number, j: Janela, p: Pagina, f: { tipo?: string; etapa?: number }): Fatia<ItemProposicao> {
  const filtro = [f.tipo ? `p.sigla = ?` : '', f.etapa !== undefined ? `coalesce(d.etapa, 0) = ? AND a.ordem = 1` : ''].filter(Boolean).map((x) => ` AND ${x}`).join('')
  const de = `FROM proposicoes p JOIN autores a ON a.proposicao_id = p.id AND a.proponente = 1 AND a.deputado_id = ?
    LEFT JOIN andamentos d ON d.proposicao_id = p.id WHERE ${NORMATIVA} AND ${NA_JANELA}${filtro}`
  const args = [dep, j.inicio, j.fim, ...(f.tipo ? [f.tipo] : []), ...(f.etapa !== undefined ? [f.etapa] : [])]
  const linhas = db.prepare(
    `SELECT p.id, p.sigla, p.numero, p.ano, p.ementa, substr(p.apresentacao, 1, 10) AS data, min(a.ordem) AS ordem, p.situacao, ${PROPONENTES} AS n,
       EXISTS(SELECT 1 FROM temas t WHERE t.proposicao_id = p.id AND t.tema = '${TEMA_HOMENAGEM}') AS homenagem, coalesce(d.etapa, 0) AS etapa, d.evidencia, d.evidencia_data
     ${de} GROUP BY p.id ORDER BY p.apresentacao DESC, p.id DESC LIMIT ? OFFSET ?`,
  ).all(...args, ...limite(p)) as {
    id: number; sigla: string; numero: number | null; ano: number | null; ementa: string | null; data: string; ordem: number | null; situacao: string | null; n: number
    homenagem: number; etapa: Etapa; evidencia: string | null; evidencia_data: string | null
  }[]
  return {
    total: contar(db, `SELECT COUNT(DISTINCT p.id) AS n ${de}`, args),
    data: linhas.map((l) => ({
      id: l.id, titulo: titulo(l.sigla, l.numero, l.ano), ementa: l.ementa ?? '', data: l.data, tipo: l.sigla, primeiroAutor: l.ordem === 1, proponentes: l.n,
      homenagem: l.homenagem === 1, situacao: l.situacao, etapa: l.etapa, etapaRotulo: ROTULO_ETAPA[l.etapa],
      evidencia: l.evidencia ? { data: l.evidencia_data?.slice(0, 10) ?? null, descricao: l.evidencia } : null, url: ficha(l.id),
    })),
  }
}

export function relatorias(db: BancoFontes, dep: number, j: Janela, p: Pagina): Fatia<ItemRelatoria> {
  const linhas = db.prepare(
    `SELECT p.principal_id AS id, coalesce(m.sigla, q.sigla) AS sigla, coalesce(m.numero, q.numero) AS numero, coalesce(m.ano, q.ano) AS ano, coalesce(m.ementa, q.ementa) AS ementa,
       max(substr(p.apresentacao, 1, 10)) AS data, COUNT(DISTINCT p.id) AS pareceres
     FROM proposicoes p JOIN autores a ON a.proposicao_id = p.id AND a.deputado_id = ?
     LEFT JOIN proposicoes m ON m.id = p.principal_id LEFT JOIN principais q ON q.id = p.principal_id
     WHERE p.sigla IN (${LISTA(PARECERES)}) AND ${NA_JANELA} AND coalesce(m.sigla, q.sigla) IN (${LISTA(TIPOS_RELATORIA)}) GROUP BY p.principal_id ORDER BY data DESC, p.principal_id DESC`,
  ).all(dep, j.inicio, j.fim) as { id: number; sigla: string; numero: number | null; ano: number | null; ementa: string | null; data: string; pareceres: number }[]
  return fatiar(linhas.map((l) => ({ id: l.id, titulo: titulo(l.sigla, l.numero, l.ano), ementa: l.ementa ?? '', data: l.data, pareceres: l.pareceres, url: ficha(l.id) })), p)
}

/** Em escrutínio secreto a fonte registra quem votou, com o voto vazio. */
const VOTO: Record<string, string> = { 'Artigo 17': 'Presidiu', '': 'Voto secreto' }
/** Rótulos de quem não aparece na lista da votação. Só o último entra na conta: ver `participacao` em calculo/brutos.ts. */
const FORA_DA_LISTA = { justificada: 'Justificada', impedido: 'Impedido (art. 17)', semRegistro: 'Sem registro de voto' }

export function votacoes(db: BancoFontes, dep: number, j: Janela, exercicio: Intervalo[], p: Pagina, ano: number): Fatia<ItemVotacao> & { resumo: Record<string, number> } {
  const justificadas = new Set((db.prepare(
    `SELECT data FROM presenca_plenario WHERE deputado_id = ? GROUP BY data HAVING SUM(frequencia = 'presenca') = 0 AND SUM(frequencia = 'justificada') > 0`,
  ).all(dep) as { data: string }[]).map((r) => r.data))
  const linhas = db.prepare(
    `SELECT x.id, x.data, x.descricao, x.aprovacao, x.evento_id AS evento, v.deputado_id AS presente, v.voto,
       coalesce(CASE WHEN m.numero > 0 THEN m.sigla || ' ' || m.numero || '/' || m.ano END, o.titulo) AS materia, coalesce(m.ementa, o.ementa) AS ementa
     FROM votacoes x LEFT JOIN votos v ON v.votacao_id = x.id AND v.deputado_id = ?
     LEFT JOIN votacao_proposicoes o ON o.rowid = (SELECT min(y.rowid) FROM votacao_proposicoes y WHERE y.votacao_id = x.id AND y.papel = 'objeto')
     LEFT JOIN proposicoes m ON m.id = o.proposicao_id
     WHERE x.orgao = 'PLEN' AND x.data BETWEEN ? AND ? AND substr(x.data, 1, 4) = ? AND EXISTS (SELECT 1 FROM votos y WHERE y.votacao_id = x.id)
     ORDER BY coalesce(x.data_hora, x.data) DESC, x.id DESC`,
  ).all(dep, j.inicio, j.fim, String(ano)) as {
    id: string; data: string; descricao: string | null; aprovacao: number | null; evento: number | null; presente: number | null; voto: string | null; materia: string | null; ementa: string | null
  }[]
  const preside = presidentesDaCamara(db)
  const foraDaLista = (dia: string) => justificadas.has(dia) ? FORA_DA_LISTA.justificada : preside(dep, dia) ? FORA_DA_LISTA.impedido : FORA_DA_LISTA.semRegistro
  const itens = linhas.filter((l) => estavaEmExercicio(exercicio, l.data)).map((l) => ({
    ...l, voto: l.presente !== null ? VOTO[l.voto ?? ''] ?? l.voto! : foraDaLista(l.data),
  }))
  const resumo: Record<string, number> = {}
  for (const i of itens) resumo[i.voto] = (resumo[i.voto] ?? 0) + 1
  const f = fatiar(itens, p)
  return {
    total: f.total, resumo,
    data: f.data.map((l) => ({
      id: l.id, data: l.data, descricao: l.descricao ?? '', materia: l.materia, ementa: l.ementa, voto: l.voto,
      resultado: l.aprovacao === 1 ? 'aprovada' as const : l.aprovacao === 0 ? 'rejeitada' as const : null,
      url: l.evento ? `https://www.camara.leg.br/evento-legislativo/${l.evento}` : `https://dadosabertos.camara.leg.br/api/v2/votacoes/${encodeURIComponent(l.id)}`,
    })),
  }
}

interface LinhaMembro { orgaoId: number; sigla: string | null; nome: string | null; cargo: string; inicio: string | null; fim: string | null }
const membros = (db: BancoFontes, dep: number, filtro: string): LinhaMembro[] => db.prepare(
  `SELECT m.orgao_id AS orgaoId, m.orgao AS sigla, coalesce(m.orgao_nome, g.nome) AS nome, m.cargo, substr(m.inicio, 1, 10) AS inicio, substr(m.fim, 1, 10) AS fim
   FROM membros m LEFT JOIN orgaos g ON g.id = m.orgao_id WHERE m.deputado_id = ? AND m.cargo IS NOT NULL ${filtro} ORDER BY coalesce(m.fim, '9999') DESC, m.inicio DESC, nome`,
).all(dep) as LinhaMembro[]

export function comissoes(db: BancoFontes, dep: number, j: Janela, p: Pagina): Fatia<ItemComissao> {
  return fatiar(membros(db, dep, '').map((m) => ({
    orgaoId: m.orgaoId, sigla: m.sigla ?? '', nome: m.nome ?? '', cargo: m.cargo, inicio: m.inicio, fim: m.fim, ativo: m.fim === null || m.fim >= j.fim,
  })), p)
}

export const cargos = (db: BancoFontes, dep: number): RespostaDeputado['detalhe']['cargos'] =>
  membros(db, dep, `AND m.cargo NOT IN ('Titular', 'Suplente')`).map((m) => ({ cargo: m.cargo, orgao: m.sigla ?? '', nome: m.nome ?? '', inicio: m.inicio, fim: m.fim }))

export function fiscalizacao(db: BancoFontes, dep: number, j: Janela, p: Pagina): Fatia<ItemFiscalizacao> {
  const de = `FROM proposicoes p JOIN autores a ON a.proposicao_id = p.id AND a.proponente = 1 AND a.deputado_id = ?
    WHERE p.cod_tipo IN (${LISTA(INSTRUMENTOS.flatMap((i) => i.tipos))}) AND ${NA_JANELA}`
  const linhas = db.prepare(
    `SELECT DISTINCT p.id, p.cod_tipo AS tipo, p.sigla, p.numero, p.ano, p.ementa, substr(p.apresentacao, 1, 10) AS data, ${PROPONENTES} AS n ${de} ORDER BY p.apresentacao DESC, p.id DESC LIMIT ? OFFSET ?`,
  ).all(dep, j.inicio, j.fim, ...limite(p)) as { id: number; tipo: number; sigla: string; numero: number | null; ano: number | null; ementa: string | null; data: string; n: number }[]
  return {
    total: contar(db, `SELECT COUNT(DISTINCT p.id) AS n ${de}`, [dep, j.inicio, j.fim]),
    data: linhas.map((l) => ({
      id: l.id, instrumento: INSTRUMENTOS.find((i) => i.tipos.includes(l.tipo))!.rotulo, titulo: titulo(l.sigla, l.numero, l.ano), ementa: l.ementa ?? '', data: l.data, proponentes: l.n, url: ficha(l.id),
    })),
  }
}

export function discursos(db: BancoFontes, dep: number, j: Janela, p: Pagina, ano: number): Fatia<ItemDiscurso> {
  const de = `FROM discursos WHERE deputado_id = ? AND substr(data_hora, 1, 10) BETWEEN ? AND ? AND substr(data_hora, 1, 4) = ?`
  const args = [dep, j.inicio, j.fim, String(ano)]
  const linhas = db.prepare(`SELECT data_hora, tipo, fase, sumario, url_texto ${de} ORDER BY data_hora DESC LIMIT ? OFFSET ?`).all(...args, ...limite(p)) as
    { data_hora: string; tipo: string | null; fase: string | null; sumario: string | null; url_texto: string | null }[]
  return {
    total: contar(db, `SELECT COUNT(*) AS n ${de}`, args),
    data: linhas.map((l) => ({ data: l.data_hora.slice(0, 10), tipo: l.tipo ?? 'Sem tipo', fase: l.fase, sumario: l.sumario, url: enderecoDaCamara(l.url_texto) })),
  }
}

/** Só link http(s) do próprio Legislativo sai da API: o campo é texto livre da fonte. */
export function enderecoDaCamara(v: string | null): string | null {
  if (!v) return null
  try {
    const u = new URL(v)
    if (!/(^|\.)camara\.(leg|gov)\.br$/.test(u.hostname) || !/^https?:$/.test(u.protocol)) return null
    u.protocol = 'https:'
    return u.toString()
  } catch {
    return null
  }
}

export function despesas(
  db: BancoFontes, dep: { id: number; uf: string; exercicio: Intervalo[] }, j: Janela, p: Pagina, ano: number, tipo?: string,
): Fatia<ItemDespesa> & { resumo: RespostaDespesas['resumo'] } {
  const naJanela = `deputado_id = ? AND ano = ? AND ano * 100 + mes BETWEEN ${Number(j.inicio.slice(0, 4)) * 100 + Number(j.inicio.slice(5, 7))} AND ${Number(j.fim.slice(0, 4)) * 100 + Number(j.fim.slice(5, 7))}`
  const linhas = db.prepare(`SELECT ano, mes, data, tipo, fornecedor, cnpj, ${VALOR_PAGO} AS valor, glosa, url FROM despesas WHERE ${naJanela} ORDER BY mes DESC, data DESC, documento DESC`).all(dep.id, ano) as
    { ano: number; mes: number; data: string | null; tipo: string; fornecedor: string | null; cnpj: string | null; valor: number; glosa: number; url: string | null }[]
  const grupo = <K extends string | number>(chave: (l: (typeof linhas)[number]) => K) => {
    const m = new Map<K, { total: number; notas: number }>()
    for (const l of linhas) {
      const g = m.get(chave(l)) ?? { total: 0, notas: 0 }
      m.set(chave(l), { total: g.total + l.valor, notas: g.notas + 1 })
    }
    return [...m].map(([k, g]) => ({ k, total: centavos(g.total), notas: g.notas })).sort((a, b) => b.total - a.total)
  }
  const porMes = new Map(grupo((l) => l.mes).map((g) => [g.k, g.total]))
  const meses = Array.from({ length: 12 }, (_, i) => i + 1).filter((mes) => {
    const m = `${ano}-${String(mes).padStart(2, '0')}`
    return m >= j.inicio.slice(0, 7) && m <= j.fim.slice(0, 7)
  }).map((mes) => ({
    mes, total: porMes.get(mes) ?? 0,
    // Sem limite conferido para o mês, zero: o site mostra só o gasto.
    limite: `${ano}-${String(mes).padStart(2, '0')}` <= LIMITE_CONFERIDO_ATE.slice(0, 7) ? centavos(limiteDoMes(dep.uf, { ano, mes }, dep.exercicio)) : 0,
  }))
  const nomes = new Map(linhas.map((l) => [l.cnpj ?? l.fornecedor ?? '', l]))
  const f = fatiar(tipo ? linhas.filter((l) => l.tipo === tipo) : linhas, p)
  return {
    total: f.total,
    data: f.data.map((l) => ({
      ano: l.ano, mes: l.mes, data: l.data, tipo: l.tipo, fornecedor: l.fornecedor || 'Não informado', cnpj: l.cnpj, valor: centavos(l.valor), glosa: centavos(l.glosa), url: enderecoDaCamara(l.url),
    })),
    resumo: {
      gasto: centavos(linhas.reduce((a, l) => a + l.valor, 0)),
      limite: centavos(meses.reduce((a, m) => a + m.limite, 0)),
      porTipo: grupo((l) => l.tipo).map((g) => ({ tipo: g.k, total: g.total, notas: g.notas })),
      porMes: meses,
      fornecedores: grupo((l) => l.cnpj ?? l.fornecedor ?? '').slice(0, 10).map((g) => ({ nome: nomes.get(g.k)?.fornecedor || 'Não informado', cnpj: nomes.get(g.k)?.cnpj ?? null, total: g.total, notas: g.notas })),
    },
  }
}

export function perfil(db: BancoFontes, dep: number): RespostaDeputado['perfil'] {
  const d = db.prepare(`SELECT nome_civil, municipio_nascimento, uf_nascimento, escolaridade, email, gabinete FROM deputados WHERE id = ?`).get(dep) as
    { nome_civil: string | null; municipio_nascimento: string | null; uf_nascimento: string | null; escolaridade: string | null; email: string | null; gabinete: string | null } | undefined
  return {
    nomeCivil: d?.nome_civil ?? null, nascimento: { municipio: d?.municipio_nascimento ?? null, uf: d?.uf_nascimento ?? null }, escolaridade: d?.escolaridade ?? null,
    email: d?.email ?? null, gabinete: d?.gabinete ?? null, paginaOficial: `https://www.camara.leg.br/deputados/${dep}`,
  }
}

/** Uma linha por fonte: última coleta, última publicação informada e quantas linhas vieram. */
export const fontesColetadas = (db: BancoFontes): RespostaFontes['data'] =>
  db.prepare(
    `SELECT fonte, CASE WHEN COUNT(*) = 1 THEN max(url) END AS url, max(coletado_em) AS coletadoEm, max(modificado_em) AS publicadoEm, sum(linhas) AS linhas FROM coletas GROUP BY fonte ORDER BY fonte`,
  ).all() as RespostaFontes['data']

export const coletadoEm = (db: BancoFontes, fonte: string, chave = '%'): string | null =>
  (db.prepare(`SELECT max(coletado_em) AS em FROM coletas WHERE fonte = ? AND chave LIKE ?`).get(fonte, chave) as { em: string | null }).em
