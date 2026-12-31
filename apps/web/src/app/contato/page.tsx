import type { Metadata } from 'next'
import { redes } from '@/lib/meta'
import Link from 'next/link'
import FotoFundo from '@/components/FotoFundo'
import { estiloBotao } from '@/components/ui'
import { Cod, Externa, Lista, P, Secao } from '@/components/texto'
import { EMAIL, INSTAGRAM, NOME } from '@/lib/config'

const TITULO = `Contato e correção de dados | ${NOME}`
const DESCRICAO = `O e-mail do ${NOME} para dúvida, correção de dado e imprensa, e o que informar para a correção ser conferida.`

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: '/contato/' },
  ...redes(TITULO, DESCRICAO, '/contato/', 'website'),
}

const MODELO = [
  'Deputado (nome e endereço da página):',
  'Dado contestado (nome do número e valor mostrado):',
  'Data dos dados (mostrada na página):',
  'O que está certo, segundo a fonte oficial:',
  'Link da fonte oficial:',
].join('\n')

const MAILTO = `mailto:${EMAIL}?subject=${encodeURIComponent('Contestar um dado')}&body=${encodeURIComponent(MODELO)}`

export default function ContatoPage() {
  return (
    <>
      <FotoFundo foto="congresso-cupulas">
        <h1 className="titulo-pagina">Contato</h1>
        <p className="abertura mt-3 max-w-texto">
          Um endereço só, para dúvida, correção e imprensa:{' '}
          <a href={`mailto:${EMAIL}`} className="break-all text-papel underline underline-offset-4">
            {EMAIL}
          </a>
        </p>
      </FotoFundo>

      <Secao id="correcoes" titulo="Contestar um dado" className="!mt-0">
        <P>
          Os números do site vêm dos dados abertos da Câmara ou são calculados a partir deles. Se um valor não bate com a fonte oficial, mande:
        </P>
        <Lista>
          <li>o nome do deputado e o endereço da página dele;</li>
          <li>o dado contestado, com o valor que o site mostra;</li>
          <li>a data dos dados, que a página informa;</li>
          <li>o valor que você considera certo e o link da fonte oficial onde ele aparece.</li>
        </Lista>
        <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-3">
          <a href={MAILTO} className={estiloBotao('principal', 'inline-flex items-center')}>
            Escrever a contestação
          </a>
          <p className="corpo">
            Ou copie o endereço: <Cod>{EMAIL}</Cod>
          </p>
        </div>
        <P>O botão abre o seu programa de e-mail com o assunto e um roteiro para preencher.</P>

        <h3 className="titulo-bloco mt-8">O que acontece depois</h3>
        <P className="!mt-2">
          Comparamos o valor com a fonte oficial e com as regras da <Link href="/metodologia/" className="ligacao">metodologia</Link>. Não há prazo
          fixo de resposta.
        </P>
        <P>
          Quando o erro é nosso, corrigimos o cálculo e registramos a mudança no{' '}
          <Link href="/metodologia/historico/" className="ligacao">histórico de correções</Link>. Quando o valor está errado na própria fonte, o site continua mostrando o que a Câmara publica, e
          o pedido de correção precisa ir a ela.
        </P>
        <P>
          Diferença de poucos dias na presença ou de meses recentes na cota costuma ter explicação na regra. Veja antes as{' '}
          <Link href="/sobre/#perguntas" className="ligacao">perguntas frequentes</Link>.
        </P>
      </Secao>

      <Secao id="outros" titulo="Dúvida e imprensa">
        <P>
          Para dúvida sobre o cálculo, pedido de jornalista, uso da marca, <Link href="/apoie/" className="ligacao">apoio ao projeto</Link>, problema no site ou assunto de dados pessoais, escreva para{' '}
          <a href={`mailto:${EMAIL}`} className="ligacao break-all">
            {EMAIL}
          </a>
          . Diga no assunto do que se trata. Se for imprensa, informe o veículo e o prazo.
        </P>
        <p className="ressalva texto-medida mt-6">
          O endereço é do projeto. O {NOME} é independente e não tem vínculo com a Câmara dos Deputados. Para falar com um deputado, use o contato do
          gabinete, na página dele.
        </p>
      </Secao>

      <Secao id="redes" titulo="Redes sociais">
        <P>
          No Instagram, o Observatório publica em <Externa href={INSTAGRAM.url}>{INSTAGRAM.nome}</Externa>. Para contestar um dado, use o e-mail,
          que recebe o link da fonte.
        </P>
      </Secao>
    </>
  )
}
