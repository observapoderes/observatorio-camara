import Link from 'next/link'
import { FAIXAS } from '@/lib/faixas'
import { corDaFaixa } from '@/components/ui'
import { DIMENSOES } from '@/lib/dimensoes'

/** Como ler a nota: três frases e as cinco faixas em uma linha. As faixas descrevem a posição frente à média e não julgam mérito. */
export default function ComoLer() {
  return (
    <section className="secao" aria-labelledby="como-ler">
      <h2 id="como-ler" className="titulo-secao">
        Como ler a nota
      </h2>
      <div className="mt-3 max-w-texto space-y-3 corpo">
        <p>A nota vai de 0 a 100 e junta {DIMENSOES.length} dimensões da atividade registrada: {DIMENSOES.map((d) => `${d.nome.toLowerCase()} (${d.peso}%)`).join(', ')}.</p>
        <p>Ela mede o que ficou registrado nas bases da Câmara, não a qualidade nem o mérito do mandato, e não é uma medida oficial.</p>
      </div>
      <ol className="mt-6 grid grid-cols-1 gap-x-4 gap-y-3 sm:grid-cols-5" aria-label="Faixas da nota">
        {FAIXAS.map((f) => (
            <li key={f.passo} className="flex items-center gap-3 sm:block">
              <span aria-hidden="true" className="block h-3 w-16 shrink-0 sm:w-full" style={{ background: corDaFaixa(f.de) }} />
              <span className="block sm:mt-2">
                <span className="block text-[15px] font-semibold leading-5">{f.nome}</span>
                <span className="apoio block text-tinta-2">{f.intervalo}</span>
              </span>
            </li>
          ))}
      </ol>
      <p className="apoio mt-4 max-w-texto text-tinta-2">
        As faixas comparam cada nota com a média do grupo e não dizem se o trabalho foi bom ou ruim.{' '}
        <Link href="/metodologia/" prefetch={false} className="ligacao">
          Ver como a nota é calculada
        </Link>
        .
      </p>
    </section>
  )
}
