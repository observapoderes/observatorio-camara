import type { Metadata } from 'next'
import Link from 'next/link'
import type { ReactNode } from 'react'
import FotoFundo from '@/components/FotoFundo'
import { Externa, P, Secao } from '@/components/texto'
import { EMAIL, INDICE, INDICE_NOME, NOME, SITE_SENADO } from '@/lib/config'
import { redes } from '@/lib/meta'

const TITULO = `Sobre o projeto | ${NOME}`
const DESCRICAO = `O que é o ${NOME}, por que ele existe, a relação com o Observatório do Senado e as perguntas mais comuns sobre a nota.`

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: '/sobre/' },
  ...redes(TITULO, DESCRICAO, '/sobre/', 'website'),
}

/** Onde cada parte da conta está publicada. */
const CONFERIR: [string, string, string][] = [
  ['/', 'Deputados', 'a nota, a posição e os números de cada um'],
  ['/metodologia/', 'Como é calculado', 'as fórmulas, os pesos e os limites da nota'],
  ['/dados/', 'Dados', 'a planilha do ranking, as colunas e as rotas da API'],
  ['/codigo/', 'Código', 'o programa que coleta os dados e calcula a nota, no GitHub'],
  ['/contato/#correcoes', 'Contestar um dado', 'como apontar um número que não bate com a fonte oficial'],
]

const PERGUNTAS: { id: string; pergunta: string; resposta: ReactNode }[] = [
  {
    id: 'sem-posicao',
    pergunta: 'Por que meu deputado não tem posição?',
    resposta: (
      <>
        <P className="!mt-2">
          Porque ele ainda não tem tempo de exercício suficiente. Depois do 24º mês da legislatura, só entra na ordem quem exerceu o mandato por ao
          menos 24 meses. Os demais aparecem com nota e sem posição.
        </P>
        <P>
          Nos seis primeiros meses de uma legislatura ninguém tem nota nem posição. A tabela com cada fase está na{' '}
          <Link href="/metodologia/#legislatura" className="ligacao">metodologia</Link>.
        </P>
      </>
    ),
  },
  {
    id: 'suplente',
    pergunta: 'Por que aparece suplente na lista?',
    resposta: (
      <P className="!mt-2">
        Entra todo mundo que exerceu o mandato na legislatura, inclusive o suplente que assumiu e quem já saiu. Contamos só o período em que a pessoa
        esteve no cargo.
      </P>
    ),
  },
  {
    id: 'nota-baixa',
    pergunta: 'Nota baixa quer dizer que o deputado é ruim?',
    resposta: (
      <P className="!mt-2">
        Não. Quer dizer que ele tem menos atividade registrada que os colegas nas cinco contas que fazemos. Negociação, trabalho na base eleitoral e
        qualidade das propostas não aparecem nesses dados. Pela mesma razão, nota alta não é elogio, e o Observatório não recomenda voto.
      </P>
    ),
  },
  {
    id: 'discurso',
    pergunta: 'Por que discurso não conta?',
    resposta: (
      <P className="!mt-2">
        Falar no Plenário depende de inscrição, de liderança e do tempo da sessão, e a lista oficial mistura discurso com fala de ordem. O número
        aparece no perfil, com o nome Tribuna, e <Link href="/metodologia/#tribuna" className="ligacao">fica fora da nota</Link>.
      </P>
    ),
  },
  {
    id: 'presidente',
    pergunta: 'O presidente da Câmara quase não vota. Isso baixa a nota dele?',
    resposta: (
      <>
        <P className="!mt-2">
          Na participação, não. Pelo{' '}
          <Externa href="https://www2.camara.leg.br/a-camara/presidencia/atribuicoes">art. 17 do Regimento Interno</Externa>, o presidente só vota no
          Plenário em votação secreta ou para desempatar. Quem preside a sessão fica registrado como “Artigo 17”, e contamos esse registro como
          participação. Quando outro deputado preside, a votação sai da conta dele, porque ele não podia votar.
        </P>
        <P>
          Em outras dimensões o cargo pesa. O mesmo artigo só permite que ele apresente proposição como membro da Mesa, e a nota não compensa isso.
        </P>
      </>
    ),
  },
  {
    id: 'presenca',
    pergunta: 'Por que o total de dias de presença é menor que o da página da Câmara?',
    resposta: (
      <P className="!mt-2">
        Contamos os dias com sessão deliberativa do Plenário da Câmara. A página oficial soma também os dias em que só houve sessão conjunta do
        Congresso: 4 em 2025 e 2 em 2026. Outra diferença é que ausência justificada{' '}
        <Link href="/metodologia/#ausencia-justificada" className="ligacao">sai da nossa conta</Link>.
      </P>
    ),
  },
  {
    id: 'cota',
    pergunta: 'Por que a cota parlamentar vai só até certo mês?',
    resposta: (
      <P className="!mt-2">
        O deputado tem 90 dias para apresentar cada documento de despesa. Antes disso, o gasto do mês ainda pode crescer. Por isso só entram os meses
        com o prazo vencido: numa coleta de 24/12/2026, a conta vai até agosto de 2026.
      </P>
    ),
  },
  {
    id: 'atualizacao',
    pergunta: 'Com que frequência a nota muda?',
    resposta: (
      <P className="!mt-2">
        Coletamos os dados e recalculamos o ranking uma vez por semana. A data dos dados acompanha a nota.
      </P>
    ),
  },
  {
    id: 'correcao',
    pergunta: 'Achei um número errado. Como peço correção?',
    resposta: (
      <P className="!mt-2">
        Escreva para{' '}
        <a href={`mailto:${EMAIL}`} className="ligacao break-all">
          {EMAIL}
        </a>{' '}
        com o nome do deputado, o valor que o site mostra e o link da fonte oficial. A página de{' '}
        <Link href="/contato/#correcoes" className="ligacao">contato</Link> tem um roteiro pronto.
      </P>
    ),
  },
  {
    id: 'quem-paga',
    pergunta: 'Quem paga o projeto?',
    resposta: (
      <P className="!mt-2">
        O próprio projeto cobre os custos e aceita contribuições voluntárias em bitcoin. Não há patrocinador nem publicidade, e quem contribui
        não interfere na nota nem na ordem do ranking. Veja <Link href="/apoie/" className="ligacao">como apoiar</Link> e a{' '}
        <Link href="/transparencia/" className="ligacao">transparência financeira</Link>.
      </P>
    ),
  },
]

export default function SobrePage() {
  return (
    <>
      <FotoFundo foto="plenario-bancadas">
        <h1 className="titulo-pagina">Sobre o projeto</h1>
        <p className="abertura mt-3 max-w-texto">
          O {NOME} conta a atividade registrada de cada deputado federal, com os dados abertos da Câmara, e publica a conta inteira.
        </p>
      </FotoFundo>

      <div className="grid gap-x-10 gap-y-8 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <h2 className="titulo-secao">O que é</h2>
          <P>
            A Câmara publica quem apresentou cada proposta, quem votou, quem esteve na sessão e quanto cada gabinete gastou da cota parlamentar. São
            muitos arquivos, difíceis de comparar um a um. Nós reunimos esses registros numa página por deputado.
          </P>
          <P>
            Os registros também formam uma nota de 0 a 100, o {INDICE_NOME} ({INDICE}). Ela junta cinco medidas: produtividade, efetividade,
            participação, fiscalização e uso da cota.
          </P>
        </div>

        <div className="lg:col-span-5">
          <h2 className="titulo-bloco">Fonte</h2>
          <p className="corpo mt-2">
            <Externa href="https://dadosabertos.camara.leg.br">Dados Abertos da Câmara dos Deputados</Externa> e outros serviços oficiais da Casa.
          </p>
          <h2 className="titulo-bloco mt-6">Atualização</h2>
          <p className="corpo mt-2">Uma vez por semana. A data dos dados acompanha a nota.</p>
          <h2 className="titulo-bloco mt-6">Contato</h2>
          <p className="corpo mt-2">
            <a href={`mailto:${EMAIL}`} className="ligacao break-all">
              {EMAIL}
            </a>
          </p>
        </div>
      </div>

      <Secao id="por-que" titulo="Por que existe">
        <P>
          Boa parte do mandato deixa registro oficial, mas o eleitor precisa abrir várias páginas para saber o que o deputado dele fez. O site põe esses
          números lado a lado e aplica a mesma regra a todos.
        </P>
        <P>
          A nota ajuda a comparar e tem limite. Ela descreve atividade registrada, sem avaliar o mérito do que foi proposto ou votado. O que fica de fora
          está em <Link href="/metodologia/#fora" className="ligacao">Como é calculado</Link>.
        </P>
      </Secao>

      <Secao id="independencia" titulo="Independência">
        <P>
          O projeto não tem vínculo com a Câmara dos Deputados, partido, mandato, campanha ou governo. A nota não faz juízo moral, ideológico ou
          eleitoral: o conteúdo de um voto ou de uma proposta não soma nem tira pontos.
        </P>
        <P>
          Escolher o que contar e com que peso também é uma escolha. As nossas estão escritas na{' '}
          <Link href="/metodologia/" className="ligacao">metodologia</Link>, com o motivo de cada uma, para quem quiser discordar.
        </P>
        <P>
          O projeto aceita <Link href="/apoie/" className="ligacao">apoio voluntário</Link>. Nenhuma contribuição dá direito de interferir na metodologia, na
          nota ou no que o site publica.
        </P>
      </Secao>

      <Secao id="mantenedor" titulo="Quem mantém">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/observatorio-dos-poderes/assinatura-horizontal.svg" alt="Observatório dos Poderes" width={172} height={48} loading="lazy" className="mt-6 h-12 w-auto" />
        <P>
          O {NOME} é um projeto do Observatório dos Poderes, que reúne projetos independentes de acompanhamento dos Poderes da República com dados
          públicos.
        </P>
        <P>
          O Observatório dos Poderes não é órgão público e também não tem vínculo com a Câmara dos Deputados, o Senado Federal, partidos, mandatos,
          campanhas ou governos.
        </P>
      </Secao>

      <Secao id="senado" titulo="Relação com o Observatório do Senado">
        <P>
          Os dois são projetos do Observatório dos Poderes. O código deste site deriva do código do <Externa href={SITE_SENADO}>Observatório do Senado</Externa> e segue a mesma licença, a MIT.
        </P>
        <P>
          As contas são diferentes. O índice do Senado tem seis dimensões e o da Câmara, cinco: os discursos saíram da nota, a relatoria passou para
          produtividade, e a cota é comparada com o limite de cada estado. A nota de um deputado não se compara com a de um senador.
        </P>
      </Secao>

      <Secao id="conferir" titulo="Como conferir">
        <P>
          Dá para verificar um número na página do deputado, comparar a planilha com as bases da Câmara ou refazer o cálculo com o código publicado.
        </P>
        <ul className="mt-5 max-w-[68ch] border-t border-linha">
          {CONFERIR.map(([href, nome, descricao]) => (
            <li key={href} className="border-b border-linha">
              <Link href={href} className="flex min-h-11 flex-col gap-0.5 py-3 sm:flex-row sm:items-baseline sm:gap-4">
                <span className="ligacao w-48 shrink-0 font-semibold">{nome}</span>
                <span className="text-tinta-2">{descricao}</span>
              </Link>
            </li>
          ))}
        </ul>
      </Secao>

      <Secao id="perguntas" titulo="Perguntas frequentes">
        {PERGUNTAS.map((p) => (
          <section key={p.id} id={p.id} className="mt-8 scroll-mt-6">
            <h3 className="titulo-bloco">{p.pergunta}</h3>
            {p.resposta}
          </section>
        ))}
      </Secao>
    </>
  )
}
