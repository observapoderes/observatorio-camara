import type { Metadata } from 'next'
import { redes } from '@/lib/meta'
import FotoFundo from '@/components/FotoFundo'
import { Externa, P, Secao } from '@/components/texto'
import { NOME } from '@/lib/config'
import { dataCurta } from '@/lib/formato'
import { FOTOS, credito, type Foto, type NomeFoto } from '@/lib/fotos'

const TITULO = `Créditos das fotos | ${NOME}`
const DESCRICAO = 'Autor, data, endereço original e licença de cada foto de abertura, e a origem das fotos dos deputados.'

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: '/creditos/' },
  ...redes(TITULO, DESCRICAO, '/creditos/'),
}

export default function CreditosPage() {
  const fotos = Object.entries(FOTOS) as [NomeFoto, Foto][]
  return (
    <>
      <FotoFundo foto="congresso-cupulas">
        <h1 className="titulo-pagina">Créditos das fotos</h1>
        <p className="abertura mt-3 max-w-texto">
          Autor, origem e licença de cada foto de abertura, e de onde vêm as fotos dos deputados.
        </p>
      </FotoFundo>

      <Secao id="aberturas" titulo="Fotos de abertura" className="!mt-0">
        <P>
          Cada foto tem a própria licença Creative Commons, indicada abaixo. Alteramos todas: recortamos, reduzimos e escurecemos, para dar leitura ao
          texto. As versões alteradas das fotos CC BY-SA seguem a mesma licença. O uso não significa apoio dos fotógrafos nem dos órgãos citados a
          este projeto.
        </P>
      </Secao>

      <ul className="mt-6 border-t border-linha">
        {fotos.map(([nome, f]) => (
          <li key={nome} id={nome} className="flex scroll-mt-6 items-center gap-4 border-b border-linha py-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/fotos/${nome}-640.webp`}
              alt={f.descricao}
              width={f.largura}
              height={f.altura}
              loading="lazy"
              className="h-14 w-[84px] shrink-0 object-cover"
              style={{ objectPosition: f.foco }}
            />
            <p className="apoio">
              <a className="ligacao" href={f.origem} target="_blank" rel="noopener noreferrer">
                {f.titulo}
              </a>
              . Foto: {credito(f)}, {dataCurta(f.data)},{' '}
              <a className="ligacao" href={f.licenca.url} rel="license noopener noreferrer" target="_blank">
                {f.licenca.nome}
              </a>
              . Imagem alterada (recorte, redução e escurecimento).
            </p>
          </li>
        ))}
      </ul>

      <Secao id="deputados" titulo="Fotos dos deputados">
        <P>
          As fotos de rosto são as oficiais, carregadas direto do site da Câmara dos Deputados. A fonte que usamos não informa o fotógrafo. Nesse caso a
          Câmara <Externa href="https://www2.camara.leg.br/comunicacao/assessoria-de-imprensa/guia-para-jornalistas/noticias-e-fotografias">pede o crédito</Externa>{' '}
          “Arquivo/Câmara dos Deputados”.
        </P>
        <P>Crédito: Arquivo/Câmara dos Deputados.</P>
        <P>Usamos cada foto só para identificar a pessoa. A tela mostra um recorte redondo da imagem original.</P>
      </Secao>
    </>
  )
}
