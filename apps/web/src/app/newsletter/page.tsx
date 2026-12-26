import type { Metadata } from 'next'
import Link from 'next/link'
import NewsletterForm from '@/components/NewsletterForm'
import { P, Secao } from '@/components/texto'
import { EMAIL, INDICE, NOME } from '@/lib/config'
import { redes } from '@/lib/meta'
import { CAMINHO_NEWSLETTER } from '@/lib/newsletter'

const TITULO = `Newsletter | ${NOME}`
const DESCRICAO =
  'Uma edição por mês e avisos ocasionais, por e-mail, com o que mudou no ranking dos deputados e na atividade da Câmara dos Deputados. Inscrição com confirmação e cancelamento a qualquer momento.'

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: CAMINHO_NEWSLETTER },
  ...redes(TITULO, DESCRICAO, CAMINHO_NEWSLETTER),
}

export default function NewsletterPage() {
  return (
    <>
      <h1 className="titulo-pagina">Uma newsletter por mês</h1>
      <p className="abertura mt-3 max-w-texto">
        O que mudou no ranking dos deputados e na atividade registrada na Câmara dos Deputados, por e-mail.
      </p>

      <section aria-labelledby="inscrever">
        <h2 id="inscrever" className="sr-only">
          Inscrição
        </h2>
        <NewsletterForm />
      </section>

      <Secao id="conteudo" titulo="O que chega">
        <P>
          Uma edição por mês e avisos ocasionais. A edição trata do mês anterior: o que mudou no ranking dos deputados e na atividade registrada na
          Câmara dos Deputados. Os números vêm dos mesmos
          dados abertos do site, e o {INDICE} continua sendo uma medida do projeto, não oficial.
        </P>
      </Secao>

      <Secao id="inscricao" titulo="Como a inscrição funciona">
        <ol className="corpo texto-medida mt-3 list-decimal space-y-1.5 pl-5">
          <li>Você informa o e-mail e envia o formulário.</li>
          <li>Enviamos uma mensagem de confirmação. A inscrição ainda não vale.</li>
          <li>Você abre a mensagem, clica no link e, na página que abrir, clica no botão de confirmar. É esse clique que ativa a inscrição.</li>
        </ol>
        <P>
          Se você não confirmar em 7 dias, o link vence e o pedido fica sem efeito. Pedidos de inscrição que ninguém confirmou são apagados depois de 30
          dias.
        </P>
      </Secao>

      <Secao id="cancelar" titulo="Como cancelar">
        <P>
          Toda edição termina com o link <strong>Cancelar inscrição</strong>. Ele abre uma página com um botão de confirmação, e basta um clique. Os
          programas de e-mail que mostram o botão de cancelamento no topo da mensagem também funcionam.
        </P>
        <P>
          Para pedir que o seu e-mail seja apagado da lista, escreva para{' '}
          <a href={`mailto:${EMAIL}`} className="ligacao break-words">
            {EMAIL}
          </a>
          . Veja o que fica guardado na{' '}
          <Link href="/privacidade/#visitante" prefetch={false} className="ligacao">
            política de privacidade
          </Link>
          .
        </P>
        <p className="ressalva texto-medida mt-6">
          Não usamos a lista para fim partidário ou eleitoral e não a compartilhamos. O envio é feito pelo Resend, serviço de envio de e-mail, que recebe
          só o endereço e a mensagem.
        </p>
      </Secao>
    </>
  )
}
