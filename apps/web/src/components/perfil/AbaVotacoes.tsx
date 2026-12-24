'use client'

import { useState } from 'react'
import { Voto } from '@/components/ui'
import { getVotacoes } from '@/lib/api'
import { anoInicial } from '@/lib/anos'
import { useLegislatura, useNumeroDoArquivo } from '@/lib/legislatura-contexto'
import { dataCurta, inteiro } from '@/lib/formato'
import Paginacao from './Paginacao'
import { Carga, Contagens, Fonte, Ligacao, SeletorAno } from './Compartilhado'
import { useCarga } from './useCarga'

export default function AbaVotacoes({ id }: { id: number }) {
  const { anos } = useLegislatura()
  const legislatura = useNumeroDoArquivo()
  const [ano, setAno] = useState(() => anoInicial(anos))
  const [pagina, setPagina] = useState(1)
  const { estado, dados, tentar } = useCarga(() => getVotacoes(id, { ano, pagina, porPagina: 25, legislatura }), `${id}|${ano}|${pagina}`)

  return (
    <div>
      <SeletorAno valor={ano} aoMudar={(a) => { setAno(a ?? anoInicial(anos)); setPagina(1) }} className="max-w-[160px]" />
      <Carga estado={estado} carregando={`Buscando as votações de ${ano}`} falha={`Não foi possível carregar as votações de ${ano}.`} aoTentar={tentar} mostrarVazio={!!dados && dados.total === 0} vazio={`Nenhuma votação nominal registrada em ${ano}.`}>
        {dados && (
          <>
            <div className="mt-6 max-w-[480px]">
              <h3 className="titulo-bloco">Como votou em {ano}</h3>
              <Contagens itens={Object.entries(dados.resumo).map(([voto, n]) => [voto, inteiro(n)])} />
              {!!dados.resumo['Sem registro de voto'] && (
                <p className="apoio mt-2 text-tinta-2">
                  “Sem registro de voto” inclui falta, saída antes da votação e obstrução feita sem declarar. A lista oficial não diz qual foi o caso.
                </p>
              )}
              {!!dados.resumo['Impedido (art. 17)'] && (
                <p className="apoio mt-2 text-tinta-2">
                  “Impedido (art. 17)” são votações em que o presidente da Câmara não podia votar e outro deputado presidia. Elas ficam fora da conta.
                </p>
              )}
            </div>
            <ul className="mt-6 border-t border-tinta">
              {dados.data.map((v) => (
                <li key={v.id} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-1 border-b border-linha py-3">
                  <p className="tabela min-w-0">
                    <span className="font-semibold">{v.materia ?? 'Votação'}</span>
                    <span className="ml-2 text-tinta-2">{dataCurta(v.data)}</span>
                  </p>
                  <Voto voto={v.voto} palavra={v.voto} className="justify-self-end" />
                  <p className="apoio col-span-2 line-clamp-3 text-tinta-2">
                    {v.descricao}
                    {v.resultado && ` Resultado: ${v.resultado}.`}
                  </p>
                  {v.ementa && <p className="apoio col-span-2 line-clamp-2 text-tinta-2">{v.ementa}</p>}
                  <p className="apoio col-span-2">
                    <Ligacao href={v.url} rotulo={`Ver a votação de ${dataCurta(v.data)}${v.materia ? `, ${v.materia},` : ''} na Câmara`}>Ver na Câmara</Ligacao>
                  </p>
                </li>
              ))}
            </ul>
            <Paginacao pagina={dados.pagina} porPagina={dados.porPagina} total={dados.total} aoMudar={setPagina} />
            <Fonte fonte={dados.fonte} coletadoEm={dados.coletadoEm} />
          </>
        )}
      </Carga>
    </div>
  )
}
