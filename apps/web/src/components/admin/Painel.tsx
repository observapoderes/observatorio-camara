'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { Aviso, Botao, Campo, RotuloDeEnvio } from '@/components/ui'
import { PAINEIS, pedir, quando, type Entrada as EntradaAceita, type Estado, type IdDoPainel, type Pedido, type Resposta } from '@/lib/admin'
import { entrarComPasskey } from '@/lib/admin-passkey'

/**
 * Moldura das telas de administração: confere a sessão, mostra a entrada (passkey e senha) a quem está fora e, a quem
 * entrou, o menu dos painéis e o conteúdo. Nenhuma tela monta o acesso por conta própria: tudo passa por `chamar`.
 */

export interface Sessao {
  estado: Estado
  /** Pedido ao painel. Resposta 401 (sessão vencida ou encerrada) volta à tela de entrada. */
  chamar: <T>(caminho: string, pedido?: Pedido) => Promise<Resposta<T>>
  /** Volta à tela de entrada, para a pessoa confirmar de novo quem é. */
  reentrar: () => void
}

export interface Recado { tipo: 'ok' | 'erro'; texto: string }

/** Resultado de uma ação: o que deu certo sai numa região lida sem interromper; o erro, num alerta. */
export function Retorno({ recado }: { recado: Recado | null }) {
  return (
    <>
      <div role="status" aria-live="polite">
        {recado?.tipo === 'ok' && <p className="corpo mt-3 max-w-texto">{recado.texto}</p>}
      </div>
      {recado?.tipo === 'erro' && (
        <p role="alert" className="campo-erro mt-3 max-w-texto">
          Erro: {recado.texto}
        </p>
      )}
    </>
  )
}

/** Ação em duas etapas, sem janela: o primeiro clique mostra a pergunta; o foco vai para "Cancelar", não para a confirmação. */
export function Confirmar({
  rotulo, nome, pergunta, confirma, aberto, ocupado, perigo = false, aoAbrir, aoCancelar, aoConfirmar,
}: {
  /** `nome` é o que o leitor de tela diz quando o rótulo se repete em várias linhas; começa pelo próprio rótulo. */
  rotulo: string; nome?: string; pergunta: string; confirma: string; aberto: boolean; ocupado: boolean; perigo?: boolean
  aoAbrir: () => void; aoCancelar: () => void; aoConfirmar: () => void
}) {
  if (!aberto) {
    return (
      <Botao variante={perigo ? 'perigo' : 'secundario'} onClick={aoAbrir} aria-label={nome} aria-disabled={ocupado || undefined}>
        {rotulo}
      </Botao>
    )
  }
  return (
    <span role="group" aria-label={pergunta} className="inline-flex flex-wrap items-center gap-2">
      <span className="apoio">{pergunta}</span>
      <Botao variante={perigo ? 'perigo' : 'principal'} onClick={aoConfirmar} aria-disabled={ocupado || undefined}>
        {confirma}
      </Botao>
      <Botao onClick={aoCancelar} autoFocus>
        Cancelar
      </Botao>
    </span>
  )
}

type Fase = { tipo: 'carregando' } | { tipo: 'fora'; erro: string } | { tipo: 'entrada'; estado: Estado } | { tipo: 'dentro'; estado: Estado }

const MEIO = { senha: 'senha', passkey: 'passkey' } as const

export function Painel({ titulo, atual, children }: { titulo: string; atual: IdDoPainel; children: (sessao: Sessao) => ReactNode }) {
  const [fase, setFase] = useState<Fase>({ tipo: 'carregando' })

  const conferir = useCallback(async () => {
    const r = await pedir<Estado>('/estado')
    setFase(!r.ok ? { tipo: 'fora', erro: r.erro } : { tipo: r.dados.autenticado ? 'dentro' : 'entrada', estado: r.dados })
  }, [])

  useEffect(() => {
    void conferir()
  }, [conferir])

  const sairDaTela = useCallback(() => {
    setFase((f) => (f.tipo === 'dentro' ? { tipo: 'entrada', estado: { ...f.estado, autenticado: false, meio: null, venceEm: null } } : f))
  }, [])

  const chamar = useCallback(
    async <T,>(caminho: string, pedido?: Pedido): Promise<Resposta<T>> => {
      const r = await pedir<T>(caminho, pedido)
      if (!r.ok && r.status === 401) sairDaTela()
      return r
    },
    [sairDaTela],
  )

  const sair = async () => {
    await pedir('/sair', { metodo: 'POST' })
    sairDaTela()
  }

  return (
    <>
      <h1 className="titulo-pagina">{titulo}</h1>

      {fase.tipo === 'carregando' && (
        <p role="status" className="corpo mt-6">
          Conferindo a sessão…
        </p>
      )}

      {fase.tipo === 'fora' && (
        <Aviso titulo="O painel não respondeu" className="mt-6 max-w-texto">
          <p>{fase.erro}</p>
          <p className="mt-3">
            <Botao onClick={() => void conferir()}>Tentar de novo</Botao>
          </p>
        </Aviso>
      )}

      {fase.tipo === 'entrada' && (
        <Entrada
          estado={fase.estado}
          aoEntrar={(meio, r) => setFase({ tipo: 'dentro', estado: { ...fase.estado, autenticado: true, meio, venceEm: r.venceEm } })}
        />
      )}

      {fase.tipo === 'dentro' && (
        <>
          <nav aria-label="Painéis de administração" className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
            {PAINEIS.map((p) => (
              <Link key={p.id} href={p.href} prefetch={false} aria-current={p.id === atual ? 'page' : undefined} className="ligacao">
                {p.rotulo}
              </Link>
            ))}
            <Botao onClick={() => void sair()} className="ml-auto">
              Sair
            </Botao>
          </nav>
          <p className="apoio mt-2 text-tinta-2">
            Você entrou com {fase.estado.meio ? MEIO[fase.estado.meio] : 'sessão'}.{fase.estado.venceEm ? ` A sessão vale até ${quando(fase.estado.venceEm)}.` : ''}
          </p>
          {children({ estado: fase.estado, chamar, reentrar: sairDaTela })}
        </>
      )}
    </>
  )
}

/** Entrada: a passkey vem primeiro quando há uma cadastrada; a senha continua valendo sempre. */
function Entrada({ estado, aoEntrar }: { estado: Estado; aoEntrar: (meio: 'senha' | 'passkey', r: EntradaAceita) => void }) {
  const [senha, setSenha] = useState('')
  const [ocupado, setOcupado] = useState<'' | 'senha' | 'passkey'>('')
  const [erro, setErro] = useState<{ frase: string; naSenha: boolean } | null>(null)

  const comPasskey = async () => {
    if (ocupado) return
    setOcupado('passkey')
    setErro(null)
    const r = await entrarComPasskey()
    setOcupado('')
    if (r.ok) aoEntrar('passkey', r.dados)
    else setErro({ frase: r.erro, naSenha: false })
  }

  const comSenha = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (ocupado) return
    if (!senha) {
      setErro({ frase: 'digite a senha.', naSenha: true })
      return
    }
    setOcupado('senha')
    setErro(null)
    const r = await pedir<EntradaAceita>('/entrada/senha', { corpo: { senha } })
    setOcupado('')
    setSenha('')
    if (r.ok) aoEntrar('senha', r.dados)
    else setErro({ frase: r.erro, naSenha: r.status === 401 })
  }

  return (
    <section aria-labelledby="entrada" className="mt-8 max-w-texto">
      <h2 id="entrada" className="titulo-secao">
        Entrar
      </h2>

      {estado.temPasskey ? (
        <div className="mt-4">
          <Botao variante="principal" onClick={() => void comPasskey()} aria-disabled={ocupado !== '' || undefined}>
            <RotuloDeEnvio parado="Entrar com passkey" enviando="Aguardando o aparelho…" ocupado={ocupado === 'passkey'} />
          </Botao>
          <p className="apoio mt-2 text-tinta-2">Usa a digital, o rosto ou o PIN deste aparelho. Nenhuma senha é digitada.</p>
        </div>
      ) : (
        <p className="apoio mt-4 text-tinta-2">
          Ainda não há passkey cadastrada. Entre com a senha e cadastre uma em Passkeys, para entrar sem digitar senha.
        </p>
      )}

      <form aria-label="Entrada com senha" noValidate onSubmit={(e) => void comSenha(e)} className="mt-6 grid gap-x-3 gap-y-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
        {/* Nome fixo da conta, para o gerenciador de senhas guardar a senha no lugar certo. */}
        <input type="text" name="username" autoComplete="username" value="painel" readOnly tabIndex={-1} aria-hidden="true" className="sr-only" />
        <Campo
          rotulo="Senha"
          type="password"
          name="senha"
          value={senha}
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            setSenha(e.target.value)
            if (erro?.naSenha) setErro(null)
          }}
          erro={erro?.naSenha ? erro.frase.charAt(0).toLowerCase() + erro.frase.slice(1) : undefined}
          autoComplete="current-password"
          enterKeyHint="go"
          maxLength={400}
          required
        />
        <Botao variante={estado.temPasskey ? 'secundario' : 'principal'} type="submit" aria-disabled={ocupado !== '' || undefined} className="sm:mt-[22px]">
          <RotuloDeEnvio parado="Entrar com a senha" enviando="Conferindo a senha…" ocupado={ocupado === 'senha'} />
        </Botao>
      </form>

      {erro && !erro.naSenha && (
        <p role="alert" className="campo-erro mt-3">
          Erro: {erro.frase.charAt(0).toLowerCase() + erro.frase.slice(1)}
        </p>
      )}
    </section>
  )
}
