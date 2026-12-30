import type { MetadataRoute } from 'next'
import { arquivadasDoBuild, rankingArquivadoDoBuild } from '@/lib/arquivo-build'
import { CAMINHO_LEGISLATURAS, caminhoArquivo, caminhoArquivoDados, caminhoArquivoDeputado } from '@/lib/legislatura'
import { rankingDoBuild } from '@/lib/deputado-build'

// Exportação estática: o sitemap é gerado uma vez, no build.
export const dynamic = 'force-static'

import { SITE as BASE } from '@/lib/config'

/** Rotas públicas fixas. */
const ROTAS = [
  '/',
  '/comparar/',
  '/metodologia/',
  '/metodologia/historico/',
  '/dados/',
  '/codigo/',
  '/premiacao/',
  '/premiacao/verificar/',
  '/contato/',
  '/newsletter/',
  '/sobre/',
  '/apoie/',
  '/transparencia/',
  '/marca/',
  '/termos/',
  '/privacidade/',
  '/creditos/',
]

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const ranking = await rankingDoBuild()
  const lastModified = ranking.calculadoEm ? new Date(ranking.calculadoEm) : undefined
  // Arquivo: as páginas novas só entram quando há legislatura arquivada (sem nenhuma, a lista fica de fora).
  const arquivadas = await arquivadasDoBuild()
  const rankingsArquivados = await Promise.all(arquivadas.map(async (a) => ({ a, r: await rankingArquivadoDoBuild(a.numero) })))
  const arquivo = rankingsArquivados.flatMap(({ a, r }) => [
    { url: `${BASE}${caminhoArquivo(a.numero)}` },
    { url: `${BASE}${caminhoArquivoDados(a.numero)}` },
    ...r.data.map((s) => ({ url: `${BASE}${caminhoArquivoDeputado(a.numero, s.deputadoId)}` })),
  ])
  return [
    ...ROTAS.map((r) => ({ url: `${BASE}${r}`, lastModified: r === '/' ? lastModified : undefined })),
    ...(arquivadas.length ? [{ url: `${BASE}${CAMINHO_LEGISLATURAS}` }] : []),
    ...ranking.data.map((s) => ({ url: `${BASE}/deputado/${s.deputadoId}/`, lastModified })),
    // Quem só está no arquivo tem página curta em /deputado/<código>/, mas o canonical dela aponta para o perfil arquivado: só este entra.
    ...arquivo,
  ]
}
