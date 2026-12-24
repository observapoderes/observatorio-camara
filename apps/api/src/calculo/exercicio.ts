/**
 * Dias de exercício do mandato, a partir do histórico de situação que a Câmara publica.
 *
 * Só a situação `Exercício` conta. O período começa no dia do registro que a traz e termina na véspera
 * do registro seguinte com outra situação (licença, suplência, vacância, suspensão). O fim de mandato é registrado
 * às 23h59 do último dia, que conta. Registros sem situação
 * (mudança de nome, partido no início da legislatura) não mudam nada. Dois registros no mesmo minuto valem
 * na ordem em que a fonte os publica: a convocação vem antes da reassunção.
 *
 * Conferência feita na 57ª Legislatura: a soma de deputados em exercício por dia dá 513 em 1.021 dias, nunca
 * passa de 514 nem cai abaixo de 504, e o estado no último dia é igual ao da lista oficial.
 */
import type { BancoFontes } from '../fontes/banco'

export interface Intervalo {
  /** AAAA-MM-DD, inclusive. */
  de: string
  /** AAAA-MM-DD, inclusive. */
  ate: string
  /** Continua em exercício no fim da janela. */
  aberto: boolean
}

export interface RegistroSituacao {
  data_hora: string
  situacao: string | null
}

const DIA_MS = 86_400_000
/** Mês médio do calendário gregoriano, para transformar dias em meses. */
export const DIAS_POR_MES = 30.4375

const numeroDoDia = (dia: string): number => Math.round(Date.parse(`${dia}T00:00:00Z`) / DIA_MS)
const diaDoNumero = (n: number): string => new Date(n * DIA_MS).toISOString().slice(0, 10)

/** Intervalos de exercício dentro da janela [inicio, fim], com os registros na ordem da fonte. */
export function intervalosDeExercicio(registros: RegistroSituacao[], janela: { inicio: string; fim: string }): Intervalo[] {
  const ordenados = registros
    .map((r, i) => ({ ...r, i }))
    .filter((r) => r.situacao)
    .sort((a, b) => (a.data_hora < b.data_hora ? -1 : a.data_hora > b.data_hora ? 1 : a.i - b.i))
  /** `saida` é o primeiro dia fora do exercício. */
  const brutos: { de: string; saida: string | null }[] = []
  let entrada: string | null = null
  for (const r of ordenados) {
    const dia = r.data_hora.slice(0, 10)
    if (r.situacao === 'Exercício') entrada ??= dia
    else if (entrada !== null) {
      brutos.push({ de: entrada, saida: r.situacao === 'FIM_MANDATO' ? diaDoNumero(numeroDoDia(dia) + 1) : dia })
      entrada = null
    }
  }
  if (entrada !== null) brutos.push({ de: entrada, saida: null })

  const inicio = numeroDoDia(janela.inicio)
  const fim = numeroDoDia(janela.fim)
  const saida: Intervalo[] = []
  for (const b of brutos) {
    const de = Math.max(numeroDoDia(b.de), inicio)
    const ate = Math.min(b.saida === null ? fim : numeroDoDia(b.saida) - 1, fim)
    if (ate < de) continue
    const anterior = saida[saida.length - 1]
    const aberto = b.saida === null || numeroDoDia(b.saida) > fim
    // Saída e volta no mesmo dia (troca de vaga, reassunção): é um período só.
    if (anterior && numeroDoDia(anterior.ate) + 1 >= de) Object.assign(anterior, { ate: diaDoNumero(ate), aberto })
    else saida.push({ de: diaDoNumero(de), ate: diaDoNumero(ate), aberto })
  }
  return saida
}

export const diasDe = (intervalos: Intervalo[]): number =>
  intervalos.reduce((s, i) => s + numeroDoDia(i.ate) - numeroDoDia(i.de) + 1, 0)

export const mesesDe = (intervalos: Intervalo[]): number => diasDe(intervalos) / DIAS_POR_MES

/** O dia (ou o dia de um instante) cai em período de exercício. */
export const estavaEmExercicio = (intervalos: Intervalo[], instante: string): boolean => {
  const dia = instante.slice(0, 10)
  return intervalos.some((i) => dia >= i.de && dia <= i.ate)
}

/** Intervalos de todos os deputados do banco. Quem não exerceu o mandato na janela fica fora do mapa. */
export function exercicioDeTodos(db: BancoFontes, janela: { inicio: string; fim: string }): Map<number, Intervalo[]> {
  const porDeputado = new Map<number, RegistroSituacao[]>()
  const linhas = db.prepare(`SELECT deputado_id, data_hora, situacao FROM historico ORDER BY rowid`).all() as (RegistroSituacao & { deputado_id: number })[]
  for (const l of linhas) {
    const lista = porDeputado.get(l.deputado_id)
    if (lista) lista.push(l)
    else porDeputado.set(l.deputado_id, [l])
  }
  const mapa = new Map<number, Intervalo[]>()
  for (const [id, registros] of porDeputado) {
    const i = intervalosDeExercicio(registros, janela)
    if (i.length > 0) mapa.set(id, i)
  }
  return mapa
}
