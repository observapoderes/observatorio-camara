import type { Metadata } from 'next'
import Link from 'next/link'
import FotoFundo from '@/components/FotoFundo'
import Dado from '@/components/premio/Dado'
import Resultado from '@/components/premio/Resultado'
import { Cod, Externa, Lista, P, Secao } from '@/components/texto'
import { estiloBotao } from '@/components/ui'
import { API_PUBLICA, INDICE, INDICE_NOME, NOME, PRELIMINAR } from '@/lib/config'
import { DIMENSOES } from '@/lib/dimensoes'
import { dataCurta } from '@/lib/formato'
import { MESES_POSICAO_PLENA, rotuloLegislatura } from '@/lib/legislatura'
import { legislaturaCorrenteDoBuild } from '@/lib/legislatura-build'
import { redes } from '@/lib/meta'
import { CAMINHO_PREMIO, CAMINHO_VERIFICAR, TOTAL_CATEGORIAS, dataOficialDoPremio, diaEMes } from '@/lib/premio'

const TITULO = `Prêmio da legislatura | ${NOME}`
const DESCRICAO = `Regras, ressalvas e resultado do Prêmio ${NOME}: ${TOTAL_CATEGORIAS} categorias na ordem do ${INDICE}, com os registros da legislatura até 30 de novembro do último ano.`

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: CAMINHO_PREMIO },
  ...redes(TITULO, DESCRICAO, CAMINHO_PREMIO, 'article'),
}

const DIMENSOES_EM_TEXTO = DIMENSOES.map((d) => d.nome.toLowerCase()).join(', ')

export default async function PremiacaoPage() {
  const leg = await legislaturaCorrenteDoBuild()
  const rotulo = rotuloLegislatura(leg)
  const oficial = dataOficialDoPremio(leg)
  return (
    <>
      <FotoFundo foto="congresso-amanhecer">
        <h1 className="titulo-pagina">Prêmio {NOME}</h1>
        <p className="abertura mt-3 max-w-texto">
          Reconhece a atividade registrada de cada deputado na {rotulo}, na ordem do {INDICE}. Não há inscrição, indicação nem votação.
        </p>
      </FotoFundo>

      <Resultado />

      <Secao id="regras" titulo="Como o prêmio funciona">
        <P>
          O prêmio reconhece a atividade que os dados abertos da Câmara registram durante a legislatura. A ordem é a do {INDICE_NOME} ({INDICE}), o
          mesmo índice das páginas dos deputados.
        </P>
        <dl className="mt-6 max-w-[80ch] border-b border-linha">
          <Dado termo="Data oficial" emLinha>
            30 de novembro do último ano da legislatura. Na {rotulo}, entram os registros de {dataCurta(leg.inicio)} a {dataCurta(oficial)}.
          </Dado>
          <Dado termo="Quem concorre" emLinha>
            Quem tem ao menos {MESES_POSICAO_PLENA} meses de exercício na legislatura até a data oficial. Quem já saiu do exercício concorre do mesmo
            jeito e aparece com a marca {`“Fora do exercício em ${diaEMes(oficial)}”`}.
          </Dado>
          <Dado termo="Categorias" emLinha>
            São {TOTAL_CATEGORIAS}: o Grande Prêmio, com todo o país; 5 regiões; 27 unidades da federação (26 estados e o Distrito Federal); e as 5
            dimensões do índice ({DIMENSOES_EM_TEXTO}).
          </Dado>
          <Dado termo="Ordem" emLinha>
            A do índice: primeiro a nota. No empate, a nota sem o ajuste para mandato curto, depois os meses de exercício e, por fim, o nome.
          </Dado>
          <Dado termo="Dimensões" emLinha>
            Vale a nota da dimensão. No empate, vale a posição geral.
          </Dado>
          <Dado termo="Cota parlamentar" emLinha>
            Na dimensão da cota parlamentar (CEAP), entram os meses cujo prazo de 90 dias para a apresentação de documentos já tinha vencido na data
            oficial.
          </Dado>
          <Dado termo="Acúmulo" emLinha>
            É permitido: o mesmo deputado pode ficar em primeiro em mais de uma categoria.
          </Dado>
          <Dado termo="Certificado" emLinha>
            O certificado é emitido para o primeiro lugar de cada categoria e, no Grande Prêmio, também para o segundo e o terceiro.
            Sai em PDF, com um código que qualquer pessoa confere, e é enviado ao e-mail institucional do gabinete. Quem não tem endereço publicado pela Câmara pode recebê-lo em outro endereço público que divulgue, ou pedir o arquivo pelo{' '}
            <Link href="/contato/" prefetch={false} className="ligacao">
              contato
            </Link>
            . Nas outras categorias, o segundo e o terceiro lugares aparecem para mostrar a ordem.
          </Dado>
        </dl>
      </Secao>

      <Secao id="ressalvas" titulo="O que o prêmio não diz">
        <Lista>
          <li>
            O prêmio mede atividade registrada nos dados abertos. Não mede mérito, qualidade do mandato, honestidade nem posição política, e não é
            recomendação de voto.
          </li>
          <li>
            A metodologia é a versão 1{PRELIMINAR ? ', preliminar. Ela segue em revisão, e uma versão nova pode ordenar os deputados de outro jeito' : ''}.
            Cada resultado fica registrado com a versão usada na apuração.{' '}
            <Link href="/metodologia/" prefetch={false} className="ligacao">
              Ver a metodologia
            </Link>
          </li>
          <li>
            Notas próximas não indicam diferença certa. Por isso a posição aparece sempre com a faixa de posição, o intervalo em que o deputado cai em
            90% das simulações.
          </li>
          <li>
            O {NOME} é uma iniciativa independente, sem vínculo com a Câmara dos Deputados, partidos ou governo. O prêmio não é concedido pela Câmara
            nem em nome dela.
          </li>
          <li>
            Certificado emitido com erro é revogado. A revogação aparece na consulta do código e nesta página, na categoria, com a data e o motivo. O
            resultado publicado não é refeito.{' '}
            <Link href="/contato/#correcoes" prefetch={false} className="ligacao">
              Contestar um dado
            </Link>
          </li>
        </Lista>
      </Secao>

      <Secao id="certificado" titulo="Certificado">
        <P>
          O certificado traz um código no formato <Cod>OC{leg.numero}-XXXXXXXX</Cod> e um QR code que abre a consulta. A consulta diz se o certificado
          é válido ou foi revogado e mostra o SHA-256 do PDF emitido, para comparar com o arquivo recebido.
        </P>
        <Link href={CAMINHO_VERIFICAR} prefetch={false} className={estiloBotao('secundario', 'mt-5')}>
          Conferir um certificado
        </Link>
        <P className="!mt-6">
          O resultado também sai pela API pública, em <Externa href={`${API_PUBLICA}/api/premio`}>/api/premio</Externa>, que responde 404 enquanto ele
          não é divulgado. O SHA-256 da apuração é calculado sobre as categorias e a população dessa resposta.
        </P>
      </Secao>
    </>
  )
}
