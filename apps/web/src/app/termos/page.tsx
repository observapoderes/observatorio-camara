import type { Metadata } from 'next'
import Link from 'next/link'
import { P, Secao } from '@/components/texto'
import { EMAIL, INDICE, INDICE_NOME, NOME } from '@/lib/config'
import { redes } from '@/lib/meta'

const TITULO = `Termos de uso | ${NOME}`
const DESCRICAO = `O que o ${INDICE} mede, como usar e citar o conteúdo, como pedir correção e os limites de responsabilidade do projeto.`

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: '/termos/' },
  ...redes(TITULO, DESCRICAO, '/termos/', 'website'),
}

export default function TermosPage() {
  return (
    <>
      <h1 className="titulo-pagina">Termos de uso</h1>
      <p className="abertura mt-3 max-w-texto">
        Você pode usar, citar e republicar o conteúdo do {NOME}, com atribuição. Aqui estão as condições e os limites.
      </p>

      <Secao id="natureza" titulo="O que a nota é">
        <P>
          O {INDICE_NOME} ({INDICE}) compara a atividade dos deputados federais registrada em dados oficiais. Um programa faz a conta a partir de fontes
          públicas da Câmara, com regras descritas na <Link href="/metodologia/" className="ligacao">metodologia</Link>.
        </P>
        <P>
          A nota não é medida oficial. Ela não julga mérito político, qualidade moral, ideologia, honestidade ou intenção, e não é recomendação de
          voto.
        </P>
      </Secao>

      <Secao id="independencia" titulo="Independência">
        <P>
          O projeto não tem vínculo com a Câmara dos Deputados, partidos, mandatos, campanhas eleitorais ou grupos de interesse.
        </P>
        <P>
          Contribuição financeira não dá direito de interferir na metodologia, nas notas nem no conteúdo. A regra completa está em{' '}
          <Link href="/apoie/#politica" className="ligacao">Política de contribuições</Link>.
        </P>
      </Secao>

      <Secao id="uso" titulo="Uso do conteúdo">
        <P>
          Os textos, as notas e a planilha podem ser usados, citados e republicados para fins jornalísticos, acadêmicos, cívicos e educacionais, com
          atribuição ao {NOME}. A página <Link href="/dados/#citar" className="ligacao">Dados</Link> traz um modelo de citação.
        </P>
        <P>
          Ao citar uma nota, informe a data dos dados e a versão da metodologia. O ranking é recalculado toda semana, e o número pode mudar.
        </P>
        <P>
          O código segue a licença MIT e está na página <Link href="/codigo/" className="ligacao">Código</Link>. Cada foto tem autor e licença próprios,
          listados em <Link href="/creditos/" className="ligacao">Créditos das fotos</Link>.
        </P>
        <P>
          A marca do {NOME} (símbolo e assinaturas) fica fora dessa permissão. As condições de uso e a forma de pedir autorização estão em{' '}
          <Link href="/marca/#uso" className="ligacao">Identidade visual</Link>.
        </P>
      </Secao>

      <Secao id="correcoes" titulo="Correções">
        <P>
          Se um número não bate com a fonte oficial, veja <Link href="/contato/#correcoes" className="ligacao">como contestar um dado</Link> ou escreva
          para{' '}
          <a href={`mailto:${EMAIL}`} className="ligacao break-all">
            {EMAIL}
          </a>
          .
        </P>
      </Secao>

      <Secao id="responsabilidade" titulo="Limites de responsabilidade">
        <P>
          O programa verifica se a coleta está completa antes de calcular. Mesmo assim, a fonte pode ter erro, atraso ou mudança sem aviso, e o site pode
          ficar fora do ar. O projeto não se
          responsabiliza por decisões tomadas só com base nas informações publicadas aqui.
        </P>
      </Secao>
    </>
  )
}
