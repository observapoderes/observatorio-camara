/** O que servidor e rotinas leem do ambiente e da linha de comando. */
import 'dotenv/config'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { validarRelogio, type Relogio } from '../../services/legislatura'

export function ambiente(): { raiz: string; relogio: Relogio } {
  const raiz = process.env.DADOS_DIR
  if (!raiz) throw new Error('DADOS_DIR não definida (pasta do banco e do cache)')
  const relogio = { ENVIRONMENT: process.env.ENVIRONMENT ?? 'production', RELOGIO_SIMULADO: process.env.RELOGIO_SIMULADO }
  validarRelogio(relogio)
  return { raiz, relogio }
}

export const caminhoRankings = (raiz: string): string => join(raiz, 'dados', 'rankings.db')

export const argumento = (nome: string): string | undefined => process.argv.find((a) => a.startsWith(`--${nome}=`))?.slice(nome.length + 3)
export const tem = (nome: string): boolean => process.argv.includes(`--${nome}`)

export const chamadoDireto = (url: string): boolean => url === pathToFileURL(process.argv[1] ?? '').href

/** Roda e sai com 1 se falhar, com a mensagem no log e sem despejar objeto. */
export function executar(rotulo: string, f: () => Promise<void> | void): void {
  Promise.resolve().then(f).catch((err) => {
    console.error(`[${rotulo}] ERRO:`, err instanceof Error ? err.message : err)
    process.exit(1)
  })
}
