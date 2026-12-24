import type { Metadata } from 'next'
import { NOME } from '@/lib/config'
import { redes } from '@/lib/meta'
import Comparador from '@/components/comparar/Comparador'
import { legislaturaCorrenteDoBuild } from '@/lib/legislatura-build'
import { rotuloLegislatura } from '@/lib/legislatura'

export async function generateMetadata(): Promise<Metadata> {
  const leg = await legislaturaCorrenteDoBuild()
  const descricao = leg.publicaNota
    ? `Compare até três deputados da ${rotuloLegislatura(leg)}, lado a lado, na nota e nas cinco dimensões do índice.`
    : `A comparação entre deputados da ${rotuloLegislatura(leg)} volta quando a primeira nota for publicada.`
  return {
    title: `Comparar deputados | ${NOME}`,
    description: descricao,
    alternates: { canonical: '/comparar/' },
    ...redes(`Comparar deputados | ${NOME}`, descricao, '/comparar/'),
  }
}

export default function CompararPage() {
  return <Comparador />
}
