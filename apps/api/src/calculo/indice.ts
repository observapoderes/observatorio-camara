/**
 * Nota do índice, a partir das contagens de cada deputado. Função pura: mesma entrada, mesma saída.
 * Fórmulas e justificativas em docs/METODOLOGIA.md; mudar um número aqui pede versão nova lá.
 */
import type { Brutos } from './brutos'
import { MINIMO_REUNIOES } from './brutos'
import { encolher, mediaDaReferencia, parcelaDoValorMaisComum, percentis, quantil, sorteador } from './estatistica'

export const VERSAO = 'v1'

export const DIMENSOES = ['produtividade', 'efetividade', 'participacao', 'fiscalizacao', 'cota'] as const
export type Dimensao = (typeof DIMENSOES)[number]
export type Pesos = Record<Dimensao, number>

export const PESOS: Pesos = { produtividade: 0.23, efetividade: 0.27, participacao: 0.23, fiscalizacao: 0.15, cota: 0.12 }
export const PARTES_PRODUTIVIDADE = { autoria: 0.7, relatorias: 0.3 }
export const PARTES_PARTICIPACAO = { plenario: 0.4, votacoes: 0.3, comissoes: 0.3 }
/** Meses (ou propostas efetivas, na efetividade) que a média da referência vale no encolhimento. */
export const K = 12
/** Mais que esta parcela da referência com a mesma taxa bruta é sinal de fonte quebrada: o cálculo para. */
export const LIMITE_IGUAIS = 0.9
/** Na efetividade o limite é maior: no sétimo mês da 57ª, 92% da referência ainda não tinha proposta com avanço. */
export const LIMITE_IGUAIS_EFETIVIDADE = 0.98

export interface Parametros {
  pesos: Pesos
  k: number
  /** Pontos de cada etapa da tramitação, de 0 a 4. */
  pontosEtapa: readonly [number, number, number, number, number]
}
export const PARAMETROS: Parametros = { pesos: PESOS, k: K, pontosEtapa: [0, 1, 2, 3, 4] }

export interface Resultado {
  id: number
  /** 0 a 100, uma casa. */
  nota: number
  /** Nota sem o encolhimento, só para conferência. */
  notaBruta: number
  dimensoes: Record<Dimensao, number>
  partes: { autoria: number; relatorias: number }
  naReferencia: boolean
  posicao: number | null
  /** Onde a posição cai em 90% das simulações, da melhor para a pior. */
  faixa: [number, number] | null
}

const porMes = (total: number, meses: number): number => (meses > 0 ? total / meses : 0)
const arredondar = (v: number): number => Math.round(v * 10) / 10

/** Taxa de participação: Plenário, votação nominal e comissões; sem comissão suficiente, as outras duas na proporção delas. */
export function taxaDeParticipacao(p: Brutos['participacao']): number | null {
  const partes: [number, number][] = []
  if (p.dias > 0) partes.push([PARTES_PARTICIPACAO.plenario, p.diasPresente / p.dias])
  if (p.votacoes > 0) partes.push([PARTES_PARTICIPACAO.votacoes, p.votou / p.votacoes])
  if (p.reunioes >= MINIMO_REUNIOES) partes.push([PARTES_PARTICIPACAO.comissoes, p.reunioesPresente / p.reunioes])
  const peso = partes.reduce((s, [w]) => s + w, 0)
  return peso > 0 ? partes.reduce((s, [w, v]) => s + w * v, 0) / peso : null
}

interface Taxas {
  autoria: number[]; relatorias: number[]; participacao: number[]; fiscalizacao: number[]; cota: number[]
  efetividade: number[]; propostasEfetivas: number[]; temPropostas: boolean[]; meses: number[]
}

function taxas(brutos: Brutos[], referencia: boolean[], pontosEtapa: Parametros['pontosEtapa']): Taxas {
  const participacao = brutos.map((b) => taxaDeParticipacao(b.participacao))
  const cota = brutos.map((b) => (b.cota.limite > 0 ? b.cota.gasto / b.cota.limite : null))
  // Quem não tem dado (exercício de poucos dias, sem sessão ou sem mês fechado) recebe a média da referência.
  const completar = (v: (number | null)[]): number[] => {
    const media = mediaDaReferencia(v.map((x) => x ?? 0), referencia.map((r, i) => r && v[i] !== null))
    return v.map((x) => x ?? media)
  }
  const maximo = pontosEtapa[4]
  const etapas = [0, 1, 2, 3, 4] as const
  return {
    meses: brutos.map((b) => b.meses),
    autoria: brutos.map((b) => porMes(b.autoria.pontos, b.meses)),
    relatorias: brutos.map((b) => porMes(b.relatorias.total, b.meses)),
    participacao: completar(participacao),
    fiscalizacao: brutos.map((b) => porMes(b.fiscalizacao.pontos, b.meses)),
    cota: completar(cota).map((v) => -v),
    temPropostas: brutos.map((b) => b.efetividade.peso > 0),
    propostasEfetivas: brutos.map((b) => (b.efetividade.pesoQuadrado > 0 ? b.efetividade.peso ** 2 / b.efetividade.pesoQuadrado : 0)),
    efetividade: brutos.map((b) => (b.efetividade.peso > 0
      ? etapas.reduce<number>((s, e) => s + b.efetividade.pesoPorEtapa[e] * pontosEtapa[e], 0) / (maximo * b.efetividade.peso) : 0)),
  }
}

type Notas = Record<Dimensao, number[]> & { autoria: number[]; partesRelatorias: number[] }

function notasPorDimensao(t: Taxas, referencia: boolean[], k: number, conferir: boolean): Notas {
  const reduzida = (v: number[]): number[] => {
    if (k === 0) return v
    const media = mediaDaReferencia(v, referencia)
    return v.map((x, i) => encolher(x, t.meses[i], media, k))
  }
  // A conferência olha a taxa antes do encolhimento: depois dele, zeros de quem tem meses diferentes deixam de ser iguais.
  const nota = (nome: string, bruta: number[], v = reduzida(bruta), ref = referencia): number[] => {
    if (conferir) {
      const p = parcelaDoValorMaisComum(bruta, ref)
      if (p > (nome === 'efetividade' ? LIMITE_IGUAIS_EFETIVIDADE : LIMITE_IGUAIS)) throw new Error(`${nome}: ${Math.round(p * 100)}% da referência tem o mesmo valor; fonte incompleta, nota não calculada`)
    }
    return percentis(v, ref)
  }
  // Quem não apresentou proposta não informa a média de avanço e fica com zero na dimensão.
  const comPropostas = referencia.map((r, i) => r && t.temPropostas[i])
  const mediaEfetividade = mediaDaReferencia(t.efetividade, comPropostas)
  const efetividade = nota('efetividade', t.efetividade, t.efetividade.map((e, i) => (k === 0 ? e : encolher(e, t.propostasEfetivas[i], mediaEfetividade, k))), comPropostas)
    .map((v, i) => (t.temPropostas[i] ? v : 0))
  const autoria = nota('autoria', t.autoria)
  const partesRelatorias = nota('relatorias', t.relatorias)
  return {
    autoria, partesRelatorias, efetividade,
    // A soma das duas partes volta a virar percentil: sem isso a dimensão variaria menos que as outras e pesaria menos que o anunciado.
    produtividade: percentis(autoria.map((a, i) => PARTES_PRODUTIVIDADE.autoria * a + PARTES_PRODUTIVIDADE.relatorias * partesRelatorias[i]), referencia),
    participacao: nota('participacao', t.participacao),
    fiscalizacao: nota('fiscalizacao', t.fiscalizacao),
    cota: nota('cota', t.cota),
  }
}

const somar = (n: Notas, pesos: Pesos, i: number): number => DIMENSOES.reduce((s, d) => s + pesos[d] * n[d][i], 0)

/** Compara os meses com uma casa, como o site os mostra: seis meses de calendário têm 181 a 184 dias, e o mês médio, 30,44. */
const cumpre = (meses: number, minimo: number): boolean => Math.round(meses * 10) / 10 >= minimo

export interface OpcoesIndice {
  /** Meses de exercício de quem forma a referência. */
  mesesMinReferencia: number
  /** Meses de exercício para ter posição; nulo: ninguém tem. */
  mesesMinPosicao: number | null
  parametros?: Parametros
  /** Simulações da faixa de posição; 0 desliga. */
  simulacoes?: number
  semente?: number
}

/** Ordem das posições: nota publicada, nota sem encolhimento, meses de exercício, nome e, por fim, o id. */
export function calcularIndice(brutos: Brutos[], o: OpcoesIndice): Resultado[] {
  const p = o.parametros ?? PARAMETROS
  const referencia = brutos.map((b) => cumpre(b.meses, o.mesesMinReferencia))
  const n = referencia.filter(Boolean).length
  if (n === 0) throw new Error(`nenhum deputado com ${o.mesesMinReferencia} meses de exercício para formar a referência`)
  const t = taxas(brutos, referencia, p.pontosEtapa)
  const notas = notasPorDimensao(t, referencia, p.k, true)
  const cruas = notasPorDimensao(t, referencia, 0, false)

  const saida: Resultado[] = brutos.map((b, i) => ({
    id: b.id,
    nota: arredondar(somar(notas, p.pesos, i)),
    notaBruta: arredondar(somar(cruas, p.pesos, i)),
    dimensoes: Object.fromEntries(DIMENSOES.map((d) => [d, arredondar(notas[d][i])])) as Record<Dimensao, number>,
    partes: { autoria: arredondar(notas.autoria[i]), relatorias: arredondar(notas.partesRelatorias[i]) },
    naReferencia: referencia[i],
    posicao: null,
    faixa: null,
  }))
  const comPosicao = o.mesesMinPosicao === null ? [] : brutos.map((_, i) => i).filter((i) => cumpre(brutos[i].meses, o.mesesMinPosicao!))
  comPosicao
    .slice()
    .sort((a, b) => saida[b].nota - saida[a].nota || saida[b].notaBruta - saida[a].notaBruta || brutos[b].meses - brutos[a].meses
      || brutos[a].nome.localeCompare(brutos[b].nome, 'pt-BR') || brutos[a].id - brutos[b].id)
    .forEach((i, ordem) => { saida[i].posicao = ordem + 1 })

  const simulacoes = o.simulacoes ?? 1000
  if (simulacoes > 0 && comPosicao.length > 0) {
    const faixas = faixaDePosicao(brutos, referencia, comPosicao, p, simulacoes, o.semente ?? 57)
    comPosicao.forEach((i, j) => { saida[i].faixa = faixas[j] })
  }
  return saida
}

/** Alternativas defensáveis de encolhimento e de escala de pontos, sorteadas junto com os pesos. */
const K_SIMULADOS = [6, 12, 24]
const ESCALAS: Parametros['pontosEtapa'][] = [[0, 1, 2, 3, 4], [0, 1, 2, 4, 8], [0, 1.5, 2.5, 3.5, 4]]

/**
 * Refaz a ordem `vezes` vezes com pesos entre 75% e 125% do valor, K e escala de pontos sorteados,
 * e devolve entre que posições cada deputado fica em 90% delas.
 */
function faixaDePosicao(brutos: Brutos[], referencia: boolean[], quem: number[], p: Parametros, vezes: number, semente: number): [number, number][] {
  const sorteio = sorteador(semente)
  const cenarios = ESCALAS.flatMap((escala) => {
    const t = taxas(brutos, referencia, escala)
    return K_SIMULADOS.map((k) => notasPorDimensao(t, referencia, k, false))
  })
  const posicoes = quem.map(() => new Array<number>(vezes))
  for (let v = 0; v < vezes; v++) {
    const n = cenarios[Math.floor(sorteio() * cenarios.length)]
    const brutosPesos = DIMENSOES.map((d) => p.pesos[d] * (0.75 + 0.5 * sorteio()))
    const total = brutosPesos.reduce((s, x) => s + x, 0)
    const pesos = Object.fromEntries(DIMENSOES.map((d, i) => [d, brutosPesos[i] / total])) as Pesos
    const valores = quem.map((i) => somar(n, pesos, i))
    quem.map((_, j) => j).sort((a, b) => valores[b] - valores[a] || quem[a] - quem[b]).forEach((j, ordem) => { posicoes[j][v] = ordem + 1 })
  }
  return posicoes.map((lista) => {
    lista.sort((a, b) => a - b)
    return [quantil(lista, 0.05), quantil(lista, 0.95)]
  })
}
