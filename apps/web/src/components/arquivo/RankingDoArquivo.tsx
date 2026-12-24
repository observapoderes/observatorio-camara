'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { getRanking } from '@/lib/api'
import { FILTROS_INICIAIS, lerEndereco, montarEndereco, type Filtros } from '@/lib/inicial'
import type { RespostaRanking } from '@/lib/types'
import Lista from '@/components/inicial/Lista'
import type { Carregamento } from '@/components/inicial/EstadoEscolhido'
import { Ressalva } from '@/components/Ressalva'

/** No arquivo todos aparecem de início: "em exercício" é a situação no último dia da legislatura. */
const PADRAO: Filtros = { ...FILTROS_INICIAIS, ver: 'todos' }

/** O ranking final de uma legislatura arquivada: a mesma lista da página inicial. */
export default function RankingDoArquivo({ numero }: { numero: number }) {
  const [filtros, setFiltros] = useState<Filtros>(PADRAO)
  const [situacao, setSituacao] = useState<Carregamento>('carregando')
  const [ranking, setRanking] = useState<RespostaRanking | null>(null)

  useEffect(() => setFiltros(lerEndereco(window.location.search, PADRAO)), [])

  const carregar = useCallback(() => {
    setSituacao('carregando')
    getRanking(numero)
      .then((r) => {
        if (!r.data?.length) throw new Error('ranking vazio')
        setRanking(r)
        setSituacao('ok')
      })
      .catch(() => setSituacao('falhou'))
  }, [numero])
  useEffect(carregar, [carregar])

  const mudar = useCallback((parcial: Partial<Filtros>) => {
    setFiltros((atual) => {
      const prox = { ...atual, ...parcial }
      window.history.replaceState(null, '', window.location.pathname + montarEndereco(prox, PADRAO))
      return prox
    })
  }, [])
  const todos = useMemo(() => ranking?.data ?? [], [ranking])

  return (
    <section className="secao" aria-labelledby="todos">
      <h2 id="todos" className="titulo-secao">Todos os deputados da legislatura</h2>
      <Ressalva dadosAte={ranking?.dadosAte} className="mt-3" />
      <Lista situacao={situacao} todos={todos} filtros={filtros} comPosicao={ranking?.comPosicao ?? 0} dadosAte={ranking?.dadosAte ?? null} aoMudar={mudar} aoTentar={carregar} />
    </section>
  )
}
