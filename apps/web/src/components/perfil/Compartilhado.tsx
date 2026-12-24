'use client'

import { useState, type ReactNode } from 'react'
import { dataDoInstante, inteiro } from '@/lib/formato'
import type { Lista } from '@/lib/types'
import Paginacao from './Paginacao'
import { useCarga, type EstadoCarga } from './useCarga'
import { Campo, Estado } from '@/components/ui'
import { anosDaLegislatura } from '@/lib/anos'
import { useLegislatura } from '@/lib/legislatura-contexto'

/** Seletor de ano com os anos da legislatura (`anos.ts`). `todos` acrescenta a opção "Todos os anos". */
export function SeletorAno({ valor, aoMudar, todos = false, className = '' }: { valor: number | undefined; aoMudar: (a: number | undefined) => void; todos?: boolean; className?: string }) {
  const { anos } = useLegislatura()
  return (
    <Campo rotulo="Ano" controle="select" className={className} value={valor ?? ''} onChange={(e: { target: { value: string } }) => aoMudar(e.target.value ? Number(e.target.value) : undefined)}>
      {todos && <option value="">Todos os anos</option>}
      {anosDaLegislatura(anos).map((a) => (
        <option key={a} value={a}>
          {a}
        </option>
      ))}
    </Campo>
  )
}

/** Carregando, falha com nova tentativa ou o conteúdo. `vazio` aparece quando a resposta veio 200 e sem itens. */
export function Carga({ estado, carregando, falha, aoTentar, vazio, mostrarVazio, children }: { estado: EstadoCarga; carregando: string; falha: string; aoTentar: () => void; vazio?: ReactNode; mostrarVazio?: boolean; children: ReactNode }) {
  if (estado === 'carregando') return <Estado tipo="carregando" texto={carregando} altura={160} />
  if (estado === 'falhou') return <Estado tipo="falhou" texto={falha} aoTentar={aoTentar} altura={160} />
  if (mostrarVazio) return <Estado tipo="vazio" motivo={vazio} altura={96} />
  return <>{children}</>
}

/** `rotulo` diz ao leitor de tela qual é o item, quando o texto visível se repete na lista. */
export const Ligacao = ({ href, rotulo, children }: { href: string; rotulo?: string; children: ReactNode }) => (
  <a href={href} aria-label={rotulo} target="_blank" rel="noopener noreferrer" className="ligacao">
    {children}
  </a>
)

/** "12 proposições" e a origem: endereço da fonte oficial e quando foi coletada. */
export function Fonte({ fonte, coletadoEm }: { fonte: string; coletadoEm: string | null }) {
  return (
    <p className="apoio mt-4 break-words text-tinta-3">
      Fonte: <Ligacao href={fonte}>Dados Abertos da Câmara</Ligacao>
      {coletadoEm ? `, coletados em ${dataDoInstante(coletadoEm)}` : ''}.
    </p>
  )
}

/** Lista paginada do perfil: total, itens, paginação e fonte, com os três estados. */
export function ListaPaginada<T>({ buscar, chave, nome, plural, vazio, item }: { buscar: (pagina: number) => Promise<Lista<T>>; chave: string; nome: string; plural: string; vazio: string; item: (i: T) => ReactNode }) {
  const [pedido, setPedido] = useState({ chave, pagina: 1 })
  // Filtro novo volta à primeira página.
  const pagina = pedido.chave === chave ? pedido.pagina : 1
  const { estado, dados, tentar } = useCarga(() => buscar(pagina), `${chave}|${pagina}`)
  return (
    <Carga estado={estado} carregando={`Buscando ${plural}`} falha={`Não foi possível carregar ${plural}.`} aoTentar={tentar} mostrarVazio={!!dados && dados.total === 0} vazio={vazio}>
      {dados && (
        <>
          <p className="apoio mt-4 text-tinta-2">
            {inteiro(dados.total)} {dados.total === 1 ? nome : plural}
          </p>
          <ul className="mt-2 border-t border-tinta">
            {dados.data.map((d, i) => (
              <li key={i} className="border-b border-linha py-3">
                {item(d)}
              </li>
            ))}
          </ul>
          <Paginacao pagina={dados.pagina} porPagina={dados.porPagina} total={dados.total} aoMudar={(p) => setPedido({ chave, pagina: p })} />
          <Fonte fonte={dados.fonte} coletadoEm={dados.coletadoEm} />
        </>
      )}
    </Carga>
  )
}

/** Pares rótulo e valor, um por linha. */
export const Contagens = ({ itens }: { itens: [string, ReactNode][] }) => (
  <dl className="mt-2 border-t border-tinta">
    {itens.map(([rotulo, valor]) => (
      <div key={rotulo} className="flex items-baseline justify-between gap-4 border-b border-linha py-2">
        <dt className="tabela min-w-0">{rotulo}</dt>
        <dd className="num tabela shrink-0 font-semibold">{valor}</dd>
      </div>
    ))}
  </dl>
)
