import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import PerfilDeputado from '@/components/perfil/PerfilDeputado'
import { arquivadasDoBuild, dadosDoDeputadoArquivado, rankingArquivadoDoBuild, arquivoDoBuild , ouReserva } from '@/lib/arquivo-build'
import { MESES_POSICAO_PLENA, caminhoArquivoDeputado, rotuloComAnos, rotuloLegislatura } from '@/lib/legislatura'
import { NOME } from '@/lib/config'
import { IMAGEM_PADRAO } from '@/lib/meta'
import { descricaoDaPagina, urlArquivoDeputado } from '@/lib/deputado'

// Só existem as páginas listadas no build: um deputado por legislatura arquivada.
export const dynamicParams = false

export async function generateStaticParams() {
  const arquivadas = await arquivadasDoBuild()
  const lotes = await Promise.all(
    arquivadas.map(async (a) => (await rankingArquivadoDoBuild(a.numero)).data.map((s) => ({ numero: String(a.numero), codigo: String(s.deputadoId) }))),
  )
  return ouReserva(lotes.flat(), { numero: '0', codigo: '0' })
}

async function carregar(numero: string, codigo: string) {
  const arquivo = await arquivoDoBuild(numero)
  if (!arquivo) return null
  return { arquivo, ...(await dadosDoDeputadoArquivado(arquivo.numero, codigo)) }
}

export async function generateMetadata({ params }: { params: Promise<{ numero: string; codigo: string }> }): Promise<Metadata> {
  const { numero, codigo } = await params
  const d = await carregar(numero, codigo)
  if (!d?.deputado) return {}
  const s = d.deputado
  const titulo = `${s.nome} (${s.partido}-${s.uf}) na ${rotuloLegislatura(d.arquivo)}: nota final | ${NOME}`
  const descricao = `${rotuloComAnos(d.arquivo)}. ${descricaoDaPagina(s, d.comPosicao, d.dadosAte, MESES_POSICAO_PLENA)}`
  const caminho = caminhoArquivoDeputado(d.arquivo.numero, codigo)
  const imagem = IMAGEM_PADRAO
  return {
    title: titulo,
    description: descricao,
    alternates: { canonical: caminho },
    openGraph: { title: titulo, description: descricao, type: 'profile', url: urlArquivoDeputado(d.arquivo.numero, codigo), siteName: NOME, locale: 'pt_BR', images: [imagem] },
    twitter: { card: 'summary_large_image', title: titulo, description: descricao, images: [imagem.url] },
  }
}

export default async function PaginaDeputadoArquivado({ params }: { params: Promise<{ numero: string; codigo: string }> }) {
  const { numero, codigo } = await params
  const d = await carregar(numero, codigo)
  if (!d?.deputado) notFound()
  return <PerfilDeputado id={d.deputado.deputadoId} inicial={d.deputado} comPosicao={d.comPosicao} dadosAte={d.dadosAte} calculadoEm={d.calculadoEm} />
}
