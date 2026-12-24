import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import PerfilDeputado from '@/components/perfil/PerfilDeputado'
import DeputadoSoNoArquivo from '@/components/perfil/DeputadoSoNoArquivo'
import { deputadosDoArquivo } from '@/lib/arquivo-build'
import { caminhoArquivoDeputado, rotuloLegislatura } from '@/lib/legislatura'
import { NOME } from '@/lib/config'
import { IMAGEM_PADRAO } from '@/lib/meta'
import { descricaoDaPagina, caminhoDeputado, tituloDaPagina, urlArquivoDeputado, urlDeputado } from '@/lib/deputado'
import { legislaturaCorrenteDoBuild, legislaturaDoBuild } from '@/lib/legislatura-build'
import { dadosDoDeputado, rankingDoBuild } from '@/lib/deputado-build'

// Só existem as páginas listadas no build. Um suplente empossado depois dele cai no 404, que leva à página dinâmica.
export const dynamicParams = false

/** A coorte corrente e, depois dela, quem só consta de uma legislatura arquivada: nenhum endereço de deputado vira 404 na virada. */
export async function generateStaticParams() {
  const r = await rankingDoBuild()
  const codigos = new Set(r.data.map((s) => String(s.deputadoId)))
  for (const codigo of (await deputadosDoArquivo()).keys()) codigos.add(codigo)
  return [...codigos].map((codigo) => ({ codigo }))
}

export async function generateMetadata({ params }: { params: Promise<{ codigo: string }> }): Promise<Metadata> {
  const { codigo } = await params
  const { deputado: s, comPosicao, dadosAte } = await dadosDoDeputado(codigo)
  if (!s) {
    // Só no arquivo: página curta, com o endereço canônico no perfil arquivado.
    const antigo = (await deputadosDoArquivo()).get(codigo)
    if (!antigo) return {}
    const a = antigo.score
    const titulo = `${a.nome} (${a.partido}-${a.uf}) | ${NOME}`
    const descricao = `${a.nome} (${a.partido}, ${a.uf}) consta do arquivo da ${rotuloLegislatura({ numero: antigo.numero })}. Os números ficam na página do arquivo.`
    return {
      title: titulo,
      description: descricao,
      alternates: { canonical: caminhoArquivoDeputado(antigo.numero, codigo) },
      // O objeto da página substitui o do layout: repete a imagem padrão.
      openGraph: { title: titulo, description: descricao, type: 'profile', url: urlArquivoDeputado(antigo.numero, codigo), siteName: NOME, locale: 'pt_BR', images: [IMAGEM_PADRAO] },
      twitter: { card: 'summary_large_image', title: titulo, description: descricao, images: [IMAGEM_PADRAO.url] },
    }
  }
  const { mesesMinPosicao } = await legislaturaCorrenteDoBuild()
  const titulo = `${tituloDaPagina(s)} | ${NOME}`
  const descricao = descricaoDaPagina(s, comPosicao, dadosAte, mesesMinPosicao)
  const imagem = IMAGEM_PADRAO
  return {
    title: titulo,
    description: descricao,
    alternates: { canonical: caminhoDeputado(codigo) },
    openGraph: { title: titulo, description: descricao, type: 'profile', url: urlDeputado(codigo), siteName: NOME, locale: 'pt_BR', images: [imagem] },
    twitter: { card: 'summary_large_image', title: titulo, description: descricao, images: [imagem.url] },
  }
}

export default async function PaginaDeputado({ params }: { params: Promise<{ codigo: string }> }) {
  const { codigo } = await params
  const { deputado, comPosicao, dadosAte, calculadoEm } = await dadosDoDeputado(codigo)
  if (!deputado) {
    const antigo = (await deputadosDoArquivo()).get(codigo)
    const todas = await legislaturaDoBuild()
    const arquivo = antigo ? todas.arquivadas.find((a) => a.numero === antigo.numero) : undefined
    if (!antigo || !arquivo) notFound()
    return <DeputadoSoNoArquivo s={antigo.score} arquivo={arquivo} corrente={todas.corrente} />
  }

  // Só dado público e oficial: nome, cargo e a foto oficial da Câmara. Nada de nota ou posição aqui.
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Person',
    name: deputado.nome,
    url: urlDeputado(codigo),
    ...(deputado.fotoUrl ? { image: deputado.fotoUrl.replace(/^http:\/\//i, 'https://') } : {}),
    ...(deputado.emExercicio ? { jobTitle: 'Deputado Federal' } : {}),
  }

  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />
      <PerfilDeputado id={deputado.deputadoId} inicial={deputado} comPosicao={comPosicao} dadosAte={dadosAte} calculadoEm={calculadoEm} />
    </>
  )
}
