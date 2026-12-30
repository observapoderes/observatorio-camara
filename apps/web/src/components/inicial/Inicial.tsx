'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { getRanking } from '@/lib/api'
import { diasDesde, dataCurta } from '@/lib/formato'
import { temNota } from '@/lib/deputado'
import { FILTROS_INICIAIS, lerEndereco, montarEndereco, type Filtros } from '@/lib/inicial'
import { TOTAL_CADEIRAS } from '@/lib/plenario'
import type { RespostaRanking } from '@/lib/types'
import AoMudarEndereco from '@/components/AoMudarEndereco'
import { Aviso } from '@/components/ui'
import { useFaseMudou, useLegislatura, useLegislaturas } from '@/lib/legislatura-contexto'
import AvisoBuildAntigo from '@/components/AvisoBuildAntigo'
import { AvisoPreliminar, Ressalva } from '@/components/Ressalva'
import Abertura from './Abertura'
import Cadeiras from './Cadeiras'
import AvisoFase from './AvisoFase'
import NewsletterForm from '@/components/NewsletterForm'
import ComoLer from './ComoLer'
import EstadoEscolhido, { type Carregamento } from './EstadoEscolhido'
import Lista from './Lista'

/** Depois destes dias sem recálculo, a página avisa (a atualização é semanal). */
const DIAS_ATRASO = 8

/**
 * Página inicial. Uma chamada ao ranking (todos, filtro no navegador).
 * Estado e filtros vivem no endereço (`?uf=SP&ver=todos`); o voltar do navegador restaura o anterior.
 */
export default function Inicial() {
  const leg = useLegislatura()
  const legislaturas = useLegislaturas()
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_INICIAIS)
  const [situacao, setSituacao] = useState<Carregamento>('carregando')
  const [ranking, setRanking] = useState<RespostaRanking | null>(null)

  // Endereço -> estado, na entrada e no voltar/avançar do navegador.
  const lerFiltros = useCallback(() => setFiltros(lerEndereco(window.location.search)), [])
  useEffect(() => {
    lerFiltros()
    window.addEventListener('popstate', lerFiltros)
    return () => window.removeEventListener('popstate', lerFiltros)
  }, [lerFiltros])

  const carregar = useCallback(() => {
    setSituacao('carregando')
    getRanking()
      .then((r) => {
        // Ranking vazio é cálculo que falta. Exceção: começo de legislatura, quando a API diz isso (`fase: registros`).
        if (!r.data?.length && r.fase !== 'registros') throw new Error('ranking vazio')
        setRanking(r)
        setSituacao('ok')
      })
      .catch(() => setSituacao('falhou'))
  }, [])
  useEffect(carregar, [carregar])

  const mudar = useCallback((parcial: Partial<Filtros>) => {
    setFiltros((atual) => {
      const prox = { ...atual, ...parcial }
      const alvo = window.location.pathname + montarEndereco(prox)
      if (alvo !== window.location.pathname + window.location.search) {
        // Só a troca de estado entra no histórico; digitar e ordenar substituem.
        if ('uf' in parcial) window.history.pushState(null, '', alvo)
        else window.history.replaceState(null, '', alvo)
      }
      return prox
    })
  }, [])

  const escolherNoGrafico = (uf: string) => {
    mudar({ uf })
    // O bloco do estado nasce abaixo do gráfico; leva o foco até ele para não passar despercebido.
    requestAnimationFrame(() => {
      const alvo = document.getElementById('estado')
      alvo?.scrollIntoView({ block: 'start' })
      alvo?.focus({ preventScroll: true })
    })
  }

  const desatualizada = useFaseMudou()
  const todos = useMemo(() => ranking?.data ?? [], [ranking])
  // Quem decide "sem nota" é o dado recebido; antes da resposta, o build.
  const semNota = ranking ? !ranking.publicaNota || !todos.some(temNota) : !leg.publicaNota
  // Sem nota, não se ordena por nota: a lista abre por nome.
  const filtrosDaLista = useMemo<Filtros>(
    () => (semNota && !['nome', 'partido', 'uf'].includes(filtros.ordenar) ? { ...filtros, ordenar: 'nome', sentido: 'asc' } : filtros),
    [semNota, filtros],
  )
  const comPosicao = ranking?.comPosicao ?? 0
  const dadosAte = ranking?.dadosAte ?? null
  const dias = ranking?.calculadoEm ? diasDesde(ranking.calculadoEm) : 0

  return (
    <>
      <AoMudarEndereco aoMudar={lerFiltros} />
      <Abertura uf={filtros.uf} aoEscolher={(uf) => mudar({ uf })} dadosAte={dadosAte} />
      <AvisoPreliminar />
      {desatualizada && <AvisoBuildAntigo className="mt-6 max-w-texto" />}
      <AvisoFase legislaturas={legislaturas} />
      <Ressalva dadosAte={dadosAte} className="mt-4" />

      <section className="secao" aria-labelledby="cadeiras">
        <h2 id="cadeiras" className="titulo-secao">
          As {TOTAL_CADEIRAS} cadeiras, por estado
        </h2>
        <Cadeiras todos={situacao === 'ok' ? todos : null} uf={filtros.uf} aoEscolher={escolherNoGrafico} />
        {filtros.uf && (
          <EstadoEscolhido uf={filtros.uf} situacao={situacao} todos={todos} comPosicao={comPosicao} semNota={semNota} aoTentar={carregar} aoLimpar={() => mudar({ uf: '' })} />
        )}
      </section>

      <section className="secao" aria-labelledby="todos">
        <h2 id="todos" className="titulo-secao">
          Todos os deputados da legislatura
        </h2>
        {situacao === 'ok' && dias > DIAS_ATRASO && (
          <Aviso className="mt-3 max-w-texto" titulo="O ranking está atrasado">
            <p>
              O último cálculo tem {dias} dias{dadosAte ? ` e os dados vão até ${dataCurta(dadosAte)}` : ''}. A atualização é semanal, então as notas abaixo podem não incluir a semana mais recente.
            </p>
          </Aviso>
        )}
        <Lista situacao={situacao} todos={todos} filtros={filtrosDaLista} comPosicao={comPosicao} dadosAte={dadosAte} semNota={semNota} aoMudar={mudar} aoTentar={carregar} />
      </section>

      {!semNota && <ComoLer />}

      <section className="secao" aria-labelledby="receber">
        <h2 id="receber" className="titulo-secao">
          Receba o resumo do mês por e-mail
        </h2>
        <p className="corpo mt-3 max-w-texto">
          Uma edição por mês, com o que mudou no ranking e na atividade registrada na Câmara. Dá para cancelar em qualquer edição.
        </p>
        <NewsletterForm />
      </section>
    </>
  )
}
