import type { Metadata } from 'next'
import Link from 'next/link'
import { Externa, Lista, P, Secao } from '@/components/texto'
import { EMAIL, NOME } from '@/lib/config'
import { redes } from '@/lib/meta'

const TITULO = `Política de privacidade | ${NOME}`
const DESCRICAO = `O que o ${NOME} faz com os dados de quem visita o site, de quem escreve e dos deputados, e como pedir acesso ou exclusão.`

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
      'O site não tem cadastro, newsletter, anúncio nem formulário que peça dado pessoal. Os campos de busca e de filtro não pedem dado pessoal: o texto digitado na busca é aplicado no seu navegador, sobre a lista já carregada, e não é enviado à API. Nas listas de deputados, o termo buscado e os filtros escolhidos ficam no endereço da página. O campo da conferência de certificado envia o código digitado à API do projeto para a consulta, e o código não fica guardado. O site não grava cookie próprio e não carrega script de medição de audiência.',
  },
  {
    nome: 'Ao consultar a API',
    texto:
      'As páginas buscam os números na API do projeto. Para limitar os pedidos por minuto, ela conta quantos vieram de cada endereço de rede. Essa contagem fica só na memória do servidor e não é gravada em disco. Quando um pedido falha, a API registra o caminho pedido e o erro, sem o endereço de rede.',
  },
  {
    nome: 'Ao ver a foto de um deputado',
    texto:
      'As fotos de rosto são carregadas direto do site da Câmara dos Deputados. O seu navegador faz esse pedido, e a Câmara recebe o seu endereço de rede, como em qualquer visita ao site dela. O pedido não informa a página em que você estava.',
  },
  {
    nome: 'Ao escrever para o projeto',
    texto:
      'Recebemos o seu e-mail, o nome que você usar e o texto que enviar. Usamos a mensagem para responder e, se for uma contestação, para conferir o dado. A caixa de correio fica em serviço do Google. Não mantemos lista de e-mails de cidadãos.',
  },
]

export default function PrivacidadePage() {
  return (
    <>
      <h1 className="titulo-pagina">Política de privacidade</h1>
      <p className="abertura mt-3 max-w-texto">
        Você consulta o {NOME} sem se identificar. Esta página diz o que acontece com os seus dados em cada situação e de onde vêm os dados dos
        deputados. Texto em vigor desde 25/12/2026.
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
        <P>Não vendemos dados pessoais nem os usamos para fim partidário ou eleitoral.</P>
      </Secao>

      <Secao id="hospedagem" titulo="Hospedagem">
        <P>
          A Cloudflare entrega o site e a API e os protege contra abuso. Para isso, ela processa registros técnicos de cada acesso, como o endereço de
          rede e o navegador, e pode usar cookie de segurança. O processamento pode ocorrer fora do Brasil e segue a{' '}
          <Externa href="https://www.cloudflare.com/privacypolicy/">política de privacidade da Cloudflare</Externa>.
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
          Enviamos uma mensagem por edição do prêmio ao e-mail institucional do gabinete, publicado pela Câmara, só aos primeiros lugares de cada
          categoria. Guardamos o registro desse envio: endereço, data e resultado. O gabinete pode pedir para não receber, respondendo à mensagem ou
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
          <a href={`mailto:${EMAIL}`} className="ligacao break-all">
            {EMAIL}
          </a>
          , o contato do {NOME} para dados pessoais. As mensagens não têm prazo fixado para serem apagadas. Para apagar uma que você mandou, escreva do mesmo endereço que usou.
        </P>
      </Secao>
    </>
  )
}
