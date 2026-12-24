// Dados do ranking lidos no build (servidor), para gerar uma página por deputado.
// Sem a API, o build falha de propósito: publicar o site sem as páginas dos deputados seria pior.
import { legislaturaCorrenteDoBuild } from './legislatura-build'
import type { LegislaturaCorrente } from './legislatura'
import type { Avaliacao, RespostaRanking } from './types'
import { API_URL } from './config'


let memo: Promise<RespostaRanking> | null = null

/** Uma leitura do ranking por processo de build, repetida por todas as páginas. O parâmetro evita ranking guardado de um build antigo. */
export function rankingDoBuild(): Promise<RespostaRanking> {
  memo ??= (async () => {
    let res: Response
    try {
      res = await fetch(`${API_URL}/api/ranking?build=${Date.now()}`, { cache: 'force-cache', signal: AbortSignal.timeout(60_000) })
    } catch (e) {
      throw new Error(`Build interrompido: a API do ranking (${API_URL}/api/ranking) não respondeu (${(e as Error).message}). As páginas dos deputados precisam dela. Suba a API ou defina NEXT_PUBLIC_API_URL.`)
    }
    if (!res.ok) throw new Error(`Build interrompido: ${API_URL}/api/ranking respondeu ${res.status}. As páginas dos deputados precisam do ranking.`)
    const r = (await res.json()) as RespostaRanking
    const leg = await legislaturaCorrenteDoBuild()
    conferirRanking(r, leg)
    return r
  })()
  return memo
}

/** Menos linhas que isto, com nota, é cálculo incompleto; na fase de registros basta uma (a coorte começa pequena). */
export const PISO_COM_NOTA = 400
export const PISO_SEM_NOTA = 1

/**
 * Guarda do build: publicar páginas de deputado com ranking incompleto seria pior que não publicar.
 * Em fase com nota, vale a guarda de piso de linhas, posições e nota. Na fase de registros não há
 * nota nem posição: exige só a coorte (ao menos uma linha) e que a resposta seja da legislatura do build.
 * A posição só é exigida quando a régua de posição já existe (`mesesMinPosicao`) e ao menos um deputado a cumpre.
 */
export function conferirRanking(r: RespostaRanking, leg: Pick<LegislaturaCorrente, 'numero' | 'publicaNota' | 'mesesMinPosicao'>): void {
  if (typeof r.legislatura === 'number' && r.legislatura !== leg.numero) {
    throw new Error(`Build interrompido: o ranking é da ${r.legislatura}ª Legislatura e o site foi montado para a ${leg.numero}ª. Repita o build.`)
  }
  const piso = leg.publicaNota ? PISO_COM_NOTA : PISO_SEM_NOTA
  if (!Array.isArray(r.data) || r.data.length < piso) {
    throw new Error(`Build interrompido: o ranking veio com ${r.data?.length ?? 0} deputados; o esperado é a coorte da legislatura inteira${leg.publicaNota ? ' (ao menos 513)' : ''}.`)
  }
  if (!leg.publicaNota) return
  // API de versão anterior à do site não manda a posição: as páginas sairiam sem posição.
  const haRegua = leg.mesesMinPosicao !== null
  if (haRegua && (!(r.comPosicao > 0) || !r.data.some((s) => typeof s.posicao === 'number'))) {
    throw new Error('Build interrompido: o ranking veio sem as posições. Publique a API antes do site.')
  }
  if (!r.data.some((s) => typeof s.nota === 'number')) throw new Error('Build interrompido: o ranking veio sem nota para ninguém, embora a fase publique nota.')
}

export interface DadosDoBuild {
  deputado: Avaliacao | null
  comPosicao: number
  dadosAte: string | null
  calculadoEm: string | null
}

export async function dadosDoDeputado(codigo: string): Promise<DadosDoBuild> {
  const r = await rankingDoBuild()
  return { deputado: r.data.find((s) => String(s.deputadoId) === codigo) ?? null, comPosicao: r.comPosicao, dadosAte: r.dadosAte, calculadoEm: r.calculadoEm }
}
