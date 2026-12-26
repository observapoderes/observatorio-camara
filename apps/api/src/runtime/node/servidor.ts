/** Servidor da API: só escuta no endereço local; quem publica é o túnel. */
import { existsSync } from 'node:fs'
import { serve } from '@hono/node-server'
import { criarApp } from '../../api/app'
import { abrirFontes, caminhoFontes, type BancoFontes } from '../../fontes/banco'
import { lerSegredoDoSelo } from '../../premio/selo'
import { abrirRankings } from '../../rankings/banco'
import { ambiente, caminhoRankings, executar } from './ambiente'
import { newsletterDoAmbiente, painelDoAmbiente } from './newsletter'

executar('api', () => {
  const { raiz, relogio } = ambiente()
  const arquivo = caminhoRankings(raiz)
  // Versão nova pode trazer tabela nova, e a conexão de leitura não a cria: completa o esquema antes.
  if (existsSync(arquivo)) abrirRankings(arquivo).close()
  const rankings = abrirRankings(arquivo, { somenteLeitura: true })
  const abertos = new Map<number, BancoFontes>()
  const fontes = (n: number): BancoFontes | null => {
    const aberto = abertos.get(n)
    if (aberto) return aberto
    const caminho = caminhoFontes(raiz, n)
    if (!existsSync(caminho)) return null
    const db = abrirFontes(caminho, { somenteLeitura: true })
    abertos.set(n, db)
    return db
  }
  const selo = lerSegredoDoSelo()
  console.log(`[api] selo de integridade dos certificados: ${selo.segredo ? 'ligado' : `desligado (${selo.aviso})`}`)
  const newsletter = newsletterDoAmbiente(raiz)
  console.log(`[newsletter] ${newsletter.situacao}`)
  const painel = painelDoAmbiente(newsletter.contexto)
  console.log(`[admin] ${painel.situacao}`)
  const app = criarApp({ rankings, fontes, relogio, segredoDoSelo: selo.segredo, newsletter: newsletter.contexto, admin: painel.contexto })
  const port = Number(process.env.PORT ?? 3022)
  const hostname = process.env.HOST ?? '127.0.0.1'
  const servidor = serve({ fetch: app.fetch, port, hostname }, () => console.log(`[api] http://${hostname}:${port}`))
  for (const sinal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(sinal, () => {
      servidor.close(() => {
        for (const db of [rankings, ...abertos.values()]) db.close()
        newsletter.contexto.db?.close()
        process.exit(0)
      })
      setTimeout(() => process.exit(0), 5000).unref()
    })
  }
})
