import type { Metadata } from 'next'
import Link from 'next/link'
import { Externa, Lista, P, Secao } from '@/components/texto'
import { EMAIL, NOME } from '@/lib/config'
import { redes } from '@/lib/meta'

const TITULO = `Política de privacidade | ${NOME}`
const DESCRICAO = `O que o ${NOME} faz com os dados de quem visita o site, de quem assina a newsletter, de quem escreve e dos deputados, e como pedir acesso ou exclusão.`

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: '/privacidade/' },
  ...redes(TITULO, DESCRICAO, '/privacidade/', 'website'),
}

/** O que passa pelo projeto em cada situação: o nome na esquerda, o texto na direita. */
const SITUACOES: { nome: string; texto: string }[] = [
  {
    nome: 'Ao abrir uma página',
    texto:
      'O site não tem cadastro nem anúncio. O único formulário que pede dado pessoal é o da newsletter, descrito abaixo. Os campos de busca e de filtro não pedem dado pessoal: o texto digitado na busca é aplicado no seu navegador, sobre a lista já carregada, e não é enviado à API. Nas listas de deputados, o termo buscado e os filtros escolhidos ficam no endereço da página. O campo da conferência de certificado envia o código digitado à API do projeto para a consulta, e o código não fica guardado. O site não grava cookie próprio e não carrega script de medição de audiência.',
  },
  {
    nome: 'Ao consultar a API',
    texto:
      'As páginas buscam os números na API do projeto. Para limitar os pedidos por minuto, ela conta quantos vieram de cada endereço de rede. Essa contagem fica só na memória do servidor e não é gravada em disco. Quando um pedido falha, a API registra o caminho pedido e o erro, sem o endereço de rede. O código dos links da newsletter e o e-mail de quem se inscreve não entram nesse registro.',
  },
  {
    nome: 'Ao se inscrever na newsletter',
    texto:
      'Só existe se você se inscrever. Guardamos o endereço de e-mail, a situação da inscrição (aguardando confirmação, ativa ou cancelada), as datas do pedido, do envio da mensagem de confirmação, da confirmação e do cancelamento, e um código individual usado nos links de confirmar e de cancelar. Serve para enviar a newsletter, uma edição por mês e avisos ocasionais, e nada mais. O pedido que ninguém confirma é apagado depois de 30 dias. A inscrição ativa fica até você cancelar. Quem cancela continua na base, marcado como cancelado e sem receber mensagens, até pedir a exclusão. O endereço de rede e o navegador de quem se inscreve não são gravados.',
  },
  {
    nome: 'Ao receber a newsletter',
    texto:
      'Para cada edição ou aviso, guardamos por inscrito se a mensagem saiu, falhou ou ficou sem resposta certa do serviço de envio, quantas tentativas houve e a data. Serve para não mandar a mesma mensagem duas vezes, e é apagado junto com o registro de quem pede a exclusão. As mensagens carregam a imagem da marca a partir do site do projeto: ao exibi-la, o seu programa de e-mail faz um pedido ao site, como ao abrir uma página. O projeto não registra abertura de mensagem nem clique, e os links das mensagens levam direto ao site e à API, sem endereço intermediário.',
  },
  {
    nome: 'Limite de inscrições',
    texto:
      'Para que o formulário não sirva para encher a caixa de terceiros, a API conta os pedidos de inscrição por rede de origem e por e-mail digitado. O que fica guardado é um código embaralhado (HMAC, com chave secreta) da rede e do e-mail, junto com a hora. Sem a chave, não dá para chegar ao endereço de rede nem ao e-mail a partir desse código. O registro com mais de 24 horas é apagado.',
  },
  {
    nome: 'Ao ver a foto de um deputado',
    texto:
      'As fotos de rosto são carregadas direto do site da Câmara dos Deputados. O seu navegador faz esse pedido, e a Câmara recebe o seu endereço de rede, como em qualquer visita ao site dela. O pedido não informa a página em que você estava.',
  },
  {
    nome: 'Ao contribuir em bitcoin',
    texto:
      'O site mostra um endereço público e não pede nome, cadastro nem conexão com a carteira. A transferência é feita no aplicativo que você escolher, e a instituição dele segue as próprias regras de identificação. A rede do bitcoin registra para sempre o endereço de origem, o de destino, o valor e a hora, à vista de qualquer pessoa. Não ligamos essas transações a nomes nem publicamos lista de apoiadores. O link do explorador abre o site mempool.space, que recebe o seu endereço de rede, como em qualquer visita.',
  },
  {
    nome: 'Ao escrever para o projeto',
    texto:
      'Recebemos o seu e-mail, o nome que você usar e o texto que enviar. Usamos a mensagem para responder e, se for uma contestação, para conferir o dado. A caixa de correio fica em serviço do Google. Fora da newsletter, não mantemos lista de e-mails de cidadãos.',
  },
]

export default function PrivacidadePage() {
  return (
    <>
      <h1 className="titulo-pagina">Política de privacidade</h1>
      <p className="abertura mt-3 max-w-texto">
        Você consulta o {NOME} sem se identificar. Esta página diz o que acontece com os seus dados em cada situação e de onde vêm os dados dos
        deputados. Texto em vigor desde 30/12/2026.
      </p>

      <Secao id="visitante" titulo="Dados de quem visita">
        <ul className="mt-3 border-t border-linha">
          {SITUACOES.map((s) => (
            <li key={s.nome} className="grid gap-x-8 gap-y-1 border-b border-linha py-4 md:grid-cols-[14rem_minmax(0,1fr)]">
              <h3 className="titulo-bloco">{s.nome}</h3>
              <p className="corpo texto-medida">{s.texto}</p>
            </li>
          ))}
        </ul>
        <P>
          Não vendemos dados pessoais, não cedemos a lista de inscritos da newsletter e não usamos esses dados para fim partidário ou eleitoral.
        </P>
      </Secao>

      <Secao id="hospedagem" titulo="Hospedagem e envio de e-mail">
        <P>
          A Cloudflare entrega o site e a API e os protege contra abuso. Para isso, ela processa registros técnicos de cada acesso, como o endereço de
          rede e o navegador, e pode usar cookie de segurança. O processamento pode ocorrer fora do Brasil e segue a{' '}
          <Externa href="https://www.cloudflare.com/privacypolicy/">política de privacidade da Cloudflare</Externa>.
        </P>
        <P>
          O Resend, serviço de envio de e-mail, recebe o endereço de quem se inscreve na newsletter e o conteúdo de cada mensagem, para entregá-la. Ele
          mantém os próprios registros de entrega. O processamento pode ocorrer fora do Brasil e segue a{' '}
          <Externa href="https://resend.com/legal/privacy-policy">política de privacidade do Resend</Externa>.
        </P>
      </Secao>

      <Secao id="deputados" titulo="Dados dos deputados">
        <P>
          O site mostra registros do exercício do mandato, como votos, propostas, presença e gastos da cota, e dados do cadastro público da Câmara, como
          nome civil, naturalidade e escolaridade. Tudo foi publicado antes por órgão oficial.
        </P>
        <Lista>
          <li>
            Não guardamos nem mostramos CPF de deputado, de fornecedor ou de pessoa citada em ementa. Onde a Câmara publica o número, o texto daqui
            traz “[CPF retirado]”.
          </li>
          <li>
            Não mostramos motivo de licença nem de ausência. O motivo da ausência justificada, que pode ser de saúde, é descartado antes de o arquivo
            ser guardado.
          </li>
        </Lista>
        <P>
          Do prêmio, enviamos só os certificados, ao e-mail institucional do gabinete, publicado pela Câmara: uma mensagem por edição aos primeiros
          lugares de cada categoria e outra ao segundo e ao terceiro lugares do Grande Prêmio. Quando a Câmara não publica o endereço, usamos o que a própria pessoa premiada, ou o órgão em que ela atua, divulga na internet. Guardamos o registro do envio: endereço, data e resultado. O gabinete pode pedir para não receber, respondendo à mensagem ou
          pelo <Link href="/contato/" className="ligacao">contato</Link>.
        </P>
        <P>
          Para corrigir um dado, veja <Link href="/contato/#correcoes" className="ligacao">como contestar</Link>.
        </P>
      </Secao>

      <Secao id="direitos" titulo="Seus direitos">
        <P>
          Pela Lei Geral de Proteção de Dados (Lei nº 13.709/2018), você pode perguntar se temos dados seus e pedir acesso, correção ou exclusão.
          Escreva para{' '}
          <a href={`mailto:${EMAIL}`} className="ligacao break-words">
            {EMAIL}
          </a>
          , o contato do {NOME} para dados pessoais. As mensagens não têm prazo fixado para serem apagadas. Para apagar uma que você mandou, escreva do mesmo endereço que usou.
        </P>
        <P>
          Tratamos o e-mail da newsletter com o seu consentimento, dado ao pedir a inscrição e confirmado pelo link enviado ao endereço. Você pode
          retirá-lo a qualquer momento, cancelando a inscrição.
        </P>
        <P>
          <strong>Cancelar a newsletter:</strong> use o link <em>Cancelar inscrição</em> no fim de qualquer edição, ou o da mensagem de boas-vindas, e
          clique no botão da página que abrir. Você deixa de receber as edições seguintes.
        </P>
        <P>
          <strong>Apagar o seu e-mail da lista:</strong> escreva para{' '}
          <a href={`mailto:${EMAIL}`} className="ligacao break-words">
            {EMAIL}
          </a>{' '}
          a partir do endereço que quer apagar. Removemos o registro da base. As cópias de segurança do banco da newsletter ficam só no servidor do
          projeto e duram até 14 dias: depois desse prazo, o endereço apagado não está mais em cópia alguma.
        </P>
      </Secao>
    </>
  )
}
