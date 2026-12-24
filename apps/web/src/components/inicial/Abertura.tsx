import Link from 'next/link'
import { dataCurta } from '@/lib/formato'
import FotoFundo from '@/components/FotoFundo'
import { SeletorUf, estiloBotao } from '@/components/ui'
import { useLegislatura } from '@/lib/legislatura-contexto'

/**
 * Abertura da página inicial: título, o que é a nota, escolha do estado e independência.
 * O HTML estático já traz tudo isso; a data do ranking entra depois dos dados, no fim da linha, sem empurrar o resto.
 */
export default function Abertura({ uf, aoEscolher, dadosAte }: { uf: string; aoEscolher: (uf: string) => void; dadosAte: string | null }) {
  // Sem nota (fase de registros) a abertura não promete nota nem ranking.
  const semNota = !useLegislatura().publicaNota
  return (
    <FotoFundo foto="plenario-camara" prioridade>
      <h1 className="titulo-pagina">Como andam os deputados do seu estado</h1>
      <p className="abertura mt-3 max-w-texto">
        {semNota
          ? 'Proposições, votações, comissões, fiscalização e gastos de cada deputado, tirados dos dados abertos da Câmara.'
          : 'Nota de 0 a 100 calculada com proposições, presença, fiscalização e uso da cota registrados pela Câmara.'}
      </p>
      <p className="apoio mt-2 min-h-[18px]">
        <Link href="/metodologia/" prefetch={false} className="text-papel underline underline-offset-4">
          Como a nota é calculada
        </Link>
        <span> · </span>
        <a href="#todos" className="text-papel underline underline-offset-4">
          Buscar pelo nome
        </a>
        {dadosAte && <span> · Dados até {dataCurta(dadosAte)}</span>}
      </p>
      <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-end">
        <SeletorUf valor={uf} aoMudar={aoEscolher} rotulo="Seu estado" vazio="Escolha um estado" className="w-full sm:w-[320px]" />
        {uf ? (
          <a href="#estado" className={estiloBotao('secundario', 'w-full sm:w-auto')}>
            Ver a bancada
          </a>
        ) : (
          <button type="button" disabled className={estiloBotao('secundario', 'w-full sm:w-auto')}>
            Ver a bancada
          </button>
        )}
      </div>
    </FotoFundo>
  )
}
