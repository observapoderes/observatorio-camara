// Geometria do plenário: 513 cadeiras em 27 raios, um por unidade da federação. O raio cresce com a bancada.
// Fonte: DESIGN.md, seções 1 e 6. Funções puras, sem React.
// scripts/gerar-marca.mjs desenha a marca com as mesmas medidas; plenario.test.ts reprova se as duas se afastarem.

/**
 * Cadeiras de cada estado e do Distrito Federal. Vale para a 57ª legislatura e para a que começa em 01/02/2027.
 * A Constituição (art. 45, § 1º) fixa o mínimo de 8 e o máximo de 70.
 */
export const CADEIRAS_POR_UF: Readonly<Record<string, number>> = {
  AC: 8, AL: 9, AM: 8, AP: 8, BA: 39, CE: 22, DF: 8, ES: 10, GO: 17,
  MA: 18, MG: 53, MS: 8, MT: 8, PA: 17, PB: 12, PE: 25, PI: 10, PR: 30,
  RJ: 46, RN: 8, RO: 8, RR: 8, RS: 31, SC: 16, SE: 8, SP: 70, TO: 8,
}

export const TOTAL_CADEIRAS: number = Object.values(CADEIRAS_POR_UF).reduce((s, n) => s + n, 0)

/** Regiões na ordem do relógio a partir do alto, cada uma com seus estados em ordem de vizinhança. */
export const RAIOS_POR_REGIAO: { id: string; nome: string; ufs: string[] }[] = [
  { id: 'NE', nome: 'Nordeste', ufs: ['MA', 'PI', 'CE', 'RN', 'PB', 'PE', 'AL', 'SE', 'BA'] },
  { id: 'SE', nome: 'Sudeste', ufs: ['ES', 'RJ', 'MG', 'SP'] },
  { id: 'S', nome: 'Sul', ufs: ['PR', 'SC', 'RS'] },
  { id: 'CO', nome: 'Centro-Oeste', ufs: ['MS', 'GO', 'DF', 'MT'] },
  { id: 'N', nome: 'Norte', ufs: ['RO', 'AC', 'AM', 'RR', 'AP', 'PA', 'TO'] },
]

export const ORDEM_UFS: string[] = RAIOS_POR_REGIAO.flatMap((r) => r.ufs)

export const LARGURA_RAIO = 11
export const CORREDOR = 12.6
export const INICIO = CORREDOR / 2 // 6,3°
export const CENTRO = 120

/** Onde começa a primeira fileira e onde termina a 19ª, a última de São Paulo. */
export const RAIO_INTERNO = 44
export const RAIO_EXTERNO = 120
/**
 * Lugares por fileira, de dentro para fora, iguais em todos os raios. As 4 primeiras somam 8, a menor bancada;
 * as 19 somam 70, a maior. Nos dois limites a última fileira fica completa.
 */
export const LUGARES_POR_FILEIRA: readonly number[] = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5]
export const ALTURA_FILEIRA = (RAIO_EXTERNO - RAIO_INTERNO) / LUGARES_POR_FILEIRA.length // 4
/** Folga entre cadeiras vizinhas e entre as bancadas de dois estados, em unidades do quadro. */
export const FOLGA_CADEIRA = 0.9
export const FOLGA_ESTADO = 3

/** A sigla é mais larga que alta: fica um pouco mais longe dos lados para não encostar no contorno do raio escolhido. */
export const RAIO_SIGLA = { x: 135, y: 130 }
export const VIEWBOX = '-25 -16 290 272'

const cadeirasDe = (uf: string): number => {
  const n = CADEIRAS_POR_UF[uf]
  if (!n) throw new Error(`UF desconhecida: ${uf}`)
  return n
}

/** Ângulo (graus, 0 = norte, sentido do relógio) onde cada UF começa e termina. Todos os raios têm a mesma largura. */
export function angulosDaUf(uf: string): { ini: number; fim: number } {
  let ang = INICIO
  for (const regiao of RAIOS_POR_REGIAO) {
    for (const u of regiao.ufs) {
      if (u === uf) return { ini: ang, fim: ang + LARGURA_RAIO }
      ang += LARGURA_RAIO
    }
    ang += CORREDOR
  }
  throw new Error(`UF desconhecida: ${uf}`)
}

const arred = (n: number) => Math.round(n * 100) / 100

/** Ponto no raio `r`, ângulo `g` (graus, 0 = norte). */
export function ponto(r: number, g: number): [number, number] {
  const t = ((g - 90) * Math.PI) / 180
  return [arred(CENTRO + r * Math.cos(t)), arred(CENTRO + r * Math.sin(t))]
}

const par = ([x, y]: [number, number]) => `${x} ${y}`
/** Ângulo, em graus, que a distância `d` ocupa no raio `r`. */
const abertura = (d: number, r: number) => (Math.asin(d / r) * 180) / Math.PI

/** Setor de lados paralelos: a folga tem a mesma largura de dentro a fora. */
export function setor(ini: number, fim: number, r0: number, r1: number, folga: number): string {
  const d = (r: number) => abertura(folga / 2, r)
  return (
    `M${par(ponto(r0, ini + d(r0)))}L${par(ponto(r1, ini + d(r1)))}` +
    `A${arred(r1)} ${arred(r1)} 0 0 1 ${par(ponto(r1, fim - d(r1)))}L${par(ponto(r0, fim - d(r0)))}` +
    `A${arred(r0)} ${arred(r0)} 0 0 0 ${par(ponto(r0, ini + d(r0)))}Z`
  )
}

/** Quantas cadeiras a UF ocupa em cada fileira, de dentro para fora. Só a última pode ficar incompleta. */
export function fileirasDaUf(uf: string): number[] {
  const saida: number[] = []
  let resta = cadeirasDe(uf)
  for (const lugares of LUGARES_POR_FILEIRA) {
    if (resta <= 0) break
    saida.push(Math.min(lugares, resta))
    resta -= lugares
  }
  return saida
}

/** Raio onde a bancada termina. Fileira incompleta conta pela fração ocupada. */
export function fimDaBancada(uf: string): number {
  const f = fileirasDaUf(uf)
  const ultima = f.length - 1
  return RAIO_INTERNO + (ultima + f[ultima] / LUGARES_POR_FILEIRA[ultima]) * ALTURA_FILEIRA
}

/** Fileira (0 = a de dentro) da cadeira de índice `indice` (0 = a primeira da fileira de dentro). */
export function fileiraDaCadeira(uf: string, indice: number): number {
  let i = indice
  const fileiras = fileirasDaUf(uf)
  for (let f = 0; f < fileiras.length; f++) {
    if (i < fileiras[f]) return f
    i -= fileiras[f]
  }
  throw new Error(`Cadeira inexistente: ${uf} ${indice}`)
}

/**
 * Caminhos das cadeiras de uma UF, uma por item: fileira a fileira, de dentro para fora, no sentido do relógio.
 * A fileira incompleta fica no meio do raio. Os lados são retos: a curva mediria 0,02 unidade.
 */
export function caminhosDasCadeiras(uf: string, folga = FOLGA_CADEIRA): string[] {
  const { ini, fim } = angulosDaUf(uf)
  return fileirasDaUf(uf).flatMap((ocupadas, f) => {
    const r0 = RAIO_INTERNO + f * ALTURA_FILEIRA + folga / 2
    const r1 = r0 + ALTURA_FILEIRA - folga
    const margem = abertura((FOLGA_ESTADO - folga) / 2, (r0 + r1) / 2)
    const passo = (fim - ini - 2 * margem) / LUGARES_POR_FILEIRA[f]
    const comeco = (ini + fim - ocupadas * passo) / 2
    return Array.from({ length: ocupadas }, (_, i) => {
      const a = comeco + i * passo
      const b = a + passo
      const d0 = abertura(folga / 2, r0)
      const d1 = abertura(folga / 2, r1)
      return `M${par(ponto(r0, a + d0))}L${par(ponto(r1, a + d1))}L${par(ponto(r1, b - d1))}L${par(ponto(r0, b - d0))}Z`
    })
  })
}

/** Caminho de uma cadeira só. Para o plenário inteiro, use `caminhosDasCadeiras`. */
export function caminhoCadeira(uf: string, indice: number, folga = FOLGA_CADEIRA): string {
  const d = caminhosDasCadeiras(uf, folga)[indice]
  if (!d) throw new Error(`Cadeira inexistente: ${uf} ${indice}`)
  return d
}

/**
 * Raio inteiro da UF, da primeira à 19ª fileira, com margem `dentro` e `fora`. É o alvo de toque, o trilho e o
 * contorno de destaque: tem o mesmo tamanho para 8 ou 70 cadeiras.
 */
export function caminhoRaio(uf: string, dentro = 0, fora = 0, folga = 0): string {
  const { ini, fim } = angulosDaUf(uf)
  return setor(ini, fim, RAIO_INTERNO - dentro, RAIO_EXTERNO + fora, folga)
}

/** Posição do meio da sigla, no eixo do raio da UF. */
export function posicaoSigla(uf: string): { x: number; y: number } {
  const { ini, fim } = angulosDaUf(uf)
  const t = (((ini + fim) / 2 - 90) * Math.PI) / 180
  return { x: arred(CENTRO + RAIO_SIGLA.x * Math.cos(t)), y: arred(CENTRO + RAIO_SIGLA.y * Math.sin(t)) }
}

export interface CadeiraBase {
  nome: string
  /** Grupo da cadeira na bancada, do menor (dentro) para o maior (fora). Em votação: 0 Sim, 1 Não, 2 Abstenção etc. */
  ordem?: number | null
}

/**
 * Senta a bancada nas cadeiras da UF: por `ordem`, quando houver, e depois por nome. A saída tem sempre uma posição
 * por cadeira; sobra vira `null` (cadeira vaga) e fica por último, na ponta do raio. Excedente não aparece: passe só
 * quem está em exercício.
 */
export function distribuirCadeiras<T extends CadeiraBase>(uf: string, cadeiras: readonly T[]): (T | null)[] {
  const lista = cadeiras
    .slice()
    .sort((a, b) => (a.ordem ?? 0) - (b.ordem ?? 0) || a.nome.localeCompare(b.nome, 'pt-BR'))
  return Array.from({ length: cadeirasDe(uf) }, (_, i) => lista[i] ?? null)
}
