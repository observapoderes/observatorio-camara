'use client'

import Link from 'next/link'
import { useState } from 'react'
import { BarraNota, Campo, CopiarLink, Estado, FotoDeputado } from '@/components/ui'
import { posicaoCurta } from '@/lib/deputado'
import { ordenar, porPartido } from '@/lib/inicial'
import { CADEIRAS_POR_UF } from '@/lib/plenario'
import { NOME_UF, deUf } from '@/lib/ufs'
import type { Avaliacao } from '@/lib/types'

export type Carregamento = 'carregando' | 'falhou' | 'ok'
type Modo = 'nota' | 'nome' | 'partido'

/** A bancada em exercício no estado escolhido, inteira (até 70 nomes), por nota, por nome ou agrupada por partido. */
export default function EstadoEscolhido({
  uf,
  situacao,
  todos,
  comPosicao,
  semNota = false,
  aoTentar,
  aoLimpar,
}: {
  uf: string
  situacao: Carregamento
  todos: Avaliacao[]
  comPosicao: number
  /** Começo de legislatura: sem nota nem posição; a ordem é por nome. */
  semNota?: boolean
  aoTentar: () => void
  aoLimpar: () => void
}) {
  const [escolha, setModo] = useState<Modo>('nota')
  const modo = semNota && escolha === 'nota' ? 'nome' : escolha
  const nome = NOME_UF[uf] ?? uf
  const bancada = todos.filter((s) => s.uf === uf && s.emExercicio)
  const fora = todos.filter((s) => s.uf === uf && !s.emExercicio).length
  const ordenada = ordenar(bancada, modo === 'nota' ? 'nota' : 'nome', modo === 'nota' ? 'desc' : 'asc')
  const grupos = modo === 'partido' ? porPartido(ordenada) : [{ partido: '', deputados: ordenada }]

  const cartao = (s: Avaliacao) => (
    <li key={s.deputadoId} className="flex min-w-0 items-center gap-3 border-b border-linha py-2">
      <FotoDeputado src={s.fotoUrl} nome={s.nome} tamanho={40} />
      <div className="min-w-0 flex-1">
        <Link href={`/deputado/${s.deputadoId}/`} prefetch={false} className="ligacao-sutil block truncate font-semibold">
          {s.nome}
        </Link>
        <p className="apoio text-tinta-2">
          {modo !== 'partido' && `${s.partido}. `}
          {!semNota && posicaoCurta(s, comPosicao)}
        </p>
      </div>
      {!semNota && <BarraNota nota={s.nota} rotulo={`Nota de ${s.nome}`} className="w-[124px] shrink-0" />}
    </li>
  )

  return (
    <div className="mt-12">
      <h3 id="estado" tabIndex={-1} className="titulo-secao scroll-mt-4 outline-offset-4">
        {nome}: a bancada em exercício
      </h3>

      {situacao === 'carregando' && <Estado tipo="carregando" texto={`Buscando os deputados de ${nome}`} altura={240} />}
      {situacao === 'falhou' && <Estado tipo="falhou" texto={`Não foi possível carregar os deputados de ${nome}.`} aoTentar={aoTentar} altura={240} />}
      {situacao === 'ok' && (
        <>
          <p className="corpo mt-2 text-tinta-2">
            {bancada.length} de {CADEIRAS_POR_UF[uf]} cadeiras com deputado em exercício.
            {fora > 0 && ` Quem exerceu o mandato e saiu (${fora}) aparece na lista de todos, em "Fora de exercício".`}
          </p>
          {bancada.length === 0 ? (
            <Estado tipo="vazio" motivo={`Nenhum deputado de ${nome} aparece em exercício nos dados de hoje.`} altura={96} />
          ) : (
            <>
              <Campo controle="select" rotulo="Organizar a bancada" className="mt-4 max-w-[320px]" value={modo} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setModo(e.target.value as Modo)}>
                {!semNota && <option value="nota">Pela nota</option>}
                <option value="nome">Pelo nome</option>
                <option value="partido">Agrupada por partido</option>
              </Campo>
              {grupos.map((g) => (
                <div key={g.partido || 'todos'} className="mt-4">
                  {g.partido && (
                    <h4 className="titulo-bloco">
                      {g.partido} ({g.deputados.length})
                    </h4>
                  )}
                  <ul className="grid gap-x-8 border-t border-tinta md:grid-cols-2">{g.deputados.map(cartao)}</ul>
                </div>
              ))}
            </>
          )}
          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
            <CopiarLink titulo={`Deputados ${deUf(uf)}`} />
            <button type="button" className="ligacao min-h-11 px-1" onClick={aoLimpar}>
              Tirar a escolha do estado
            </button>
          </div>
        </>
      )}
    </div>
  )
}
