/**
 * Legislaturas da Câmara: datas, fases e régua de cada uma.
 *
 * Módulo puro, sem rede nem banco. Uma legislatura vai de 1º de fevereiro de
 * `2023 + 4 * (N - 57)` a 31 de janeiro quatro anos depois. A data de "hoje" é
 * sempre a de Brasília (America/Sao_Paulo), e fora de produção pode ser
 * simulada por `RELOGIO_SIMULADO` para ensaiar a virada.
 */

/** De onde sai o "agora": só fora de produção o relógio pode ser simulado. */
export interface Relogio {
  ENVIRONMENT?: string
  RELOGIO_SIMULADO?: string
}

// Regras da nota que dependem do tempo: todas aqui, com nome.
/** Meses de legislatura sem nota nem posição (só registros). */
export const MESES_SEM_NOTA = 6
/** Meses de exercício que a régua exige a partir do 12º mês da legislatura. */
export const MESES_REGUA_NOTA = 12
/** Meses de exercício para ter posição, a partir do 24º mês da legislatura. */
export const MESES_POSICAO = 24
/** Dias depois do fim da legislatura em que o ranking final pode ser congelado. */
export const DIAS_FECHAMENTO_MINIMO = 15
/** Dia em que o ranking final é congelado de qualquer jeito, com aviso. */
export const DIAS_FECHAMENTO_LIMITE = 30

/** Nos primeiros dias da legislatura a lista da Câmara ainda se completa: a coleta de abertura se repete todo dia. */
export const DIAS_COLETA_DIARIA_ABERTURA = 14

/** Snapshot da legislatura corrente mais novo que isto dispensa a coleta de abertura (o semanal acabou de rodar). */
export const HORAS_SNAPSHOT_RECENTE = 6

const PRIMEIRA = 57
const ANO_PRIMEIRA = 2023
const ANOS_POR_LEGISLATURA = 4

export interface Legislatura {
  numero: number
  /** AAAA-MM-DD, inclusive. */
  inicio: string
  /** AAAA-MM-DD, inclusive. */
  fim: string
  /** Todos os anos civis que a legislatura toca (cinco: o primeiro e o último são parciais). */
  anos: number[]
  rotulo: string
}

export type FaseLegislatura = 'registros' | 'parcial' | 'plena'

export interface ReguaVigente {
  fase: FaseLegislatura
  publicaNota: boolean
  /** Meses de exercício da população de referência (z-score e shrinkage). Nulo sem nota. */
  mesesMinReferencia: number | null
  /** Meses de exercício para ter posição. Nulo sem nota. */
  mesesMinPosicao: number | null
}

export function legislatura(n: number): Legislatura {
  const ano = ANO_PRIMEIRA + ANOS_POR_LEGISLATURA * (n - PRIMEIRA)
  return {
    numero: n,
    inicio: `${ano}-02-01`,
    fim: `${ano + ANOS_POR_LEGISLATURA}-01-31`,
    anos: Array.from({ length: ANOS_POR_LEGISLATURA + 1 }, (_, i) => ano + i),
    rotulo: `${n}ª Legislatura`,
  }
}

/**
 * Confere `RELOGIO_SIMULADO` fora de produção: precisa ser data e hora ISO com
 * fuso (`2027-02-08T09:00:00-03:00` ou `...Z`). Valor inválido não pode cair
 * calado no relógio real, senão o ensaio da virada dá falso positivo.
 */
export function validarRelogio(env: Relogio): void {
  const v = env.RELOGIO_SIMULADO
  if (env.ENVIRONMENT === 'production' || !v) return
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(v) || Number.isNaN(new Date(v).getTime())) {
    throw new Error(`RELOGIO_SIMULADO inválido: "${v}" (use data e hora ISO com fuso, ex.: 2027-02-08T09:00:00-03:00)`)
  }
}

/** Instante atual. Só `RELOGIO_SIMULADO` válido e fora de produção o substitui. */
export function agora(env: Relogio): Date {
  if (env.ENVIRONMENT !== 'production' && env.RELOGIO_SIMULADO) {
    const t = new Date(env.RELOGIO_SIMULADO)
    if (!Number.isNaN(t.getTime())) return t
  }
  return new Date()
}

const FORMATO_BRASILIA = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
})

/** Dia do instante em Brasília, AAAA-MM-DD. */
export function diaBrasilia(instante: Date): string {
  return FORMATO_BRASILIA.format(instante)
}

/** Dia de hoje em Brasília, AAAA-MM-DD. */
export function hojeBrasilia(env: Relogio): string {
  return diaBrasilia(agora(env))
}

/** Número da legislatura que contém o dia (AAAA-MM-DD). */
export function legislaturaEm(dia: string): number {
  const ano = Number(dia.slice(0, 4))
  const mes = Number(dia.slice(5, 7))
  const anoInicio = mes >= 2 ? ano : ano - 1
  return PRIMEIRA + Math.floor((anoInicio - ANO_PRIMEIRA) / ANOS_POR_LEGISLATURA)
}

export function legislaturaCorrente(env: Relogio): Legislatura {
  return legislatura(legislaturaEm(hojeBrasilia(env)))
}

/** Meses inteiros desde o início da legislatura (0 antes e no primeiro mês). */
export function mesesDecorridos(leg: Legislatura, dia: string): number {
  const meses = (Number(dia.slice(0, 4)) - Number(leg.inicio.slice(0, 4))) * 12
    + (Number(dia.slice(5, 7)) - Number(leg.inicio.slice(5, 7)))
  return Math.max(meses, 0)
}

/**
 * Régua da legislatura no dia. Antes de `MESES_SEM_NOTA` não há nota; até o
 * 12º mês a referência é de 6 meses; depois, de 12. A posição existe entre quem
 * cumpre a régua da nota e, a partir de `MESES_POSICAO`, entre quem tem 24 meses.
 * Legislatura encerrada vale como "plena, 24".
 */
export function reguaVigente(leg: Legislatura, dia: string): ReguaVigente {
  const m = mesesDecorridos(leg, dia)
  if (m < MESES_SEM_NOTA) {
    return { fase: 'registros', publicaNota: false, mesesMinReferencia: null, mesesMinPosicao: null }
  }
  if (m < MESES_REGUA_NOTA) {
    return { fase: 'parcial', publicaNota: true, mesesMinReferencia: MESES_SEM_NOTA, mesesMinPosicao: MESES_SEM_NOTA }
  }
  return {
    fase: 'plena', publicaNota: true,
    mesesMinReferencia: MESES_REGUA_NOTA,
    mesesMinPosicao: m < MESES_POSICAO ? MESES_REGUA_NOTA : MESES_POSICAO,
  }
}

/** Dia (AAAA-MM-DD) em que a nota passa a ser publicada. */
export function notaAPartirDe(leg: Legislatura): string {
  const ano = Number(leg.inicio.slice(0, 4)) + Math.floor((Number(leg.inicio.slice(5, 7)) - 1 + MESES_SEM_NOTA) / 12)
  const mes = ((Number(leg.inicio.slice(5, 7)) - 1 + MESES_SEM_NOTA) % 12) + 1
  return `${ano}-${String(mes).padStart(2, '0')}-${leg.inicio.slice(8, 10)}`
}

/**
 * Meses (1 a 12) do ano civil que pertencem à legislatura: fevereiro a dezembro
 * no primeiro ano, só janeiro no último. Nulo para ano fora dela.
 */
export function mesesDoAno(leg: Legislatura, ano: number): [number, number] | null {
  if (!leg.anos.includes(ano)) return null
  const primeiro = ano === leg.anos[0]
  const ultimo = ano === leg.anos[leg.anos.length - 1]
  return [primeiro ? Number(leg.inicio.slice(5, 7)) : 1, ultimo ? Number(leg.fim.slice(5, 7)) : 12]
}

/** Data oficial do prêmio: 30 de novembro do último ano da legislatura. A apuração vai até esse dia, inclusive. */
export function dataOficialDoPremio(leg: Legislatura): string {
  return `${Number(leg.inicio.slice(0, 4)) + ANOS_POR_LEGISLATURA - 1}-11-30`
}

/** Janela de datas da legislatura inteira, no formato que a coleta usa. */
export function periodoDaLegislatura(leg: Legislatura): { inicio: string; fim: string } {
  return { inicio: leg.inicio, fim: leg.fim }
}
