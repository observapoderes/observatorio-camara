/**
 * Calcula e grava o ranking com o que já está no banco das fontes, sem rede.
 *
 *   DADOS_DIR=<pasta> tsx src/runtime/node/calcular.ts [--legislatura=57]
 */
import { existsSync } from 'node:fs'
import { abrirFontes, caminhoFontes } from '../../fontes/banco'
import { abrirRankings, type CabecalhoRanking } from '../../rankings/banco'
import { calcularEGravar } from '../../rankings/calcular'
import { registrarFechamento } from '../../rankings/fechamento'
import { hojeBrasilia, legislatura, legislaturaCorrente, type Legislatura, type Relogio } from '../../services/legislatura'
import { ambiente, argumento, caminhoRankings, chamadoDireto, executar } from './ambiente'

/** Calcula, grava e, se a legislatura já terminou, dá um passo no fechamento dela. */
export function calcular(raiz: string, leg: Legislatura, relogio: Relogio): CabecalhoRanking {
  const caminho = caminhoFontes(raiz, leg.numero)
  if (!existsSync(caminho)) throw new Error(`sem banco de fontes da ${leg.rotulo}: rode a coleta antes`)
  const fontes = abrirFontes(caminho)
  const rankings = abrirRankings(caminhoRankings(raiz))
  try {
    const encerrada = rankings.prepare(`SELECT 1 FROM legislaturas WHERE numero = ? AND status = 'encerrada'`).get(leg.numero)
    if (encerrada) throw new Error(`a ${leg.rotulo} está encerrada: o ranking final não é recalculado`)
    const t = Date.now()
    const r = calcularEGravar(fontes, rankings, leg, relogio)
    console.log(`[cálculo] ${leg.rotulo}: ${r.total} deputados, ${r.comPosicao} com posição, fase ${r.fase}, dados até ${r.dadosAte}, ${r.metodologia}, sha256 ${r.sha256.slice(0, 12)}, ${Date.now() - t} ms`)
    const hoje = hojeBrasilia(relogio)
    if (hoje > leg.fim) console.log(`[cálculo] fechamento da ${leg.rotulo}: ${JSON.stringify(registrarFechamento(rankings, leg, r, hoje))}`)
    return r
  } finally {
    fontes.close()
    rankings.close()
  }
}

if (chamadoDireto(import.meta.url)) {
  executar('cálculo', () => {
    const { raiz, relogio } = ambiente()
    calcular(raiz, argumento('legislatura') ? legislatura(Number(argumento('legislatura'))) : legislaturaCorrente(relogio), relogio)
  })
}
