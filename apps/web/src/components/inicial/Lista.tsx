'use client'

import Link from 'next/link'
import { useEffect, useState } from 'react'
import { BarraNota, Campo, Estado, Etiqueta, Tabela } from '@/components/ui'
import { nota } from '@/lib/formato'
import { inteiro, dataCurta } from '@/lib/formato'
import { DIMENSOES } from '@/lib/dimensoes'
import { ORDENS, POR_VEZ, SITUACOES, listar, type ChaveOrdem, type Filtros, type Sentido } from '@/lib/inicial'
import { posicaoCurta } from '@/lib/deputado'
import { NOME_UF } from '@/lib/ufs'
import { useCaminhoDoDeputado, useLegislatura } from '@/lib/legislatura-contexto'
import { ROTULO_NOTA_PARCIAL } from '@/lib/legislatura'
import type { Avaliacao } from '@/lib/types'
import type { Carregamento } from './EstadoEscolhido'

const UFS = Object.keys(NOME_UF).sort()

/** Lista de todos os deputados: busca, filtros, ordem e "mostrar mais". Tabela no computador, lista no celular. */
export default function Lista({
  situacao,
  todos,
  filtros,
  comPosicao,
  dadosAte,
  semNota = false,
  aoMudar,
  aoTentar,
}: {
  situacao: Carregamento
  todos: Avaliacao[]
  filtros: Filtros
  comPosicao: number
  dadosAte: string | null
  /** Começo de legislatura: sem coluna de nota nem de posição. */
  semNota?: boolean
  aoMudar: (parcial: Partial<Filtros>) => void
  aoTentar: () => void
}) {
  const leg = useLegislatura()
  const caminho = useCaminhoDoDeputado()
  const [limite, setLimite] = useState(POR_VEZ)
  const chave = `${filtros.uf}|${filtros.ver}|${filtros.partido}|${filtros.q}|${filtros.ordenar}|${filtros.sentido}`
  useEffect(() => setLimite(POR_VEZ), [chave])

  const partidos = Array.from(new Set(todos.map((s) => s.partido))).sort((a, b) => a.localeCompare(b, 'pt-BR'))
  const linhas = listar(todos, filtros)
  const visiveis = linhas.slice(0, limite)
  const ordens = semNota ? ORDENS.filter((o) => ['nome', 'partido', 'uf'].includes(o.valor.split(':')[0])) : ORDENS
  const ordemAtual = `${filtros.ordenar}:${filtros.sentido}`
  const nomeDaOrdem = ORDENS.find((o) => o.valor === ordemAtual)?.rotulo ?? `${DIMENSOES.find((d) => d.chave === filtros.ordenar)?.nome ?? filtros.ordenar}, ordem ${filtros.sentido === 'asc' ? 'crescente' : 'decrescente'}`
  const select = (e: React.ChangeEvent<HTMLSelectElement>) => e.target.value

  const marcas = (s: Avaliacao) => !s.emExercicio && <Etiqueta>Fora de exercício</Etiqueta>

  // Função e não componente: o botão não pode ser recriado a cada ordenação, senão perde o foco do teclado.
  const cab = (chaveOrdem: ChaveOrdem, rotulo: string, padrao: Sentido = 'desc', num = false) => (
    <th key={chaveOrdem} scope="col" aria-sort={filtros.ordenar === chaveOrdem ? (filtros.sentido === 'asc' ? 'ascending' : 'descending') : undefined} className={num ? 'num' : undefined} style={{ padding: 0 }}>
      <button
        type="button"
        onClick={() => aoMudar(filtros.ordenar === chaveOrdem ? { sentido: filtros.sentido === 'asc' ? 'desc' : 'asc' } : { ordenar: chaveOrdem, sentido: padrao })}
        className={`inline-flex min-h-11 w-full items-center gap-1 px-2 font-semibold hover:text-marca ${num ? 'justify-end' : ''}`}
        style={{ font: 'inherit', fontWeight: 600 }}
      >
        {rotulo}
        {filtros.ordenar === chaveOrdem && <span aria-hidden="true">{filtros.sentido === 'asc' ? '↑' : '↓'}</span>}
      </button>
    </th>
  )

  return (
    <div className="mt-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        <Campo rotulo="Nome" type="search" autoComplete="off" value={filtros.q} onChange={(e: React.ChangeEvent<HTMLInputElement>) => aoMudar({ q: e.target.value })} ajuda="Não precisa de acento." />
        <Campo controle="select" rotulo="Estado" value={filtros.uf} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => aoMudar({ uf: select(e) })}>
          <option value="">Todos os estados</option>
          {UFS.map((u) => (
            <option key={u} value={u}>
              {u}
            </option>
          ))}
        </Campo>
        <Campo controle="select" rotulo="Partido" value={filtros.partido} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => aoMudar({ partido: select(e) })}>
          <option value="">Todos os partidos</option>
          {partidos.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </Campo>
        <Campo controle="select" rotulo="Situação" value={filtros.ver} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => aoMudar({ ver: select(e) as Filtros['ver'] })}>
          {SITUACOES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.rotulo}
            </option>
          ))}
        </Campo>
        <Campo
          controle="select"
          rotulo="Ordenar por"
          value={ordemAtual}
          onChange={(e: React.ChangeEvent<HTMLSelectElement>) => {
            const [ordenar, sentido] = e.target.value.split(':')
            aoMudar({ ordenar: ordenar as ChaveOrdem, sentido: sentido as Sentido })
          }}
        >
          {!ordens.some((o) => o.valor === ordemAtual) && <option value={ordemAtual}>{nomeDaOrdem}</option>}
          {ordens.map((o) => (
            <option key={o.valor} value={o.valor}>
              {o.rotulo}
            </option>
          ))}
        </Campo>
      </div>

      {!semNota && (
        <p className="ressalva mt-4 max-w-texto">
          Notas próximas não indicam diferença certa: a faixa ao lado da posição mostra onde o deputado cai em 90% das simulações.
          {leg.mesesMinPosicao !== null && ` "Sem posição": menos de ${leg.mesesMinPosicao} meses de exercício.`}
          {leg.fase === 'parcial' && ` ${ROTULO_NOTA_PARCIAL}: vale até a legislatura completar 12 meses.`}
        </p>
      )}

      <div role="status" aria-live="polite" className="apoio mt-4 min-h-[18px] text-tinta-2">
        {situacao === 'ok' && `${inteiro(linhas.length)} ${linhas.length === 1 ? 'deputado' : 'deputados'}. Ordem: ${nomeDaOrdem.toLowerCase()}.`}
      </div>

      <div className="mt-2">
        {situacao === 'carregando' && <Estado tipo="carregando" texto="Buscando os deputados" altura={320} />}
        {situacao === 'falhou' && <Estado tipo="falhou" texto="Não foi possível carregar o ranking dos deputados." aoTentar={aoTentar} altura={320} />}
        {situacao === 'ok' && linhas.length === 0 && <Estado tipo="vazio" altura={160} motivo="Nenhum deputado com esses filtros. Mude o nome, o estado, o partido ou a situação." />}
        {situacao === 'ok' && linhas.length > 0 && (
          <>
            <Tabela className="hidden md:block" legenda={`${semNota ? 'Ainda sem nota nem posição.' : 'Posição, faixa e notas de 0 a 100.'}${dadosAte ? ` Dados até ${dataCurta(dadosAte)}.` : ''}`}>
              <thead>
                <tr>
                  {cab('nome', 'Deputado', 'asc')}
                  {!semNota && <th scope="col">Posição</th>}
                  {cab('partido', 'Partido', 'asc')}
                  {cab('uf', 'UF', 'asc')}
                  {!semNota && cab('nota', 'Nota', 'desc', true)}
                  {!semNota && DIMENSOES.map((d) => cab(d.chave, d.nome, 'desc', true))}
                </tr>
              </thead>
              <tbody>
                {visiveis.map((s) => (
                  <tr key={s.deputadoId}>
                    <th scope="row" className="prende">
                      <Link href={caminho(s.deputadoId)} prefetch={false} className="ligacao-sutil">
                        {s.nome}
                      </Link>{' '}
                      {marcas(s)}
                    </th>
                    {!semNota && <td className="apoio min-w-[120px] text-tinta-2">{posicaoCurta(s, comPosicao)}</td>}
                    <td className="whitespace-nowrap">{s.partido}</td>
                    <td>{s.uf}</td>
                    {!semNota && (
                      <td className="num" style={{ minWidth: 130 }}>
                        <BarraNota nota={s.nota} rotulo={`Nota de ${s.nome}`} />
                      </td>
                    )}
                    {!semNota && DIMENSOES.map((d) => <td key={d.chave} className="num">{nota(s.dimensoes?.[d.chave])}</td>)}
                  </tr>
                ))}
              </tbody>
            </Tabela>
            <ul className="border-t border-tinta md:hidden" aria-label="Deputados">
              {visiveis.map((s) => (
                <li key={s.deputadoId} className="border-b border-linha py-3">
                  <Link href={caminho(s.deputadoId)} prefetch={false} className="ligacao-sutil font-semibold">
                    {s.nome}
                  </Link>
                  <p className="apoio mt-0.5 flex flex-wrap items-center gap-2 text-tinta-2">
                    <span>
                      {s.partido}, {s.uf}
                    </span>
                    {!semNota && <span>{posicaoCurta(s, comPosicao)}</span>}
                    {marcas(s)}
                  </p>
                  {!semNota && <BarraNota nota={s.nota} rotulo={`Nota de ${s.nome}`} className="mt-2" />}
                </li>
              ))}
            </ul>
            {linhas.length > limite && (
              <button type="button" className="botao botao-secundario mt-4" onClick={() => setLimite((n) => n + POR_VEZ)}>
                Mostrar mais {Math.min(POR_VEZ, linhas.length - limite)} (de {inteiro(linhas.length - limite)} restantes)
              </button>
            )}
          </>
        )}
      </div>
    </div>
  )
}
