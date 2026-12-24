'use client'

import { useState } from 'react'
import { Campo, Etiqueta } from '@/components/ui'
import { getProposicoes, getRelatorias } from '@/lib/api'
import { useNumeroDoArquivo } from '@/lib/legislatura-contexto'
import { dataCurta, inteiro } from '@/lib/formato'
import type { ItemProposicao, ItemRelatoria } from '@/lib/types'
import { Ligacao, ListaPaginada } from './Compartilhado'

export const ETAPAS_ROTULO = ['Sem avanço comprovado', 'Parecer favorável ou pronta para o Plenário', 'Aprovada pela Câmara', 'Enviada à sanção', 'Virou norma'] as const

export function AbaProposicoes({ id, tipos }: { id: number; tipos: string[] }) {
  const legislatura = useNumeroDoArquivo()
  const [tipo, setTipo] = useState('')
  const [etapa, setEtapa] = useState('')
  return (
    <div>
      <div className="grid max-w-[560px] gap-4 sm:grid-cols-2">
        <Campo controle="select" rotulo="Tipo" value={tipo} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setTipo(e.target.value)}>
          <option value="">Todos os tipos</option>
          {tipos.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Campo>
        <Campo controle="select" rotulo="Etapa" value={etapa} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => setEtapa(e.target.value)}>
          <option value="">Todas as etapas</option>
          {ETAPAS_ROTULO.map((r, i) => (
            <option key={r} value={i}>
              {r}
            </option>
          ))}
        </Campo>
      </div>
      <ListaPaginada<ItemProposicao>
        chave={`${id}|${tipo}|${etapa}`}
        buscar={(pagina) => getProposicoes(id, { legislatura, pagina, porPagina: 25, tipo, etapa: etapa === '' ? undefined : Number(etapa) })}
        nome="proposição"
        plural="proposições"
        vazio="Nenhuma proposição registrada neste recorte."
        item={(p) => (
          <>
            <p className="tabela">
              <span className="font-semibold">{p.titulo}</span>
              <span className="ml-2 text-tinta-2">{dataCurta(p.data)}</span>
              {!p.primeiroAutor && <Etiqueta className="ml-2">Coautoria</Etiqueta>}
              {p.homenagem && <Etiqueta className="ml-2">Homenagem ou data</Etiqueta>}
            </p>
            <p className="apoio mt-1 line-clamp-3 text-tinta-2">{p.ementa}</p>
            {p.proponentes > 1 && <p className="apoio mt-1 text-tinta-2">{inteiro(p.proponentes)} proponentes</p>}
            <p className="apoio mt-1">Etapa: {p.etapaRotulo}</p>
            {p.evidencia && (
              <p className="apoio mt-1 text-tinta-2">
                Evidência{p.evidencia.data ? ` de ${dataCurta(p.evidencia.data)}` : ''}: {p.evidencia.descricao}
              </p>
            )}
            {p.situacao && <p className="apoio mt-1 text-tinta-2">Situação na Câmara: {p.situacao}</p>}
            <p className="apoio mt-1">
              <Ligacao href={p.url} rotulo={`Ver ${p.titulo} na Câmara`}>Ver na Câmara</Ligacao>
            </p>
          </>
        )}
      />
    </div>
  )
}

export function AbaRelatorias({ id }: { id: number }) {
  const legislatura = useNumeroDoArquivo()
  return (
    <ListaPaginada<ItemRelatoria>
      chave={String(id)}
      buscar={(pagina) => getRelatorias(id, { legislatura, pagina, porPagina: 25 })}
      nome="relatoria"
      plural="relatorias"
      vazio="Nenhuma relatoria registrada."
      item={(r) => (
        <>
          <p className="tabela">
            <span className="font-semibold">{r.titulo}</span>
            <span className="ml-2 text-tinta-2">{dataCurta(r.data)}</span>
            <span className="ml-2 text-tinta-2">
              {inteiro(r.pareceres)} {r.pareceres === 1 ? 'parecer' : 'pareceres'}
            </span>
          </p>
          <p className="apoio mt-1 line-clamp-3 text-tinta-2">{r.ementa}</p>
          <p className="apoio mt-1">
            <Ligacao href={r.url} rotulo={`Ver ${r.titulo} na Câmara`}>Ver na Câmara</Ligacao>
          </p>
        </>
      )}
    />
  )
}
