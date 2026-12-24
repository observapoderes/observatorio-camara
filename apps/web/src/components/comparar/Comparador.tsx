'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AoMudarEndereco from '@/components/AoMudarEndereco'
import { Aviso, BarraNota, CopiarLink, Estado, FotoDeputado, SeletorUf, Tabela } from '@/components/ui'
import { getRanking } from '@/lib/api'
import { dataCurta, diasDesde, inteiro, nota, reais } from '@/lib/formato'
import AvisoBuildAntigo from '@/components/AvisoBuildAntigo'
import { TITULO_COMPARAR_VAZIO, caminhoArquivo, fraseCompararVazio, legislaturaAnterior, textoLinkArquivo, textoReguaReferencia } from '@/lib/legislatura'
import { useFaseMudou, useLegislatura, useLegislaturas } from '@/lib/legislatura-contexto'
import { buscar } from '@/lib/inicial'
import { INDICE_NOME } from '@/lib/config'
import { DIMENSOES } from '@/lib/dimensoes'
import { AvisoPreliminar, Ressalva } from '@/components/Ressalva'
import { MAX_COMPARAR, caminhoDeputado, textoPosicao, lerSelecao, montarSelecao, temNota } from '@/lib/deputado'
import type { Avaliacao, RespostaRanking } from '@/lib/types'

const DIAS_ATRASO = 8

/** Comparar até 3 deputados. A escolha vive no endereço (`?s=10,20,30`): voltar, recarregar e compartilhar levam ao mesmo quadro. */
export default function Comparador() {
  const leg = useLegislatura()
  const anterior = legislaturaAnterior(useLegislaturas())
  const [codigos, setCodigos] = useState<number[]>([])
  const [ranking, setRanking] = useState<RespostaRanking | null>(null)
  const [estado, setEstado] = useState<'carregando' | 'falhou' | 'ok'>('carregando')
  const [termo, setTermo] = useState('')
  const [aviso, setAviso] = useState('')
  const busca = useRef<HTMLInputElement>(null)

  const lerCodigos = useCallback(() => setCodigos(lerSelecao(window.location.search)), [])
  useEffect(() => {
    lerCodigos()
    window.addEventListener('popstate', lerCodigos)
    return () => window.removeEventListener('popstate', lerCodigos)
  }, [lerCodigos])

  const carregar = useCallback(() => {
    setEstado('carregando')
    getRanking()
      .then((r) => {
        setRanking(r)
        setEstado('ok')
      })
      .catch(() => setEstado('falhou'))
  }, [])
  useEffect(carregar, [carregar])

  const escolher = useCallback((proximos: number[]) => {
    setCodigos(proximos)
    const alvo = window.location.pathname + montarSelecao(proximos)
    if (alvo !== window.location.pathname + window.location.search) window.history.pushState(null, '', alvo)
  }, [])

  const scores = useMemo(() => ranking?.data ?? [], [ranking])
  const comPosicao = ranking?.comPosicao ?? 0
  const escolhidos = useMemo(() => codigos.map((c) => scores.find((s) => s.deputadoId === c)).filter((s): s is NonNullable<typeof s> => !!s), [codigos, scores])
  const desconhecidos = estado === 'ok' ? codigos.filter((c) => !scores.some((s) => s.deputadoId === c)) : []
  const cheio = codigos.length >= MAX_COMPARAR

  const sugestoes = useMemo(
    () => (termo.trim() ? buscar(scores, termo).filter((s) => !codigos.includes(s.deputadoId)).slice(0, 8) : []),
    [termo, scores, codigos],
  )

  const adicionar = (cod: number) => {
    if (cheio || codigos.includes(cod)) return
    escolher([...codigos, cod])
    setTermo('')
    setAviso('')
    busca.current?.focus()
  }
  const tirar = (cod: number, nome: string) => {
    escolher(codigos.filter((c) => c !== cod))
    setAviso(`${nome} saiu da comparação.`)
    busca.current?.focus()
  }

  const dadosAte = ranking?.dadosAte ?? null
  const dias = ranking?.calculadoEm ? diasDesde(ranking.calculadoEm) : 0
  const desatualizada = useFaseMudou()

  // Sem nota (decide o dado recebido; antes dele, o build): não há o que comparar.
  const semNota = ranking ? !ranking.publicaNota || !scores.some(temNota) : !leg.publicaNota
  if (semNota) {
    return (
      <div>
        <h1 className="titulo-pagina">Comparar deputados</h1>
        {desatualizada && <AvisoBuildAntigo />}
        <section className="mt-8 max-w-texto" aria-labelledby="sem-nota">
          <h2 id="sem-nota" className="titulo-bloco">{TITULO_COMPARAR_VAZIO}</h2>
          <p className="corpo mt-2">
            {fraseCompararVazio(leg, anterior)}
            {anterior && (
              <>
                {' '}
                <Link className="ligacao" href={caminhoArquivo(anterior.numero)} prefetch={false}>{textoLinkArquivo(anterior)}</Link>.
              </>
            )}
          </p>
        </section>
      </div>
    )
  }

  return (
    <div className="grupos">
      <AoMudarEndereco aoMudar={lerCodigos} />
      <h1 className="titulo-pagina">Comparar deputados</h1>
      <p className="abertura mt-3 max-w-texto">
        Escolha até {MAX_COMPARAR} deputados para ver, lado a lado, a nota em cada uma das cinco dimensões do {INDICE_NOME}.
      </p>
      <Ressalva dadosAte={dadosAte} className="mt-4" />
      <AvisoPreliminar />

      {desatualizada && <AvisoBuildAntigo />}
      {estado === 'ok' && dias > DIAS_ATRASO && (
        <Aviso className="mt-4 max-w-texto" titulo="O ranking está atrasado">
          <p>O último cálculo tem {dias} dias. A atualização é semanal, então as notas podem não incluir a semana mais recente.</p>
        </Aviso>
      )}

      <section className="mt-8" aria-labelledby="escolher">
        <h2 id="escolher" className="titulo-bloco">Escolher deputados</h2>
        {estado === 'carregando' && <Estado tipo="carregando" texto="Buscando a lista de deputados" altura={96} />}
        {estado === 'falhou' && <Estado tipo="falhou" texto="Não foi possível carregar a lista de deputados." aoTentar={carregar} altura={96} />}
        {estado === 'ok' && (
          <div className="mt-2 max-w-[560px]">
            <label htmlFor="busca-deputado" className="campo-rotulo">Buscar pelo nome, partido ou estado</label>
            <input
              ref={busca}
              id="busca-deputado"
              type="search"
              autoComplete="off"
              className="campo-controle"
              value={termo}
              disabled={cheio}
              aria-describedby="busca-ajuda"
              placeholder={cheio ? `Já há ${MAX_COMPARAR} deputados` : 'Por exemplo: flavio, PSB ou sao paulo'}
              onChange={(e) => setTermo(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && sugestoes[0]) {
                  e.preventDefault()
                  adicionar(sugestoes[0].deputadoId)
                }
                if (e.key === 'Escape') setTermo('')
              }}
            />
            <p id="busca-ajuda" className="campo-ajuda">
              {cheio ? `O limite é ${MAX_COMPARAR}. Tire um deputado para escolher outro.` : 'Não precisa de acento. Enter escolhe o primeiro da lista.'}
            </p>
            {termo.trim() && (
              <ul className="mt-2 border-t border-tinta" aria-label="Deputados encontrados">
                {sugestoes.length === 0 ? (
                  <li className="apoio py-3 text-tinta-2" role="status">Nenhum deputado encontrado para “{termo.trim()}”.</li>
                ) : (
                  sugestoes.map((s) => (
                    <li key={s.deputadoId} className="border-b border-linha">
                      <button type="button" onClick={() => adicionar(s.deputadoId)} className="flex min-h-11 w-full items-center gap-3 py-2 text-left hover:bg-marca-lavado">
                        <FotoDeputado src={s.fotoUrl} nome={s.nome} tamanho={32} />
                        <span className="tabela min-w-0 flex-1">
                          <span className="font-semibold">{s.nome}</span>
                          <span className="ml-2 text-tinta-2">{s.partido}, {s.uf}{s.emExercicio ? '' : ', fora de exercício'}</span>
                        </span>
                        <span className="num tabela shrink-0 pr-2">{nota(s.nota)}</span>
                      </button>
                    </li>
                  ))
                )}
              </ul>
            )}
          </div>
        )}
        <p role="status" aria-live="polite" className="apoio mt-2 min-h-[18px] text-tinta-2">{aviso}</p>
      </section>

      {desconhecidos.length > 0 && (
        <p className="ressalva mt-2 max-w-texto">{desconhecidos.length === 1 ? `O código ${desconhecidos[0]} não é de deputado desta legislatura e foi ignorado.` : `Os códigos ${desconhecidos.join(', ')} não são de deputados desta legislatura e foram ignorados.`}</p>
      )}

      {estado === 'ok' && escolhidos.length === 0 && (
        <section className="mt-8 max-w-texto" aria-labelledby="vazio">
          <h2 id="vazio" className="titulo-bloco">Nenhum deputado escolhido</h2>
          <p className="corpo mt-2">Busque um nome acima ou comece pelos deputados de um estado: a tabela abre com os que exercem o mandato hoje.</p>
          <SeletorUf
            className="mt-4 max-w-[320px]"
            id="comparar-uf"
            rotulo="Comparar os deputados de"
            vazio="Escolha um estado"
            valor=""
            aoMudar={(uf) => {
              const doEstado = scores.filter((s) => s.uf === uf && s.emExercicio).sort((a, b) => (b.nota ?? 0) - (a.nota ?? 0))
              if (doEstado.length) escolher(doEstado.slice(0, MAX_COMPARAR).map((s) => s.deputadoId))
            }}
          />
          <p className="apoio mt-4 text-tinta-2">
            Também dá para abrir a página de um deputado e usar “Comparar com outros”. <Link className="ligacao" href="/">Ver todos os deputados</Link>
          </p>
        </section>
      )}

      {escolhidos.length > 0 && (
        <section className="mt-8" aria-labelledby="quadro">
          <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
            <h2 id="quadro" className="titulo-secao">A nota e o que está por trás dela</h2>
            <CopiarLink titulo="Comparação de deputados | Observatório da Câmara" />
          </div>
          {escolhidos.length === 1 && <p className="corpo mt-2 text-tinta-2">Escolha mais um deputado para comparar.</p>}
          {escolhidos.length > 1 && <p className="apoio mt-2 text-tinta-2 sm:hidden">Deslize a tabela para o lado para ver todos os deputados.</p>}
          <Tabela legenda={`Notas de ${escolhidos.map((s) => s.nome).join(', ')} em cada dimensão, de 0 a 100. ${dadosAte ? `Dados até ${dataCurta(dadosAte)}.` : ''}`} className="mt-4">
            <thead>
              <tr>
                <th scope="col" className="prende min-w-[104px] text-left">Dimensão</th>
                {escolhidos.map((s) => (
                  <th key={s.deputadoId} scope="col" className="min-w-[156px] text-left align-top">
                    <div className="flex items-start gap-2">
                      <FotoDeputado src={s.fotoUrl} nome={s.nome} tamanho={40} />
                      <div className="min-w-0">
                        <Link href={caminhoDeputado(s.deputadoId)} className="ligacao-sutil font-semibold">{s.nome}</Link>
                        <p className="apoio font-normal text-tinta-2">{s.partido}, {s.uf}</p>
                      </div>
                    </div>
                    <button type="button" className="ligacao mt-1 min-h-11 text-[14px] font-normal" onClick={() => tirar(s.deputadoId, s.nome)} aria-label={`Tirar ${s.nome} da comparação`}>
                      Tirar
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="font-semibold">
                <th scope="row" className="prende text-left">Nota final</th>
                {escolhidos.map((s) => (
                  <td key={s.deputadoId}><BarraNota nota={s.nota} rotulo={`Nota final de ${s.nome}`} /></td>
                ))}
              </tr>
              <tr>
                <th scope="row" className="prende text-left">Posição</th>
                {escolhidos.map((s) => (
                  <td key={s.deputadoId} className="apoio align-top text-tinta-2">{textoPosicao(s, comPosicao, leg.mesesMinPosicao)}</td>
                ))}
              </tr>
              {DIMENSOES.map((d) => (
                <tr key={d.chave}>
                  <th scope="row" className="prende text-left">
                    {d.nome}
                    <span className="apoio block font-normal text-tinta-2">peso {d.peso}%</span>
                  </th>
                  {escolhidos.map((s) => (
                    <td key={s.deputadoId}><BarraNota nota={s.dimensoes?.[d.chave]} rotulo={`${d.nome} de ${s.nome}`} /></td>
                  ))}
                </tr>
              ))}
              <tr>
                <th scope="row" className="prende text-left">Situação</th>
                {escolhidos.map((s) => (
                  <td key={s.deputadoId} className="apoio align-top text-tinta-2">
                    {s.emExercicio ? 'Em exercício' : s.ultimoDia ? `Deixou o exercício em ${dataCurta(s.ultimoDia)}` : 'Fora de exercício'}
                  </td>
                ))}
              </tr>
              {(
                [
                  ['Meses de exercício', (s) => nota(s.meses)],
                  ['Proposições apresentadas, com coautorias', (s) => inteiro(s.proposicoes)],
                  ['Aprovadas ou transformadas em norma, como primeiro autor', (s) => inteiro(s.aprovadas)],
                  ['Transformadas em norma, como primeiro autor', (s) => inteiro(s.normas)],
                  ['Relatorias', (s) => inteiro(s.relatorias)],
                  ['Presença em sessões', (s) => (s.presenca === null ? 'sem base' : `${nota(s.presenca)}%`)],
                  ['Votações nominais com registro', (s) => (s.votacoes === null ? 'sem base' : `${nota(s.votacoes)}%`)],
                  ['Presença em comissões', (s) => (s.comissoes === null ? 'sem base' : `${nota(s.comissoes)}%`)],
                  ['Atos de fiscalização', (s) => inteiro(s.fiscalizacao)],
                  ['Uso do limite da cota', (s) => (s.cotaUso === null ? 'sem base' : `${nota(s.cotaUso)}%`)],
                  ['Gasto da cota', (s) => reais(s.cotaGasto)],
                  ['Discursos (fora da nota)', (s) => inteiro(s.discursos)],
                ] as [string, (s: Avaliacao) => string][]
              ).map(([rotulo, valor]) => (
                <tr key={rotulo}>
                  <th scope="row" className="prende text-left">{rotulo}</th>
                  {escolhidos.map((s) => (
                    <td key={s.deputadoId} className="num">{valor(s)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </Tabela>
          <p className="ressalva mt-4 max-w-texto">
            Notas próximas não indicam diferença certa. Cada dimensão vai de 0 a 100, medida contra quem exerceu ao menos {textoReguaReferencia(leg)}.{' '}
            <Link className="ligacao" href="/metodologia/">Como a nota é calculada</Link>
          </p>
        </section>
      )}
    </div>
  )
}
