import type { Metadata } from 'next'
import { redes } from '@/lib/meta'
import Link from 'next/link'
import type { ReactNode } from 'react'
import { Lista } from '@/components/texto'
import { INDICE, NOME } from '@/lib/config'
import { dataCurta } from '@/lib/formato'
import { legislaturaDoBuild } from '@/lib/legislatura-build'
import { caminhoArquivo, legislaturaAnterior, textoTrocaDeLegislatura } from '@/lib/legislatura'

const TITULO = `Histórico de correções e versões | ${NOME}`
const DESCRICAO =
  'Versões do método de cálculo da nota, regras do prêmio e correções de dados, da mais recente para a mais antiga, com data, motivo e efeito.'

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: '/metodologia/historico/' },
  ...redes(TITULO, DESCRICAO, '/metodologia/historico/', 'article'),
}

interface Entrada {
  id: string
  /** AAAA-MM-DD ou AAAA-MM. */
  data: string
  titulo: string
  /** Só entra o que muda a nota, a posição ou as regras do prêmio. Mudança só de aparência ou de navegação do site fica de fora. */
  tipo: 'Método' | 'Correção' | 'Prêmio'
  mudou: ReactNode
  porque: ReactNode
  efeito: ReactNode
}

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const quando = (d: string) => (d.length === 7 ? `${MESES[Number(d.slice(5)) - 1]} de ${d.slice(0, 4)}` : dataCurta(d))

// Ordem cronológica inversa. Acrescente a entrada nova no começo da lista.
const ENTRADAS_FIXAS: Entrada[] = [
  {
    id: 'premio-segundo-e-terceiro',
    data: '2026-12-26',
    titulo: 'Prêmio: certificado também para o segundo e o terceiro lugares do Grande Prêmio',
    tipo: 'Prêmio',
    mudou: (
      <>
        O segundo e o terceiro lugares do Grande Prêmio passam a receber certificado, com o lugar escrito nele. Nas outras categorias, o certificado
        continua a ser só do primeiro lugar.
      </>
    ),
    porque: <>O pódio do Grande Prêmio já aparecia na página, mas só o primeiro lugar tinha documento que se pudesse conferir pelo código.</>,
    efeito: <>A apuração, as notas e os certificados já emitidos não mudaram.</>,
  },
  {
    id: 'premio-regras',
    data: '2026-12-25',
    titulo: 'Prêmio: regras, data oficial e etapa de cada proposta nessa data',
    tipo: 'Prêmio',
    mudou: (
      <>
        O <Link href="/premiacao/" className="ligacao">prêmio</Link> passa a ter regras publicadas. Contam os registros do início da legislatura até
        30 de novembro do último ano dela (30/11/2026, na 57ª), e concorre quem tem ao menos 24 meses de exercício até essa data. Na efetividade, a etapa de cada
        proposta é a que ela tinha na data oficial, tirada dos eventos datados da tramitação.
      </>
    ),
    porque: (
      <>
        Uma data fixa, igual em toda legislatura, permite refazer a conta. A Câmara publica só a situação atual de cada proposta, que pode ter
        avançado depois de 30 de novembro.
      </>
    ),
    efeito: (
      <>
        O ranking do site segue atualizado até o fim da legislatura e pode ficar diferente do resultado do prêmio. A fórmula e os pesos são os mesmos.
      </>
    ),
  },
  {
    id: 'v1',
    data: '2026-12-24',
    titulo: 'Método v1: primeira versão',
    tipo: 'Método',
    mudou: (
      <>
        <p>
          Primeira versão do {INDICE}, adaptada da versão 5 do índice do Observatório do Senado, com cinco dimensões. Antes de publicar, comparamos os
          números de doze deputados com as páginas oficiais da Câmara, e a comparação mudou quatro pontos da conta:
        </p>
        <Lista>
          <li>a cota passou a usar o valor líquido, que é o que a Câmara pagou;</li>
          <li>o parecer dado em Plenário passou a contar como relatoria, junto com o de comissão;</li>
          <li>a votação em que o presidente da Câmara não podia votar deixou de contar como falta;</li>
          <li>a condição do mandato passou a ser a do último exercício.</li>
        </Lista>
      </>
    ),
    porque: (
      <>
        A conta anterior da cota somava R$ 2,17 milhões a mais, em 774 documentos. No último ponto, o cadastro mostrava “Não Eleito” para quem
        perdeu o mandato.
      </>
    ),
    efeito: <>As quatro mudanças entraram antes da primeira nota publicada. Desde então, a fórmula, os pesos e as fontes não mudaram.</>,
  },
]

/** A entrada aparece sozinha quando existe legislatura arquivada; a data é o início da corrente. */
async function entradaTrocaDeLegislatura(): Promise<Entrada | null> {
  const todas = await legislaturaDoBuild()
  const anterior = legislaturaAnterior(todas)
  if (!anterior) return null
  const t = textoTrocaDeLegislatura(todas.corrente, anterior)
  return {
    id: 'troca-de-legislatura',
    data: todas.corrente.inicio,
    titulo: 'Troca de legislatura',
    tipo: 'Método',
    mudou: (
      <>
        {t.mudou.antes}
        <Link href={caminhoArquivo(anterior.numero)} className="ligacao">{caminhoArquivo(anterior.numero)}</Link>
        {t.mudou.depois}
      </>
    ),
    porque: <>{t.porque}</>,
    efeito: <>{t.efeito}</>,
  }
}

export default async function HistoricoPage() {
  const troca = await entradaTrocaDeLegislatura()
  const ENTRADAS = troca ? [troca, ...ENTRADAS_FIXAS] : ENTRADAS_FIXAS
  return (
    <>
      <h1 className="titulo-pagina">Histórico de correções e versões</h1>
      <p className="abertura mt-3 max-w-texto">
        Toda mudança no cálculo da nota ou nas regras do prêmio, e todo erro nosso corrigido, entra aqui com a data, o motivo e o efeito. A
        mais recente vem primeiro.
      </p>
      <p className="corpo mt-3 max-w-texto">
        Mudança de aparência ou de navegação do site, que não altera a nota, a posição nem o prêmio, fica de fora. A conta completa está em{' '}
        <Link href="/metodologia/" className="ligacao">Como a nota é calculada</Link>. Para apontar um erro, use{' '}
        <Link href="/contato/#correcoes" className="ligacao">Contestar um dado</Link>.
      </p>

      <nav aria-label="Entradas do histórico" className="secao">
        <h2 className="titulo-bloco mt-2">Nesta página</h2>
        <ul className="corpo mt-3 border-t border-linha">
          {ENTRADAS.map((e) => (
            <li key={e.id} className="flex flex-col gap-x-4 border-b border-linha py-2 sm:flex-row">
              <span className="num text-tinta-2 sm:w-44 sm:shrink-0">{quando(e.data)}</span>
              <a className="ligacao" href={`#${e.id}`}>{e.titulo}</a>
            </li>
          ))}
        </ul>
      </nav>

      <div>
        {ENTRADAS.map((e) => (
          <article key={e.id} id={e.id} className="secao scroll-mt-6" aria-labelledby={`${e.id}-t`}>
            <h2 id={`${e.id}-t`} className="titulo-secao mt-2">{e.titulo}</h2>
            <p className="apoio mt-2 text-tinta-2">
              <time dateTime={e.data}>{quando(e.data)}</time>. {e.tipo}.
            </p>
            <dl className="mt-4 grid gap-x-8 gap-y-5 lg:grid-cols-[10rem_minmax(0,68ch)]">
              <dt className="titulo-bloco">O que mudou</dt>
              <dd className="corpo">{e.mudou}</dd>
              <dt className="titulo-bloco">Por quê</dt>
              <dd className="corpo">{e.porque}</dd>
              <dt className="titulo-bloco">Efeito</dt>
              <dd className="corpo">{e.efeito}</dd>
            </dl>
          </article>
        ))}
      </div>
    </>
  )
}
