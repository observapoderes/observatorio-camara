'use client'

import { useState } from 'react'
import { Campo, Tabela } from '@/components/ui'
import { getDespesas } from '@/lib/api'
import { anoInicial } from '@/lib/anos'
import { useLegislatura, useNumeroDoArquivo } from '@/lib/legislatura-contexto'
import { dataCurta, inteiro, nota as formatarNota, reais } from '@/lib/formato'
import Paginacao from './Paginacao'
import { Carga, Contagens, Fonte, Ligacao, SeletorAno } from './Compartilhado'
import { useCarga } from './useCarga'

const MESES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']

export default function AbaDespesas({ id }: { id: number }) {
  const { anos } = useLegislatura()
  const legislatura = useNumeroDoArquivo()
  const [ano, setAno] = useState(() => anoInicial(anos))
  const [tipo, setTipo] = useState('')
  const [pagina, setPagina] = useState(1)
  const { estado, dados, tentar } = useCarga(() => getDespesas(id, { legislatura, ano, tipo, pagina, porPagina: 30 }), `${id}|${ano}|${tipo}|${pagina}`)
  const r = dados?.resumo

  return (
    <div>
      <p className="apoio max-w-texto text-tinta-2">A cota parlamentar reembolsa despesas do mandato, como passagens, escritório e divulgação. O limite varia por estado.</p>
      <div className="mt-4 grid max-w-[640px] gap-4 sm:grid-cols-[160px_minmax(0,1fr)]">
        <SeletorAno valor={ano} aoMudar={(a) => { setAno(a ?? anoInicial(anos)); setTipo(''); setPagina(1) }} />
        <Campo controle="select" rotulo="Tipo de despesa" value={tipo} onChange={(e: React.ChangeEvent<HTMLSelectElement>) => { setTipo(e.target.value); setPagina(1) }}>
          <option value="">Todos os tipos</option>
          {tipo && !r?.porTipo.some((t) => t.tipo === tipo) && <option value={tipo}>{tipo}</option>}
          {r?.porTipo.map((t) => (
            <option key={t.tipo} value={t.tipo}>
              {t.tipo}
            </option>
          ))}
        </Campo>
      </div>

      <Carga estado={estado} carregando={`Buscando as despesas de ${ano}`} falha={`Não foi possível carregar as despesas de ${ano}.`} aoTentar={tentar} mostrarVazio={!!dados && dados.total === 0 && !tipo} vazio={`Nenhuma despesa registrada em ${ano}.`}>
        {dados && r && (
          <>
            <div className="mt-6 max-w-[760px]">
              <Contagens
                itens={[
                  [`Gasto em ${ano}`, reais(r.gasto)],
                  ['Limite do período', reais(r.limite)],
                  ['Uso do limite', r.limite > 0 ? `${formatarNota((r.gasto / r.limite) * 100)}%` : 'sem limite informado'],
                ]}
              />
            </div>
            <section aria-label={`Gasto por mês em ${ano}`} className="mt-10">
              <h3 className="titulo-bloco">Por mês</h3>
              <ul className="mt-2 max-w-[760px] border-t border-tinta">
                {r.porMes.map((m) => (
                  <li key={m.mes} className="grid grid-cols-[40px_minmax(0,1fr)_104px] items-center gap-3 border-b border-linha py-1.5">
                    <span className="tabela">{MESES[m.mes - 1]}</span>
                    <div className="trilho" aria-hidden="true">
                      <span style={{ width: `${m.limite > 0 ? Math.min(100, (m.total / m.limite) * 100) : 0}%`, background: 'var(--marca)' }} />
                    </div>
                    <span className="num tabela text-right">{reais(m.total)}</span>
                  </li>
                ))}
              </ul>
              <p className="apoio mt-2 text-tinta-3">A barra cheia é o limite do mês.</p>
            </section>
            <section className="mt-10 max-w-[760px]">
              <h3 className="titulo-bloco">Por tipo</h3>
              <Contagens itens={r.porTipo.map((t) => [`${t.tipo} (${inteiro(t.notas)} ${t.notas === 1 ? 'documento' : 'documentos'})`, reais(t.total)])} />
            </section>
            <section className="mt-10 max-w-[760px]">
              <h3 className="titulo-bloco">Maiores fornecedores</h3>
              <Contagens itens={r.fornecedores.slice(0, 10).map((f) => [f.nome, reais(f.total)])} />
            </section>
            <section className="mt-10">
              <h3 className="titulo-bloco">Notas e recibos ({inteiro(dados.total)})</h3>
              {dados.data.length === 0 ? (
                <p className="corpo mt-2 text-tinta-2">Nenhum registro com esse filtro em {ano}.</p>
              ) : (
                <>
                  <Tabela legenda={`Notas e recibos de ${ano}`} className="mt-2">
                    <thead>
                      <tr>
                        <th scope="col" className="prende text-left">Data</th>
                        <th scope="col" className="text-left">Tipo</th>
                        <th scope="col" className="text-left">Fornecedor</th>
                        <th scope="col" className="num">Valor</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dados.data.map((d, i) => (
                        <tr key={i}>
                          <th scope="row" className="prende whitespace-nowrap text-left">{d.data ? dataCurta(d.data) : `${MESES[d.mes - 1]}/${d.ano}`}</th>
                          <td className="min-w-[220px]">{d.tipo}</td>
                          <td className="min-w-[200px]">{d.url ? <Ligacao href={d.url}>{d.fornecedor}</Ligacao> : d.fornecedor}</td>
                          <td className="num whitespace-nowrap">{reais(d.valor, 2)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </Tabela>
                  <Paginacao pagina={dados.pagina} porPagina={dados.porPagina} total={dados.total} aoMudar={setPagina} />
                </>
              )}
            </section>
            <Fonte fonte={dados.fonte} coletadoEm={dados.coletadoEm} />
          </>
        )}
      </Carga>
    </div>
  )
}
