/** Da base de fontes ao ranking gravado: contagens, nota, linha pública e detalhe do perfil. */
import { ultimaColeta, type BancoFontes } from '../fontes/banco'
import { diasDeSessaoDeliberativa, PRAZO_PRESENCA_DIAS } from '../fontes/presenca'
import { calcularBrutos, INSTRUMENTOS, type Brutos } from '../calculo/brutos'
import { gravarAndamentos, type EtapaPelaTramitacao } from '../calculo/etapas'
import { mesesFechados } from '../calculo/limites-cota'
import { calcularIndice, VERSAO, type Resultado } from '../calculo/indice'
import type { Avaliacao } from '../contrato'
import { agora, hojeBrasilia, reguaVigente, type Legislatura, type Relogio } from '../services/legislatura'
import { gravarRanking, type BancoRankings, type CabecalhoRanking, type DetalheGravado, type LinhaRanking } from './banco'

const casa = (v: number): number => Math.round(v * 10) / 10
const centavos = (v: number): number => Math.round(v * 100) / 100
const pct = (parte: number, todo: number): number | null => (todo > 0 ? casa((100 * parte) / todo) : null)

const listar = (v: Record<string, number>): { tipo: string; total: number }[] =>
  Object.entries(v).map(([tipo, total]) => ({ tipo, total: centavos(total) })).sort((a, b) => b.total - a.total || a.tipo.localeCompare(b.tipo, 'pt-BR'))

export function linhaDoRanking(b: Brutos, r: Resultado | null): LinhaRanking {
  const ultimo = b.exercicio[b.exercicio.length - 1]
  const e = b.efetividade.porEtapa
  const avaliacao: Avaliacao = {
    deputadoId: b.id, nome: b.nome, partido: b.partido, uf: b.uf, fotoUrl: b.foto, condicao: b.condicao,
    emExercicio: ultimo.aberto, primeiroDia: b.exercicio[0].de, ultimoDia: ultimo.aberto ? null : ultimo.ate, meses: casa(b.meses),
    nota: r?.nota ?? null, posicao: r?.posicao ?? null, faixa: r?.faixa ?? null, dimensoes: r?.dimensoes ?? null,
    proposicoes: b.autoria.total, aprovadas: e[2] + e[3] + e[4], normas: e[4], relatorias: b.relatorias.total,
    presenca: pct(b.participacao.diasPresente, b.participacao.dias),
    votacoes: pct(b.participacao.votou, b.participacao.votacoes),
    comissoes: pct(b.participacao.reunioesPresente, b.participacao.reunioes),
    fiscalizacao: b.fiscalizacao.total,
    cotaUso: pct(b.cota.gasto, b.cota.limite), cotaGasto: centavos(b.cota.gasto),
    discursos: b.tribuna.total,
  }
  const detalhe: DetalheGravado = {
    notaBruta: r?.notaBruta ?? null,
    exercicio: b.exercicio,
    partes: r?.partes ?? null,
    autoria: { ...b.autoria, pontos: Math.round(b.autoria.pontos * 100) / 100 },
    etapas: b.efetividade.porEtapa,
    participacao: b.participacao,
    fiscalizacao: INSTRUMENTOS.map((i) => ({ chave: i.chave, rotulo: i.rotulo, total: b.fiscalizacao.porInstrumento[i.chave] ?? 0 })),
    cota: { gasto: centavos(b.cota.gasto), limite: centavos(b.cota.limite), divulgacao: centavos(b.cota.divulgacao), ultimoMes: b.cota.ultimoMes, porTipo: listar(b.cota.porTipo) },
    tribuna: { total: b.tribuna.total, porTipo: listar(b.tribuna.porTipo) },
  }
  return { avaliacao, detalhe }
}

/** O que a coleta precisa ter trazido. Fonte ausente derruba o cálculo: nota com buraco é pior que nota velha. */
export const FONTES_EXIGIDAS = [
  'proposicoes', 'proposicoesAutores', 'proposicoesTemas', 'votacoes', 'votacoesVotos', 'votacoesProposicoes', 'eventos', 'eventosOrgaos',
  'eventosPresencaDeputados', 'orgaos', 'orgaosDeputados', 'principais', 'deputados', 'presencaPlenario', 'discursos', 'despesas',
]

const anosDa = (j: { inicio: string; fim: string }): number[] => {
  const de = Number(j.inicio.slice(0, 4))
  return Array.from({ length: Number(j.fim.slice(0, 4)) - de + 1 }, (_, i) => de + i)
}

/** Sem nota (seis primeiros meses) bastam os deputados: no começo da legislatura ainda não há voto nem despesa. */
export function conferirFontes(db: BancoFontes, publicaNota: boolean, janela: { inicio: string; fim: string }, hoje: string): void {
  const tem = new Set((db.prepare(`SELECT DISTINCT fonte FROM coletas WHERE linhas > 0`).all() as { fonte: string }[]).map((r) => r.fonte))
  const faltam = (publicaNota ? FONTES_EXIGIDAS : ['deputados']).filter((f) => !tem.has(f))
  if (faltam.length > 0) throw new Error(`cálculo interrompido: falta coletar ${faltam.join(', ')}`)
  if (!publicaNota) return
  if (mesesFechados(janela.inicio, janela.fim, hoje, '9999-12-31').length > mesesFechados(janela.inicio, janela.fim, hoje).length) {
    throw new Error('cálculo interrompido: há mês fechado sem limite da cota conferido; atualize as tabelas em calculo/limites-cota.ts')
  }
  const semColeta = db.prepare(
    `SELECT COUNT(*) AS n FROM deputados d JOIN json_each(?) a
     WHERE NOT EXISTS (SELECT 1 FROM coletas c WHERE c.fonte = 'despesas' AND c.chave = d.id || ':' || a.value)`,
  ).get(JSON.stringify(anosDa(janela))) as { n: number }
  if (semColeta.n > 0) throw new Error(`cálculo interrompido: coleta da cota incompleta, faltam ${semColeta.n} pares de deputado e ano`)
  const semDiscursos = db.prepare(`SELECT COUNT(*) AS n FROM deputados d WHERE NOT EXISTS (SELECT 1 FROM coletas c WHERE c.fonte = 'discursos' AND c.chave = d.id)`).get() as { n: number }
  if (semDiscursos.n > 0) throw new Error(`cálculo interrompido: faltam os discursos de ${semDiscursos.n} deputados`)
  const exigida = new Date(Date.parse(`${hoje}T12:00:00Z`) - PRAZO_PRESENCA_DIAS * 86_400_000).toISOString().slice(0, 10)
  const semPresenca = diasDeSessaoDeliberativa(db, janela.inicio, janela.fim < exigida ? janela.fim : exigida).filter((d) => !ultimaColeta(db, 'presencaPlenario', d))
  if (semPresenca.length > 0) throw new Error(`cálculo interrompido: falta a presença de ${semPresenca.length} dias de sessão (${semPresenca.slice(0, 3).join(', ')})`)
  const sigepa = db.prepare(`SELECT COUNT(*) AS n FROM despesas WHERE tipo LIKE '%SIGEPA%'`).get() as { n: number }
  if (sigepa.n === 0) throw new Error('cálculo interrompido: as despesas vieram sem as passagens SIGEPA')
  const semCarteira = db.prepare(
    `SELECT COUNT(*) AS n FROM deputados d WHERE d.em_exercicio = 1 AND NOT EXISTS (SELECT 1 FROM presenca_plenario p WHERE p.deputado_id = d.id)`,
  ).get() as { n: number }
  if (semCarteira.n > 25) throw new Error(`cálculo interrompido: ${semCarteira.n} deputados em exercício sem presença ligada`)
}

export interface OpcoesCalculo {
  simulacoes?: number
  semConferirFontes?: boolean
  /** Dia (AAAA-MM-DD) que faz as vezes de "hoje" no cálculo. É o corte do prêmio; o ranking do site nunca usa. */
  corte?: string
}

/** Calcula sem gravar. Na fase de registros devolve as contagens, sem nota. */
export function montarRanking(
  fontes: BancoFontes, leg: Legislatura, relogio: Relogio, o: OpcoesCalculo = {},
): { linhas: LinhaRanking[]; dadosAte: string; etapasPelaTramitacao?: EtapaPelaTramitacao[] } {
  const real = hojeBrasilia(relogio)
  const hoje = o.corte ?? real
  if (hoje > real) throw new Error(`corte em ${hoje}, que ainda não chegou`)
  const fim = hoje < leg.fim ? hoje : leg.fim
  const janela = { inicio: leg.inicio, fim }
  const regua = reguaVigente(leg, fim)
  if (!o.semConferirFontes) conferirFontes(fontes, regua.publicaNota, janela, hoje)
  // Com corte anterior ao dia do cálculo (prêmio), a situação publicada depois dele só prova etapa pela tramitação oficial,
  // que a apuração coleta antes. Sem corte, ou com corte no próprio dia, o caminho é o de sempre e nada depende dela.
  const pelaTramitacao = hoje < real
  const etapasPelaTramitacao = gravarAndamentos(fontes, janela, { pelaTramitacao })
  const brutos = calcularBrutos(fontes, janela, hoje)
  const resultados = regua.publicaNota
    ? new Map(calcularIndice(brutos, { mesesMinReferencia: regua.mesesMinReferencia!, mesesMinPosicao: regua.mesesMinPosicao, simulacoes: o.simulacoes }).map((r) => [r.id, r]))
    : null
  const linhas = brutos.map((b) => linhaDoRanking(b, resultados?.get(b.id) ?? null))
  // A lista só acompanha o resultado quando alguma etapa veio da tramitação; sem isso, o cálculo com corte é o que se faria no dia.
  return etapasPelaTramitacao.length > 0 ? { linhas, dadosAte: fim, etapasPelaTramitacao } : { linhas, dadosAte: fim }
}

export function calcularEGravar(fontes: BancoFontes, rankings: BancoRankings, leg: Legislatura, relogio: Relogio, o: Omit<OpcoesCalculo, 'corte'> = {}): CabecalhoRanking {
  const { linhas, dadosAte } = montarRanking(fontes, leg, relogio, o)
  const regua = reguaVigente(leg, dadosAte)
  return gravarRanking(rankings, {
    legislatura: leg.numero, calculadoEm: agora(relogio).toISOString(), dadosAte, metodologia: VERSAO,
    fase: regua.fase, publicaNota: regua.publicaNota, mesesMinPosicao: regua.mesesMinPosicao,
  }, linhas)
}
