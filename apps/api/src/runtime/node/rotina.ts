/**
 * Rotina agendada: coleta, cálculo e fechamento. O agendador chama todo dia; ela decide se é dia de trabalhar.
 *
 *   DADOS_DIR=<pasta> tsx src/runtime/node/rotina.ts [--agora] [--sem-coleta]
 */
import { existsSync } from 'node:fs'
import { caminhoFontes } from '../../fontes/banco'
import { abrirRankings, rankingVigente, type BancoRankings } from '../../rankings/banco'
import { agora, DIAS_COLETA_DIARIA_ABERTURA, hojeBrasilia, legislatura, legislaturaCorrente, reguaVigente, type Legislatura, type Relogio } from '../../services/legislatura'
import { ambiente, caminhoRankings, chamadoDireto, executar, tem } from './ambiente'
import { calcular } from './calcular'
import { coletar } from './coletar'

const DIA_MS = 86_400_000
/** Uma vez por semana, com folga para o agendador não pular por minutos. */
const INTERVALO_DIAS = 6.5

/** Legislaturas a processar hoje: a corrente toda semana (todo dia na abertura) e a anterior todo dia até fechar. */
export function pendentes(rankings: BancoRankings, relogio: Relogio, o: { agora?: boolean; temFontes: (n: number) => boolean }): Legislatura[] {
  const corrente = legislaturaCorrente(relogio)
  const saida: Legislatura[] = []
  const anterior = legislatura(corrente.numero - 1)
  const encerrada = rankings.prepare(`SELECT 1 FROM legislaturas WHERE numero = ? AND status = 'encerrada'`).get(anterior.numero)
  if (o.temFontes(anterior.numero) && !encerrada) saida.push(anterior)

  const ultimo = rankingVigente(rankings, corrente.numero)
  const abertura = (Date.parse(`${hojeBrasilia(relogio)}T12:00:00Z`) - Date.parse(`${corrente.inicio}T12:00:00Z`)) / DIA_MS < DIAS_COLETA_DIARIA_ABERTURA
  const idade = ultimo ? (agora(relogio).getTime() - Date.parse(ultimo.calculadoEm)) / DIA_MS : Infinity
  // Mudou a régua (começa a haver nota, muda a exigência de meses): não espera a semana.
  const mudou = ultimo && JSON.stringify(reguaVigente(corrente, ultimo.dadosAte)) !== JSON.stringify(reguaVigente(corrente, hojeBrasilia(relogio)))
  if (o.agora || abertura || mudou || idade >= INTERVALO_DIAS) saida.push(corrente)
  return saida
}

if (chamadoDireto(import.meta.url)) {
  executar('rotina', async () => {
    const { raiz, relogio } = ambiente()
    const rankings = abrirRankings(caminhoRankings(raiz))
    const alvos = pendentes(rankings, relogio, { agora: tem('agora'), temFontes: (n) => existsSync(caminhoFontes(raiz, n)) })
    rankings.close()
    if (alvos.length === 0) console.log('[rotina] nada para hoje: o último ranking tem menos de uma semana')
    // Uma legislatura com defeito não impede a outra; a falha aparece no código de saída.
    const falhas: string[] = []
    for (const leg of alvos) {
      try {
        if (!tem('sem-coleta')) await coletar(raiz, leg, relogio)
        calcular(raiz, leg, relogio)
      } catch (err) {
        falhas.push(`${leg.rotulo}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    if (falhas.length > 0) throw new Error(falhas.join(' | '))
  })
}
