/**
 * Limite mensal da cota parlamentar (CEAP) por estado, em reais.
 *
 * Ato da Mesa 43/2009, Anexo Único, com a redação do Ato 270/2023 (em vigor de 01/02/2023) e do
 * Ato 244, de 20/02/2026. Não inclui o adicional de líderes, vice-líderes e presidentes de comissão.
 * Fontes: https://www2.camara.leg.br/legin/int/atomes/2009/atodamesa-43-21-maio-2009-588364-normaatualizada-cd-mesa.html
 * e https://www.camara.leg.br/cota-parlamentar/ (lidas em 24/12/2026).
 */
import type { Intervalo } from './exercicio'

const TABELAS: { desde: string; valores: Record<string, number> }[] = [
  {
    desde: '2026-02-20',
    valores: {
      AC: 57359.87, AL: 53164.36, AM: 56151.46, AP: 55929.26, BA: 50965.29, CE: 54879.34, DF: 41612.55, ES: 49160.15, GO: 46979.73,
      MA: 54537.99, MG: 47645.91, MS: 52707.93, MT: 51439.83, PA: 54624.17, PB: 54402.48, PE: 53997.81, PI: 53195.84, PR: 50807.19,
      RJ: 47267.41, RN: 55198.09, RO: 56267.90, RR: 58474.70, RS: 53086.78, SC: 51951.42, SE: 52248.86, SP: 48727.46, TO: 51525.80,
    },
  },
  {
    desde: '2023-02-01',
    valores: {
      AC: 50426.26, AL: 46737.90, AM: 49363.92, AP: 49168.58, BA: 44804.65, CE: 48245.57, DF: 36582.46, ES: 43217.71, GO: 41300.86,
      MA: 47945.49, MG: 41886.51, MS: 46336.64, MT: 45221.83, PA: 48021.25, PB: 47826.36, PE: 47470.60, PI: 46765.57, PR: 44665.66,
      RJ: 41553.77, RN: 48525.79, RO: 49466.29, RR: 51406.33, RS: 46669.70, SC: 45671.58, SE: 45933.06, SP: 42837.33, TO: 45297.41,
    },
  },
]

/**
 * Último dia com limite conferido. O Ato da Mesa 281, de 14/12/2026, corrige os valores pelo IPCA a partir de
 * 01/02/2027 sem publicar a tabela por estado: quando ela sair, acrescentar em TABELAS e avançar esta data.
 */
export const LIMITE_CONFERIDO_ATE = '2027-01-31'

/** Prazo para apresentar o documento da despesa (Ato da Mesa 43/2009, art. 4º, § 12). */
export const PRAZO_DOCUMENTO_DIAS = 90

const ultimoDia = (ano: number, mes: number): string => new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10)

/** Limite do estado no dia. Fora do período das tabelas não há valor conferido: lança erro. */
export function limiteNoDia(uf: string, dia: string): number {
  const v = dia > LIMITE_CONFERIDO_ATE ? undefined : TABELAS.find((t) => dia >= t.desde)?.valores[uf]
  if (v === undefined) throw new Error(`cota: sem limite conferido para ${uf} em ${dia}`)
  return v
}

export interface MesDaCota { ano: number; mes: number }

/**
 * Meses da janela cujo prazo de 90 dias já venceu no dia da coleta: o gasto deles não muda mais por
 * documento atrasado. Mês sem limite conferido também não entra. Os meses mais recentes ficam de fora para todos, inclusive para quem entrega logo.
 */
export function mesesFechados(inicio: string, fim: string, hoje: string, conferidoAte = LIMITE_CONFERIDO_ATE): MesDaCota[] {
  const corte = new Date(Date.parse(`${hoje}T00:00:00Z`) - PRAZO_DOCUMENTO_DIAS * 86_400_000).toISOString().slice(0, 10)
  const saida: MesDaCota[] = []
  let ano = Number(inicio.slice(0, 4))
  let mes = Number(inicio.slice(5, 7))
  for (;;) {
    const f = ultimoDia(ano, mes)
    if (f > fim || f > corte || f > conferidoAte) return saida
    saida.push({ ano, mes })
    mes++
    if (mes > 12) {
      mes = 1
      ano++
    }
  }
}

/** Limite do mês, proporcional aos dias de exercício, contados o de assunção e o de afastamento (art. 11). */
export function limiteDoMes(uf: string, { ano, mes }: MesDaCota, exercicio: Intervalo[]): number {
  const primeiro = `${ano}-${String(mes).padStart(2, '0')}-01`
  const ultimo = ultimoDia(ano, mes)
  const diasNoMes = Number(ultimo.slice(8, 10))
  let soma = 0
  for (const i of exercicio) {
    const de = i.de > primeiro ? i.de : primeiro
    const ate = i.ate < ultimo ? i.ate : ultimo
    for (let d = Number(de.slice(8, 10)); de <= ate && d <= Number(ate.slice(8, 10)); d++) {
      soma += limiteNoDia(uf, `${primeiro.slice(0, 8)}${String(d).padStart(2, '0')}`) / diasNoMes
    }
  }
  return soma
}
