/** Funções puras do cálculo: percentil empírico, encolhimento e as guardas da população de referência. */

/**
 * Percentil empírico (0 a 100) de cada valor contra a referência: a parcela que está abaixo mais metade dos empates.
 * Não supõe distribuição normal. Quem está fora da referência é medido pela mesma régua, sem entrar nela.
 */
export function percentis(valores: number[], referencia: boolean[]): number[] {
  const base = valores.filter((_, i) => referencia[i]).sort((a, b) => a - b)
  const n = base.length
  if (n === 0) throw new Error('percentil sem população de referência')
  const TOLERANCIA = 1e-12
  /** Quantos da base são menores que v (`ate` = -tolerância) ou menores ou iguais (`ate` = +tolerância). */
  const contar = (limite: number): number => {
    let de = 0
    let ate = n
    while (de < ate) {
      const meio = (de + ate) >> 1
      if (base[meio] < limite) de = meio + 1
      else ate = meio
    }
    return de
  }
  return valores.map((v) => {
    const menores = contar(v - TOLERANCIA)
    const iguais = contar(v + TOLERANCIA) - menores
    return (100 * (menores + iguais / 2)) / n
  })
}

/** Puxa a taxa para a média da referência; pesa mais em quem tem pouca observação (`observado` pequeno). */
export const encolher = (taxa: number, observado: number, media: number, k: number): number =>
  (taxa * observado + media * k) / (observado + k)

export function mediaDaReferencia(valores: number[], referencia: boolean[]): number {
  let soma = 0
  let n = 0
  valores.forEach((v, i) => {
    if (referencia[i]) {
      soma += v
      n++
    }
  })
  if (n === 0) throw new Error('média sem população de referência')
  return soma / n
}

/** Parcela da referência que tem o valor mais comum (1 = todos iguais). */
export function parcelaDoValorMaisComum(valores: number[], referencia: boolean[]): number {
  const contagem = new Map<number, number>()
  let n = 0
  valores.forEach((v, i) => {
    if (!referencia[i]) return
    n++
    contagem.set(v, (contagem.get(v) ?? 0) + 1)
  })
  return n === 0 ? 1 : Math.max(...contagem.values()) / n
}

/** Correlação de postos de Spearman, com empates no posto médio. */
export function spearman(a: number[], b: number[]): number {
  const postos = (v: number[]): number[] => {
    const ordem = v.map((x, i) => [x, i] as const).sort((x, y) => x[0] - y[0])
    const r = new Array<number>(v.length)
    for (let i = 0; i < ordem.length;) {
      let j = i
      while (j + 1 < ordem.length && ordem[j + 1][0] === ordem[i][0]) j++
      for (let k = i; k <= j; k++) r[ordem[k][1]] = (i + j) / 2 + 1
      i = j + 1
    }
    return r
  }
  const x = postos(a)
  const y = postos(b)
  const mx = x.reduce((s, v) => s + v, 0) / x.length
  const my = y.reduce((s, v) => s + v, 0) / y.length
  let xy = 0
  let xx = 0
  let yy = 0
  x.forEach((v, i) => {
    xy += (v - mx) * (y[i] - my)
    xx += (v - mx) ** 2
    yy += (y[i] - my) ** 2
  })
  return xy / Math.sqrt(xx * yy)
}

/** Sorteio repetível: a mesma semente dá a mesma faixa de posição em qualquer máquina. */
export function sorteador(semente: number): () => number {
  let s = semente >>> 0
  return () => {
    s = (s + 0x6d2b79f5) >>> 0
    let t = s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

/** Valor na fração `q` (0 a 1) de uma lista já ordenada, sem interpolar. */
export const quantil = (ordenado: number[], q: number): number => ordenado[Math.min(ordenado.length - 1, Math.max(0, Math.round(q * (ordenado.length - 1))))]
