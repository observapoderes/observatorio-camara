'use client'

import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { P, Secao } from '@/components/texto'
import { Aviso, Botao, Campo, Etiqueta, RotuloDeEnvio, Tabela } from '@/components/ui'
import { quando, type ListaDePasskeys, type Passkey, type Resposta } from '@/lib/admin'
import { avisarGerenciador, cadastrarPasskey } from '@/lib/admin-passkey'
import { Confirmar, Painel, Retorno, type Recado, type Sessao } from './Painel'

/**
 * Passkeys do painel: cadastrar a deste aparelho, ver as que existem e remover. Cadastrar e remover pedem entrada
 * feita há menos de 10 minutos; passado esse prazo, a tela pede que a pessoa entre de novo.
 */
export default function TelaAcesso() {
  return (
    <Painel titulo="Passkeys do painel" atual="acesso">
      {(sessao) => <Conteudo sessao={sessao} />}
    </Painel>
  )
}

function Conteudo({ sessao }: { sessao: Sessao }) {
  const { chamar, reentrar } = sessao
  const [lista, setLista] = useState<ListaDePasskeys | null>(null)
  const [apelido, setApelido] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [aberto, setAberto] = useState('')
  const [recado, setRecado] = useState<Recado | null>(null)
  const [confirmar, setConfirmar] = useState(false)

  const carregar = useCallback(async (): Promise<ListaDePasskeys | null> => {
    const r = await chamar<ListaDePasskeys>('/passkeys')
    if (r.ok) setLista(r.dados)
    else setRecado({ tipo: 'erro', texto: r.erro })
    return r.ok ? r.dados : null
  }, [chamar])

  useEffect(() => {
    void carregar()
  }, [carregar])

  const recusada = (r: Extract<Resposta<unknown>, { ok: false }>) => {
    if (r.confirmar) setConfirmar(true)
    else setRecado({ tipo: 'erro', texto: r.erro })
  }

  const cadastrar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (ocupado) return
    setOcupado('cadastrar')
    setRecado(null)
    setConfirmar(false)
    const r = await cadastrarPasskey(apelido.trim())
    setOcupado('')
    if (!r.ok) return recusada(r)
    setApelido('')
    setRecado({ tipo: 'ok', texto: `Passkey "${r.dados.apelido}" cadastrada. Na próxima entrada, use "Entrar com passkey".` })
    void carregar()
  }

  const remover = async (p: Passkey) => {
    if (ocupado) return
    setOcupado(p.id)
    setRecado(null)
    setConfirmar(false)
    const r = await chamar(`/passkeys/${encodeURIComponent(p.id)}`, { metodo: 'DELETE' })
    setOcupado('')
    setAberto('')
    if (!r.ok) return recusada(r)
    setRecado({ tipo: 'ok', texto: `Passkey "${p.apelido}" removida. As sessões abertas por ela em outros aparelhos foram encerradas.` })
    const nova = await carregar()
    if (nova) void avisarGerenciador(nova)
  }

  return (
    <>
      <Secao id="cadastrar" titulo="Cadastrar uma passkey neste aparelho">
        <P>
          A passkey fica guardada neste aparelho ou no seu gerenciador de senhas e é liberada com digital, rosto ou PIN. Com ela, a entrada no painel não
          pede senha. A senha continua valendo.
        </P>
        <form aria-label="Cadastro de passkey" noValidate onSubmit={(e) => void cadastrar(e)} className="mt-4 grid max-w-texto gap-x-3 gap-y-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
          <Campo
            rotulo="Apelido (opcional)"
            type="text"
            name="apelido"
            value={apelido}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setApelido(e.target.value)}
            ajuda="Um nome para reconhecer a passkey na lista, como o tipo do aparelho. Sem apelido, fica a data de hoje."
            autoComplete="off"
            maxLength={60}
          />
          <Botao variante="principal" type="submit" aria-disabled={ocupado !== '' || undefined} className="sm:mt-[22px]">
            <RotuloDeEnvio parado="Cadastrar neste aparelho" enviando="Aguardando o aparelho…" ocupado={ocupado === 'cadastrar'} />
          </Botao>
        </form>
        {confirmar && (
          <Aviso titulo="Confirme que é você" className="mt-4 max-w-texto">
            <p>Sua entrada foi há mais de 10 minutos. Para cadastrar ou remover passkey, entre de novo, com a senha ou com uma passkey.</p>
            <p className="mt-3">
              <Botao onClick={reentrar}>Entrar de novo</Botao>
            </p>
          </Aviso>
        )}
        <Retorno recado={recado} />
      </Secao>

      <Secao id="lista" titulo="Passkeys cadastradas">
        {!lista && <P>Buscando a lista…</P>}
        {lista && lista.passkeys.length === 0 && <P>Nenhuma passkey cadastrada. A entrada é só pela senha.</P>}
        {lista && lista.passkeys.length > 0 && (
          <Tabela legenda="Passkeys cadastradas no painel">
            <thead>
              <tr>
                <th scope="col">Apelido</th>
                <th scope="col" className="hidden sm:table-cell">
                  Criada em
                </th>
                <th scope="col">Último uso</th>
                <th scope="col">Ação</th>
              </tr>
            </thead>
            <tbody>
              {lista.passkeys.map((p) => (
                <tr key={p.id}>
                  <th scope="row">
                    {p.apelido} {p.sincronizada && <Etiqueta>Sincronizada</Etiqueta>}
                  </th>
                  <td className="hidden sm:table-cell">{quando(p.criadaEm)}</td>
                  <td>{quando(p.usadaEm) || 'Ainda não usada'}</td>
                  <td>
                    <Confirmar
                      rotulo="Remover"
                      nome={`Remover ${p.apelido}`}
                      pergunta={`Remover a passkey "${p.apelido}"?`}
                      confirma="Remover a passkey"
                      perigo
                      aberto={aberto === p.id}
                      ocupado={ocupado !== ''}
                      aoAbrir={() => setAberto(p.id)}
                      aoCancelar={() => setAberto('')}
                      aoConfirmar={() => void remover(p)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        )}
      </Secao>
    </>
  )
}
