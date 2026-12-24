'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import { Abas, Aviso, BarraNota, CopiarLink, Estado, Etiqueta, FotoDeputado, PainelAba, Tabela, corDaFaixa, estiloBotao } from '@/components/ui'
import { getDeputado } from '@/lib/api'
import { dataCurta, inteiro, nota, reais } from '@/lib/formato'
import { faixa } from '@/lib/faixas'
import { DIMENSOES } from '@/lib/dimensoes'
import { INDICE_NOME, NOME } from '@/lib/config'
import AvisoBuildAntigo from '@/components/AvisoBuildAntigo'
import FaixaDoArquivo from '@/components/arquivo/FaixaDoArquivo'
import { AvisoPreliminar, Ressalva } from '@/components/Ressalva'
import {
  ROTULO_NOTA_PARCIAL, ajudaNotaParcial, caminhoArquivoDeputado, fraseSemNotaNoPerfil, legislaturaAnterior, rotuloLegislatura, textoLinkNotaAnterior, topoDeputadoArquivado,
} from '@/lib/legislatura'
import { useFaseMudou, useArquivo, useLegislatura, useLegislaturas } from '@/lib/legislatura-contexto'
import {
  ABAS_PERFIL, EMAIL_CORRECOES, lerAba, linkContestacao, montarCitacao, temAba, temNota, textoPosicao, textoSituacao, urlArquivoDeputado, urlDeputado, type IdAba,
} from '@/lib/deputado'
import type { Avaliacao, Dimensao, RespostaDeputado } from '@/lib/types'
import { deUf } from '@/lib/ufs'
import { CopiarTexto } from './Acoes'
import { Contagens } from './Compartilhado'
import { AbaProposicoes, AbaRelatorias, ETAPAS_ROTULO } from './AbaProducao'
import { AbaComissoes, AbaFiscalizacao, AbaMandato, AbaTribuna } from './AbaRegistros'
import AbaDespesas from './AbaDespesas'
import AbaVotacoes from './AbaVotacoes'

export interface PerfilProps {
  id: number
  /** Linha do ranking lida no build. */
  inicial: Avaliacao
  comPosicao: number
  dadosAte: string | null
  calculadoEm: string | null
}

const pct = (v: number | null) => (v === null ? 'sem base para calcular' : `${nota(v)}%`)

/** As contagens por trás de cada dimensão. */
function contagens(s: RespostaDeputado): Record<Dimensao, [string, React.ReactNode][]> {
  const d = s.detalhe
  const p = d.participacao
  return {
    produtividade: [
      ['Proposições apresentadas', inteiro(d.autoria.total)],
      ['Como primeiro autor', inteiro(d.autoria.primeiroAutor)],
      ['Homenagens e datas comemorativas', inteiro(d.autoria.homenagens)],
      ['Relatorias', inteiro(s.relatorias)],
      ...(d.partes ? ([['Percentil em autoria', nota(d.partes.autoria)], ['Percentil em relatorias', nota(d.partes.relatorias)]] as [string, string][]) : []),
    ],
    efetividade: [
      ...ETAPAS_ROTULO.map((r, i): [string, string] => [r, inteiro(d.etapas[i as 0 | 1 | 2 | 3 | 4])]),
    ],
    participacao: [
      ['Dias de sessão com presença', `${inteiro(p.diasPresente)} de ${inteiro(p.dias)}`],
      ['Dias com ausência justificada', inteiro(p.diasJustificados)],
      ['Votações nominais com registro', `${inteiro(p.votou)} de ${inteiro(p.votacoes)}`],
      ['Reuniões de comissão com presença', `${inteiro(p.reunioesPresente)} de ${inteiro(p.reunioes)}`],
    ],
    fiscalizacao: [['Total', inteiro(s.fiscalizacao)], ...d.fiscalizacao.map((f): [string, string] => [f.rotulo, inteiro(f.total)])],
    cota: [
      ['Gasto no período', reais(d.cota.gasto)],
      ['Limite do estado no período', reais(d.cota.limite)],
      ['Uso do limite', pct(s.cotaUso)],
      ['Gasto com divulgação', reais(d.cota.divulgacao)],
      ['Conta até o mês', d.cota.ultimoMes?.split('-').reverse().join('/') ?? 'nenhum'],
    ],
  }
}

export default function PerfilDeputado({ id, inicial, comPosicao: comPosicaoInicial, dadosAte: dadosInicial, calculadoEm: calculadoInicial }: PerfilProps) {
  const leg = useLegislatura()
  const arquivo = useArquivo()
  const legislaturas = useLegislaturas()
  const anterior = legislaturaAnterior(legislaturas)
  const [detalhe, setDetalhe] = useState<RespostaDeputado | null>(null)
  const [situacao, setSituacao] = useState<'carregando' | 'falhou' | 'ok' | 'inexistente'>('carregando')
  const [aba, setAba] = useState<IdAba>('proposicoes')
  const desatualizada = useFaseMudou()

  // O HTML já traz a linha do ranking do build; o navegador troca pela de agora, com o detalhe.
  const carregar = useCallback(() => {
    setSituacao('carregando')
    getDeputado(id, arquivo?.numero)
      .then((r) => {
        setDetalhe(r)
        setSituacao('ok')
      })
      .catch((e: { status?: number }) => setSituacao(e?.status === 404 ? 'inexistente' : 'falhou'))
  }, [id, arquivo?.numero])
  useEffect(carregar, [carregar])

  // A aba vem do endereço (`?aba=`), na entrada e no voltar do navegador.
  useEffect(() => {
    const ler = () => setAba(lerAba(window.location.search))
    ler()
    if (temAba(window.location.search)) requestAnimationFrame(() => document.getElementById('registros')?.scrollIntoView())
    window.addEventListener('popstate', ler)
    return () => window.removeEventListener('popstate', ler)
  }, [])

  const abrirAba = useCallback((nova: IdAba) => {
    setAba(nova)
    const p = new URLSearchParams(window.location.search)
    p.set('aba', nova)
    window.history.replaceState(null, '', `${window.location.pathname}?${p}`)
  }, [])

  if (situacao === 'inexistente') {
    return (
      <Estado
        tipo="vazio"
        altura={160}
        motivo={
          <>
            <p>Este código não pertence mais a um deputado da {rotuloLegislatura(leg)}.</p>
            <Link className="ligacao" href="/">Ver todos os deputados</Link>
          </>
        }
      />
    )
  }

  const s: Avaliacao = detalhe ?? inicial
  const comPosicao = detalhe?.comPosicao ?? comPosicaoInicial
  const dadosAte = detalhe ? detalhe.dadosAte : dadosInicial
  const calculadoEm = detalhe ? detalhe.calculadoEm : calculadoInicial
  const comNota = temNota(s)
  const parcial = leg.fase === 'parcial'
  const posicao = textoPosicao(s, comPosicao, leg.mesesMinPosicao)
  const urlDaPagina = arquivo ? urlArquivoDeputado(arquivo.numero, id) : urlDeputado(id)
  const topoArquivo = arquivo?.status === 'encerrada' && arquivo.fechadaEm ? topoDeputadoArquivado(arquivo, arquivo.fechadaEm) : null
  const porDimensao = detalhe ? contagens(detalhe) : null

  const esperaDetalhe = (
    <>
      {situacao === 'carregando' && <Estado tipo="carregando" texto="Buscando o detalhe do mandato" altura={240} />}
      {situacao === 'falhou' && <Estado tipo="falhou" texto="Não foi possível carregar o detalhe deste deputado." aoTentar={carregar} altura={240} />}
    </>
  )

  return (
    <div className="grupos">
      <FaixaDoArquivo />
      {!arquivo && (
        <p className="apoio">
          <Link className="ligacao" href={`/?uf=${s.uf}`}>Deputados {deUf(s.uf)}</Link>
          <span className="mx-2 text-tinta-3" aria-hidden="true">/</span>
          <Link className="ligacao" href="/">Todos os deputados</Link>
        </p>
      )}
      <AvisoPreliminar />
      {topoArquivo && <Aviso className="mt-6 max-w-texto"><p>{topoArquivo}</p></Aviso>}

      <header className="mt-6 grid gap-8 lg:grid-cols-12">
        <div className="flex gap-4 sm:gap-6 lg:col-span-8">
          <FotoDeputado src={s.fotoUrl} nome={s.nome} tamanho={96} className="hidden sm:inline-flex" />
          <FotoDeputado src={s.fotoUrl} nome={s.nome} tamanho={64} className="sm:hidden" />
          <div className="min-w-0">
            <h1 className="titulo-pagina">{s.nome}</h1>
            <p className="corpo mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
              <span>{s.partido}, {s.uf}</span>
              {s.condicao && <Etiqueta>{s.condicao}</Etiqueta>}
              {!s.emExercicio && <Etiqueta>Fora de exercício</Etiqueta>}
            </p>
            <p className="tabela mt-1 text-tinta-2">{textoSituacao(s, !!arquivo)}</p>
          </div>
        </div>
        <div className="lg:col-span-4">
          {comNota ? (
            <>
              <p className="apoio text-tinta-2">
                Nota no {INDICE_NOME} {parcial && <Etiqueta>{ROTULO_NOTA_PARCIAL}</Etiqueta>}
              </p>
              <p className="num numero-destaque mt-1">
                {nota(s.nota)} <span className="text-[16px] font-normal leading-6 text-tinta-2">de 100</span>
              </p>
              <div className="trilho mt-2" aria-hidden="true">
                <span style={{ width: `${Math.max(0, Math.min(100, s.nota ?? 0))}%`, background: corDaFaixa(s.nota) }} />
              </div>
              <p className="tabela mt-2 font-semibold">{faixa(s.nota as number).nome}</p>
              <p className="tabela text-tinta-2">{posicao}</p>
              {parcial && <p className="apoio mt-1 text-tinta-2">{ajudaNotaParcial(leg)}</p>}
            </>
          ) : leg.publicaNota ? (
            <p className="corpo">Ainda sem nota: este deputado entra no próximo cálculo.</p>
          ) : (
            <>
              <p className="corpo">{fraseSemNotaNoPerfil(leg)}</p>
              {anterior && (
                <p className="mt-3">
                  <Link href={caminhoArquivoDeputado(anterior.numero, id)} prefetch={false} className="ligacao">{textoLinkNotaAnterior(anterior)}</Link>
                </p>
              )}
            </>
          )}
        </div>
      </header>

      <Ressalva dadosAte={dadosAte} className="mt-6" />

      <div className="mt-4 flex flex-wrap items-start gap-x-4 gap-y-3">
        {!arquivo && <Link href={`/comparar/?s=${id}`} className={estiloBotao('secundario')}>Comparar com outros</Link>}
        <CopiarLink url={urlDaPagina} titulo={`${s.nome} | ${NOME}`} />
        {comNota && <CopiarTexto texto={montarCitacao(s, comPosicao, dadosAte, leg.mesesMinPosicao, urlDaPagina)} rotulo="Copiar citação" avisoOk="Citação copiada" />}
        <a href={linkContestacao(s, calculadoEm, urlDaPagina)} className={estiloBotao('secundario')}>Contestar um dado</a>
      </div>
      {desatualizada && <AvisoBuildAntigo className="mt-6 max-w-texto" />}

      {comNota && (
        <section className="secao" aria-labelledby="dimensoes">
          <h2 id="dimensoes" className="titulo-secao">Como a nota se forma</h2>
          <p className="corpo mt-3 max-w-texto">
            A nota soma {DIMENSOES.length} dimensões, cada uma de 0 a 100, com pesos diferentes. A média é a de quem tem posição.{' '}
            <Link className="ligacao" href="/metodologia/">Como a nota é calculada</Link>
          </p>
          <Tabela legenda={`Notas de ${s.nome} por dimensão, com o peso na nota final e a média.`} className="mt-4 max-w-[900px]">
            <thead>
              <tr>
                <th scope="col" className="prende text-left">Dimensão</th>
                <th scope="col" className="text-left">Nota</th>
                <th scope="col" className="num">Média</th>
              </tr>
            </thead>
            <tbody>
              {DIMENSOES.map((d) => (
                <tr key={d.chave}>
                  <th scope="row" className="prende !px-2 text-left sm:!px-3">
                    {d.nome}
                    <span className="apoio block font-normal text-tinta-2">peso {d.peso}%</span>
                    <span className="apoio hidden max-w-[44ch] font-normal text-tinta-2 lg:block">{d.descricao}</span>
                  </th>
                  <td className="min-w-[150px] !px-2 sm:!px-3"><BarraNota nota={s.dimensoes?.[d.chave]} rotulo={d.nome} /></td>
                  <td className="num !px-2 sm:!px-3">{situacao === 'carregando' ? '...' : nota(detalhe?.medias?.[d.chave])}</td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        </section>
      )}

      <section className="secao" aria-labelledby="contagens">
        <h2 id="contagens" className="titulo-secao">{comNota ? 'As contagens por trás da nota' : 'O que está registrado'}</h2>
        <p className="corpo mt-3 max-w-texto">Registros desde {dataCurta(leg.inicio)}. Ausência justificada aparece só como contagem.</p>
        {esperaDetalhe}
        {porDimensao && (
          <div className="mt-4 grid gap-8 md:grid-cols-2">
            {DIMENSOES.map((d) => (
              <div key={d.chave}>
                <h3 className="titulo-bloco">{d.nome}</h3>
                <Contagens itens={porDimensao[d.chave]} />
              </div>
            ))}
            <div>
              <h3 className="titulo-bloco">Tribuna (fora da nota)</h3>
              <Contagens itens={[['Discursos', inteiro(s.discursos)]]} />
            </div>
          </div>
        )}
      </section>

      <section className="secao" id="registros" aria-labelledby="h-registros">
        <h2 id="h-registros" className="titulo-secao scroll-mt-4">Os registros, um a um</h2>
        <Abas className="mt-4" idBase="perfil" rotulo="Registros do deputado" valor={aba} aoMudar={(x) => abrirAba(x as IdAba)} opcoes={ABAS_PERFIL.map((a) => ({ id: a.id, rotulo: a.rotulo }))} />
        <PainelAba idBase="perfil" id={aba}>
          {aba === 'proposicoes' && <AbaProposicoes id={id} tipos={Object.keys(detalhe?.detalhe.autoria.porTipo ?? {})} />}
          {aba === 'relatorias' && <AbaRelatorias id={id} />}
          {aba === 'votacoes' && <AbaVotacoes id={id} />}
          {aba === 'comissoes' && <AbaComissoes id={id} />}
          {aba === 'cota' && <AbaDespesas id={id} />}
          {(aba === 'fiscalizacao' || aba === 'tribuna' || aba === 'mandato') && (detalhe ? (
            aba === 'fiscalizacao' ? <AbaFiscalizacao id={id} detalhe={detalhe.detalhe} /> : aba === 'tribuna' ? <AbaTribuna id={id} detalhe={detalhe.detalhe} /> : <AbaMandato dados={detalhe} />
          ) : esperaDetalhe)}
        </PainelAba>
      </section>

      <section className="secao" aria-labelledby="contestar">
        <h2 id="contestar" className="titulo-secao">Contestar um dado</h2>
        <p className="corpo mt-3 max-w-texto">
          Se algum número não confere com o registro da Câmara dos Deputados, escreva para <span className="font-mono text-[14px]">{EMAIL_CORRECOES}</span> com o dado, o que deveria constar e o endereço do registro oficial.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
          <a href={linkContestacao(s, calculadoEm, urlDaPagina)} className={estiloBotao('secundario')}>Escrever para as correções</a>
          <CopiarTexto texto={EMAIL_CORRECOES} rotulo="Copiar o endereço" avisoOk="Endereço copiado" mostrarTextoSeFalhar={false} />
        </div>
      </section>
    </div>
  )
}
