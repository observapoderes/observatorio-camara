'use client'

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useCarga } from '@/components/perfil/useCarga'
import Dado, { Hash } from '@/components/premio/Dado'
import { Secao } from '@/components/texto'
import { Aviso, BarraNota, Estado, Etiqueta, FotoDeputado, SeletorUf, Tabela, corDaFaixa } from '@/components/ui'
import { INDICE, PRELIMINAR } from '@/lib/config'
import { dataCurta, dataDoInstante, inteiro, nota } from '@/lib/formato'
import { rotuloLegislatura } from '@/lib/legislatura'
import { useLegislaturas } from '@/lib/legislatura-contexto'
import {
  agrupar, caminhoDaConferencia, caminhoDoPremiado, diaEMes, distribuicaoPartidaria, getPremio, legislaturasDoPremio, posicaoGeral, revogacaoDaCategoria, rotuloDoValor,
  textoConcorrentes, textoDaRevogacao, urlDaPlanilha, versaoPorExtenso,
} from '@/lib/premio'
import type { CategoriaPremio, CertificadoRevogado, Premiado } from '@/lib/types'

/** Altura reservada enquanto a resposta não chega: a do aviso de "não divulgado", para as regras não pularem. */
const ALTURA_DA_ESPERA = 132

const NESTA_PAGINA: [string, string][] = [
  ['regioes', 'Regiões'],
  ['estados', 'Estados'],
  ['dimensoes', 'Dimensões'],
  ['partidos', 'Partidos'],
  ['regras', 'Regras'],
]

/** O que toda linha de pódio precisa saber da edição. */
interface Edicao {
  concorrentes: number
  /** "Fora do exercício em 30/11": a situação é a da data oficial, não a de hoje. */
  marcaFora: string
  caminho: (deputadoId: number) => string | null
  /** O certificado revogado daquele lugar da categoria, se houver: a marca vai junto do lugar, e o pódio não muda. */
  revogacao: (categoriaId: string, lugar: number) => CertificadoRevogado | null
}

function Nome({ p, edicao }: { p: Premiado; edicao: Edicao }) {
  const href = edicao.caminho(p.deputadoId)
  if (!href) return <>{p.nome}</>
  return (
    <Link href={href} prefetch={false} className="ligacao-sutil">
      {p.nome}
    </Link>
  )
}

/** Partido e UF em texto comum e, quando for o caso, a marca de quem estava fora do exercício na data oficial. */
function PartidoEUf({ p, edicao, className = '' }: { p: Premiado; edicao: Edicao; className?: string }) {
  return (
    <span className={`flex flex-wrap items-center gap-x-2 gap-y-1 ${className}`.trim()}>
      <span>
        {p.partido}, {p.uf}
      </span>
      {!p.emExercicio && <Etiqueta>{edicao.marcaFora}</Etiqueta>}
    </span>
  )
}

/** Marca de certificado revogado, em texto: a data, o motivo e o link da conferência do código. */
function Revogacao({ r, className }: { r: CertificadoRevogado; className: string }) {
  return (
    <p className={`text-tinta ${className}`}>
      {textoDaRevogacao(r)}{' '}
      <Link href={caminhoDaConferencia(r.codigo)} prefetch={false} className="ligacao">
        Conferir o código {r.codigo}
      </Link>
    </p>
  )
}

/** Uma linha do pódio: lugar, foto, nome, a nota que ordena a categoria e a posição geral com a faixa. */
function Lugar({ p, categoria, edicao }: { p: Premiado; categoria: CategoriaPremio; edicao: Edicao }) {
  const primeiro = p.lugar === 1
  const rotulo = rotuloDoValor(categoria)
  const revogacao = edicao.revogacao(categoria.id, p.lugar)
  return (
    <li className="flex gap-3 border-t border-linha py-3">
      <span className={`num w-6 shrink-0 pt-2.5 text-[14px] leading-5 ${primeiro ? 'font-semibold text-tinta' : 'text-tinta-2'}`}>{p.lugar}º</span>
      <FotoDeputado src={p.fotoUrl} nome={p.nome} tamanho={40} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className={`min-w-0 text-[16px] leading-5 [font-stretch:88%] ${primeiro ? 'font-semibold' : 'font-medium'}`}>
            <Nome p={p} edicao={edicao} />
          </p>
          <span className="num shrink-0 text-[14px] font-semibold leading-5 sm:hidden">
            <span className="sr-only">{rotulo}: </span>
            {nota(p.valor)}
          </span>
          <BarraNota nota={p.valor} rotulo={rotulo} className="hidden h-5 w-40 shrink-0 sm:flex" />
        </div>
        <div className="apoio mt-1 flex flex-col gap-y-1 text-tinta-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-x-3">
          <PartidoEUf p={p} edicao={edicao} />
          <span className="num">
            <span className="sr-only">Posição geral: </span>
            {posicaoGeral(p, edicao.concorrentes)}
          </span>
        </div>
        {revogacao && <Revogacao r={revogacao} className="apoio mt-2" />}
      </div>
    </li>
  )
}

/** Uma categoria: título, quantos concorreram e o pódio de até três lugares. */
function Categoria({ c, edicao, comDescricao = false }: { c: CategoriaPremio; edicao: Edicao; comDescricao?: boolean }) {
  return (
    <section id={c.id} aria-labelledby={`${c.id}-titulo`} tabIndex={-1} className="min-w-0 scroll-mt-6">
      <h3 id={`${c.id}-titulo`} className="titulo-bloco">
        {c.titulo}
      </h3>
      <p className="apoio mt-1 text-tinta-2">
        {comDescricao ? `${c.descricao} ` : ''}
        {textoConcorrentes(c.concorrentes)}.
      </p>
      {c.podio.length > 0 ? (
        <ol className="mt-3 border-b border-linha">
          {c.podio.map((p) => (
            <Lugar key={p.lugar} p={p} categoria={c} edicao={edicao} />
          ))}
        </ol>
      ) : (
        <p className="corpo mt-3 border-y border-linha py-3 text-tinta-2">Sem concorrente: ninguém aqui tinha os meses de exercício exigidos na data oficial.</p>
      )}
    </section>
  )
}

/** O primeiro lugar do Grande Prêmio, no mesmo desenho da nota do perfil: número com unidade e período, barra e posição com a faixa. */
function Vencedor({ p, periodo, edicao, revogacao }: { p: Premiado; periodo: string; edicao: Edicao; revogacao: CertificadoRevogado | null }) {
  return (
    <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:gap-6">
      <FotoDeputado src={p.fotoUrl} nome={p.nome} tamanho={96} />
      <div className="min-w-0 flex-1">
        <h3 className="titulo-secao">
          <Nome p={p} edicao={edicao} />
        </h3>
        <PartidoEUf p={p} edicao={edicao} className="corpo mt-1 text-tinta-2" />
        <p className="num numero-destaque mt-5">
          {nota(p.valor)} <span className="text-[16px] font-normal leading-6 text-tinta-2">de 100</span>
        </p>
        <div className="trilho mt-2 max-w-[420px]" aria-hidden="true">
          <span style={{ width: `${Math.max(0, Math.min(100, p.valor))}%`, background: corDaFaixa(p.valor) }} />
        </div>
        <p className="tabela mt-2 text-tinta-2">
          Nota do {INDICE} com os registros de {periodo}.
        </p>
        <p className="tabela mt-1">
          <span className="font-semibold">Posição geral:</span> <span className="num">{posicaoGeral(p, edicao.concorrentes)}</span>
        </p>
        {revogacao && <Revogacao r={revogacao} className="tabela mt-3" />}
      </div>
    </div>
  )
}

/** Quantos deputados em primeiro lugar e quantas categorias cada partido teve. */
function Partidos({ categorias }: { categorias: CategoriaPremio[] }) {
  const linhas = distribuicaoPartidaria(categorias)
  const premiados = linhas.reduce((n, l) => n + l.premiados, 0)
  const comVencedor = linhas.reduce((n, l) => n + l.categorias, 0)
  return (
    <Secao id="partidos" titulo="Premiados por partido">
      <p className="corpo texto-medida mt-3">
        {inteiro(premiados)} {premiados === 1 ? 'deputado' : 'deputados'} em primeiro lugar, em {inteiro(comVencedor)}{' '}
        {comVencedor === 1 ? 'categoria' : 'categorias'}. Vale o partido registrado na apuração. Ele não entra em nenhum critério da conta.
      </p>
      <Tabela legenda="Premiados por partido" className="mt-4 max-w-texto">
        <thead>
          <tr>
            <th scope="col">Partido</th>
            <th scope="col" className="num">Deputados</th>
            <th scope="col" className="num">Categorias</th>
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.partido}>
              <th scope="row">{l.partido}</th>
              <td className="num">{l.premiados}</td>
              <td className="num">{l.categorias}</td>
            </tr>
          ))}
        </tbody>
      </Tabela>
    </Secao>
  )
}

/**
 * Resultado do prêmio, lido da API no navegador: aparece e some com a divulgação, sem nova publicação do site.
 * Quatro estados: buscando, falha de consulta, ainda não divulgado (a API responde 404) e divulgado.
 */
export default function Resultado() {
  const legislaturas = useLegislaturas()
  const chave = legislaturasDoPremio(legislaturas).join(',')
  const { estado, dados: premio, tentar } = useCarga(() => getPremio(chave.split(',').map(Number)), chave)
  const [uf, setUf] = useState('')

  const edicao = useMemo<Edicao | null>(
    () =>
      premio && {
        concorrentes: premio.populacao.concorrentes,
        marcaFora: `Fora do exercício em ${diaEMes(premio.periodo.fim)}`,
        caminho: (id) => caminhoDoPremiado(id, premio.legislatura, legislaturas),
        revogacao: (id, lugar) => revogacaoDaCategoria(premio.revogados, id, lugar),
      },
    [premio, legislaturas],
  )

  // O endereço pode trazer `#estado-sp`. O bloco só existe depois da resposta: a página vai até ele agora.
  useEffect(() => {
    if (estado !== 'ok' || !premio) return
    const id = window.location.hash.slice(1)
    if (id) document.getElementById(id)?.scrollIntoView({ block: 'start' })
  }, [estado, premio])

  if (estado !== 'ok' || !premio || !edicao) {
    return (
      <Secao id="resultado" titulo="Resultado" className="!mt-0">
        {estado === 'carregando' && <Estado tipo="carregando" texto="Buscando o resultado do prêmio" altura={ALTURA_DA_ESPERA} />}
        {estado === 'falhou' && (
          <Estado
            tipo="falhou"
            texto="Não foi possível consultar o resultado agora. A falha é de conexão e não diz se o resultado já saiu. As regras abaixo não dependem dessa consulta."
            aoTentar={tentar}
            altura={ALTURA_DA_ESPERA}
            className="max-w-texto"
          />
        )}
        {estado === 'ok' && (
          <Aviso titulo="O resultado ainda não foi divulgado" className="mt-4 max-w-texto">
            <p>
              O resultado da {rotuloLegislatura(legislaturas.corrente)} aparece nesta página quando for divulgado. Até lá, valem as regras abaixo.
            </p>
          </Aviso>
        )}
      </Secao>
    )
  }

  const g = agrupar(premio.categorias)
  const [vencedor, ...demais] = g.geral?.podio ?? []
  const periodo = `${dataCurta(premio.periodo.inicio)} a ${dataCurta(premio.periodo.fim)}`

  const irParaEstado = (sigla: string) => {
    setUf(sigla)
    const alvo = sigla ? document.getElementById(`estado-${sigla.toLowerCase()}`) : null
    if (!alvo) return
    window.history.replaceState(null, '', `#${alvo.id}`)
    alvo.scrollIntoView({ block: 'start' })
    alvo.focus({ preventScroll: true })
  }

  return (
    <>
      <nav aria-label="Nesta página" className="-mt-3 mb-5">
        <ul className="-mx-2 flex flex-wrap">
          {NESTA_PAGINA.map(([id, rotulo]) => (
            <li key={id}>
              <a href={`#${id}`} className="ligacao inline-flex min-h-11 items-center px-2 text-[15px] leading-5">
                {rotulo}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <Secao id="geral" titulo="Grande Prêmio" className="!mt-0">
        <div className="mt-3 grid gap-x-10 gap-y-10 lg:grid-cols-12">
          <div className="lg:col-span-8">
            <p className="corpo texto-medida">{g.geral?.descricao}</p>
            {vencedor ? (
              <Vencedor p={vencedor} periodo={periodo} edicao={edicao} revogacao={g.geral ? edicao.revogacao(g.geral.id, vencedor.lugar) : null} />
            ) : (
              <p className="corpo mt-4 text-tinta-2">Sem concorrente nesta edição.</p>
            )}
            {g.geral && demais.length > 0 && (
              <ol start={2} className="mt-8 border-b border-linha">
                {demais.map((p) => (
                  <Lugar key={p.lugar} p={p} categoria={g.geral!} edicao={edicao} />
                ))}
              </ol>
            )}
            <p className="ressalva mt-6 max-w-texto">
              O certificado é emitido para o primeiro lugar de cada categoria e, no Grande Prêmio, também para o segundo e o terceiro.
              Ele vai ao e-mail institucional do gabinete. Quem não tem endereço publicado pela Câmara pode recebê-lo em outro endereço público que divulgue, ou pedir o arquivo pelo{' '}
              <Link href="/contato/" prefetch={false} className="ligacao">
                contato
              </Link>
              . Ao lado de cada nota vai a posição geral entre os{' '}
              {inteiro(edicao.concorrentes)} concorrentes, com a faixa de posição: notas próximas não indicam diferença certa.
            </p>
          </div>

          <aside className="lg:col-span-4" aria-labelledby="apuracao-titulo">
            <h3 id="apuracao-titulo" className="titulo-bloco">
              Apuração
            </h3>
            <dl className="mt-3 border-b border-linha">
              <Dado termo="Edição">{premio.titulo}</Dado>
              <Dado termo="Registros">{periodo}</Dado>
              <Dado termo="Apurado em">{dataDoInstante(premio.apuradoEm)}</Dado>
              <Dado termo="Divulgado em">{dataDoInstante(premio.divulgadoEm)}</Dado>
              <Dado termo="Metodologia">
                {versaoPorExtenso(premio.metodologia)}
                {PRELIMINAR ? ', preliminar' : ''}.{' '}
                <Link href="/metodologia/" prefetch={false} className="ligacao">
                  Ver a metodologia
                </Link>
              </Dado>
              <Dado termo="Concorrentes">
                {inteiro(premio.populacao.concorrentes)} deputados com {premio.mesesMinPremio} meses ou mais de exercício até{' '}
                {dataCurta(premio.periodo.fim)}, entre {inteiro(premio.populacao.avaliados)} avaliados
              </Dado>
              <Dado termo="SHA-256 da apuração">
                <Hash valor={premio.sha256} />
              </Dado>
              {premio.planilha && (
                <Dado termo="Planilha">
                  <a className="ligacao" href={urlDaPlanilha(premio.legislatura)} download={`premio-${premio.edicao}.csv`}>
                    Baixar a nota de cada deputado avaliado (CSV)
                  </a>
                </Dado>
              )}
            </dl>
          </aside>
        </div>
      </Secao>

      <Secao id="regioes" titulo="Regiões">
        <p className="corpo texto-medida mt-3">Maior nota do {INDICE} entre os concorrentes de cada região.</p>
        <div className="mt-8 grid gap-x-10 gap-y-10 lg:grid-cols-2">
          {g.regioes.map((c) => (
            <Categoria key={c.id} c={c} edicao={edicao} />
          ))}
        </div>
      </Secao>

      <Secao id="estados" titulo="Estados">
        <p className="corpo texto-medida mt-3">Maior nota do {INDICE} entre os concorrentes de cada estado e do Distrito Federal.</p>
        <SeletorUf valor={uf} aoMudar={irParaEstado} rotulo="Ir para o estado" id="premio-uf" className="mt-5 max-w-xs" />
        <div className="mt-8 grid gap-x-10 gap-y-10 lg:grid-cols-2">
          {g.estados.map((c) => (
            <Categoria key={c.id} c={c} edicao={edicao} />
          ))}
        </div>
      </Secao>

      <Secao id="dimensoes" titulo="Dimensões do índice">
        <p className="corpo texto-medida mt-3">
          Maior nota em cada uma das 5 dimensões. No empate, vale a posição geral.
        </p>
        <div className="mt-8 grid gap-x-10 gap-y-10 lg:grid-cols-2">
          {g.dimensoes.map((c) => (
            <Categoria key={c.id} c={c} edicao={edicao} comDescricao />
          ))}
        </div>
      </Secao>

      <Partidos categorias={premio.categorias} />
    </>
  )
}
