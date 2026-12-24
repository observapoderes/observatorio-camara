'use client'

import { useMemo, useRef } from 'react'
import Plenario, { SeletorUf, type UfPlenario } from '@/components/Plenario'
import { porUf } from '@/lib/inicial'
import { CADEIRAS_POR_UF, ORDEM_UFS, TOTAL_CADEIRAS } from '@/lib/plenario'
import { useEntrouNaTela } from '@/lib/use-entrou-na-tela'
import type { Avaliacao } from '@/lib/types'

/** As cadeiras de quem está em exercício hoje, um raio por estado, com o seletor de estado ao lado. */
export default function Cadeiras({ todos, uf, aoEscolher }: { todos: Avaliacao[] | null; uf: string; aoEscolher: (uf: string) => void }) {
  // As cadeiras se preenchem uma vez, quando 40% do gráfico entra na tela.
  const grafico = useRef<HTMLDivElement>(null)
  const entrou = useEntrouNaTela(grafico, 0.4)
  const grupos = useMemo(() => porUf(todos ?? []), [todos])
  const ufs: UfPlenario[] = useMemo(
    () =>
      ORDEM_UFS.map((u) => {
        const lista = grupos.get(u) ?? []
        return {
          uf: u,
          cadeiras: lista.map((s) => ({ nome: s.nome, cor: 'var(--marca)' })),
          resumo: todos ? `${lista.length} de ${CADEIRAS_POR_UF[u]} cadeiras em exercício` : `${CADEIRAS_POR_UF[u]} cadeiras`,
        }
      }),
    [grupos, todos],
  )
  const ocupadas = ufs.reduce((t, u) => t + u.cadeiras.length, 0)
  const rotulo = `As ${TOTAL_CADEIRAS} cadeiras da Câmara, um raio por estado${todos ? `: ${ocupadas} com deputado em exercício` : ''}. Escolha um estado.`

  return (
    <div className="mt-6 grid gap-x-6 gap-y-8 lg:grid-cols-12">
      <div className="lg:col-span-7" ref={grafico}>
        <Plenario ufs={ufs} ufEscolhida={uf || null} aoEscolher={aoEscolher} destaque="brasil" rotulo={rotulo} entrada={entrou ? 'anima' : 'espera'} />
        <p className="legenda mt-2 max-w-[560px]">
          Cada raio é um estado, e o comprimento é o número de cadeiras. Cadeira vazia: sem deputado em exercício.
        </p>
      </div>
      <div className="lg:col-span-5">
        <p className="corpo max-w-texto">Escolha um estado no gráfico ou na lista abaixo para ver a bancada. Para achar um nome, use a busca da lista de todos.</p>
        <SeletorUf id="uf-cadeiras" valor={uf} aoMudar={aoEscolher} rotulo="Estado" vazio="Escolha um estado" className="mt-4 max-w-[320px]" />
      </div>
    </div>
  )
}
