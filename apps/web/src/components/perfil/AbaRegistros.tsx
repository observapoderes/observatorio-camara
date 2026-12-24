'use client'

import { useState } from 'react'
import { Etiqueta } from '@/components/ui'
import { getComissoes, getDiscursos, getFiscalizacao } from '@/lib/api'
import { anoInicial } from '@/lib/anos'
import { useLegislatura, useNumeroDoArquivo } from '@/lib/legislatura-contexto'
import { dataCurta, inteiro } from '@/lib/formato'
import type { ItemComissao, ItemDiscurso, ItemFiscalizacao, RespostaDeputado } from '@/lib/types'
import { Contagens, Ligacao, ListaPaginada, SeletorAno } from './Compartilhado'

const periodo = (inicio: string | null, fim: string | null) => `${inicio ? `de ${dataCurta(inicio)}` : 'sem data de início'}${fim ? ` a ${dataCurta(fim)}` : ', sem data de fim no registro'}`

export function AbaComissoes({ id }: { id: number }) {
  const legislatura = useNumeroDoArquivo()
  return (
    <ListaPaginada<ItemComissao>
      chave={String(id)}
      buscar={(pagina) => getComissoes(id, { legislatura, pagina, porPagina: 50 })}
      nome="registro em comissão"
      plural="registros em comissões"
      vazio="Nenhuma comissão registrada nesta legislatura."
      item={(c) => (
        <>
          <p className="tabela">
            <span className="font-semibold">{c.sigla}</span>
            <span className="ml-2 text-tinta-2">{c.cargo}</span>
            {c.ativo && <Etiqueta className="ml-2">Atual</Etiqueta>}
          </p>
          <p className="apoio mt-1 text-tinta-2">{c.nome}</p>
          <p className="apoio mt-1 text-tinta-2">{periodo(c.inicio, c.fim)}</p>
        </>
      )}
    />
  )
}

export function AbaFiscalizacao({ id, detalhe }: { id: number; detalhe: RespostaDeputado['detalhe'] }) {
  const legislatura = useNumeroDoArquivo()
  return (
    <div className="max-w-[760px]">
      <h3 className="titulo-bloco">Por instrumento</h3>
      <Contagens itens={detalhe.fiscalizacao.map((f) => [f.rotulo, inteiro(f.total)])} />
      <ListaPaginada<ItemFiscalizacao>
        chave={String(id)}
        buscar={(pagina) => getFiscalizacao(id, { legislatura, pagina, porPagina: 25 })}
        nome="ato de fiscalização"
        plural="atos de fiscalização"
        vazio="Nenhum ato de fiscalização registrado."
        item={(f) => (
          <>
            <p className="tabela">
              <span className="font-semibold">{f.titulo}</span>
              <span className="ml-2 text-tinta-2">{dataCurta(f.data)}</span>
            </p>
            <p className="apoio mt-1 text-tinta-2">
              {f.instrumento}
              {f.proponentes > 1 ? `, com ${inteiro(f.proponentes)} proponentes` : ''}
            </p>
            <p className="apoio mt-1 line-clamp-3 text-tinta-2">{f.ementa}</p>
            <p className="apoio mt-1">
              <Ligacao href={f.url} rotulo={`Ver ${f.titulo} na Câmara`}>Ver na Câmara</Ligacao>
            </p>
          </>
        )}
      />
    </div>
  )
}

export function AbaTribuna({ id, detalhe }: { id: number; detalhe: RespostaDeputado['detalhe'] }) {
  const { anos } = useLegislatura()
  const legislatura = useNumeroDoArquivo()
  const [ano, setAno] = useState(() => anoInicial(anos))
  return (
    <div className="max-w-[760px]">
      <p className="corpo text-tinta-2">Os discursos aparecem como informação e não entram na nota.</p>
      <h3 className="titulo-bloco mt-6">Na legislatura: {inteiro(detalhe.tribuna.total)}</h3>
      <Contagens itens={detalhe.tribuna.porTipo.map((t) => [t.tipo, inteiro(t.total)])} />
      <SeletorAno valor={ano} aoMudar={(a) => setAno(a ?? anoInicial(anos))} className="mt-6 max-w-[160px]" />
      <ListaPaginada<ItemDiscurso>
        chave={`${id}|${ano}`}
        buscar={(pagina) => getDiscursos(id, { legislatura, ano, pagina, porPagina: 20 })}
        nome="discurso"
        plural="discursos"
        vazio={`Nenhum discurso registrado em ${ano}.`}
        item={(d) => (
          <>
            <p className="tabela">
              <span className="font-semibold">{dataCurta(d.data)}</span>
              <span className="ml-2 text-tinta-2">{d.tipo}</span>
              {d.fase && <span className="ml-2 text-tinta-3">{d.fase}</span>}
            </p>
            {d.sumario && <p className="apoio mt-1 line-clamp-3 text-tinta-2">{d.sumario}</p>}
            {d.url && (
              <p className="apoio mt-1">
                <Ligacao href={d.url} rotulo={`Ler o texto do discurso de ${dataCurta(d.data)}`}>Ler o texto</Ligacao>
              </p>
            )}
          </>
        )}
      />
    </div>
  )
}

export function AbaMandato({ dados }: { dados: RespostaDeputado }) {
  const p = dados.perfil
  const nascimento = [p.nascimento.municipio, p.nascimento.uf].filter(Boolean).join(', ')
  return (
    <div className="max-w-[760px] space-y-10">
      <section>
        <h3 className="titulo-bloco">Dados oficiais</h3>
        <Contagens
          itens={[
            ['Nome civil', p.nomeCivil ?? 'não informado'],
            ['Condição no último exercício', dados.condicao ?? 'não informada'],
            ['Naturalidade', nascimento || 'não informada'],
            ['Escolaridade', p.escolaridade ?? 'não informada'],
            ['Gabinete', p.gabinete ?? 'não informado'],
            ['E-mail oficial', p.email ?? 'não informado'],
          ]}
        />
        <p className="apoio mt-2">
          <Ligacao href={p.paginaOficial}>Página oficial na Câmara</Ligacao>
        </p>
      </section>
      <section>
        <h3 className="titulo-bloco">Períodos de exercício</h3>
        <ul className="mt-2 border-t border-tinta">
          {dados.detalhe.exercicio.map((e) => (
            <li key={e.de} className="tabela border-b border-linha py-2">
              {dataCurta(e.de)} {e.aberto ? 'até hoje' : `a ${dataCurta(e.ate)}`}
            </li>
          ))}
        </ul>
      </section>
      <section>
        <h3 className="titulo-bloco">Cargos</h3>
        {dados.detalhe.cargos.length === 0 ? (
          <p className="corpo mt-2 text-tinta-2">Nenhum cargo registrado nesta legislatura.</p>
        ) : (
          <ul className="mt-2 border-t border-tinta">
            {dados.detalhe.cargos.map((c, i) => (
              <li key={i} className="border-b border-linha py-2">
                <p className="tabela">
                  <span className="font-semibold">{c.cargo}</span>, {c.nome} ({c.orgao})
                </p>
                <p className="apoio text-tinta-2">{periodo(c.inicio, c.fim)}</p>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
