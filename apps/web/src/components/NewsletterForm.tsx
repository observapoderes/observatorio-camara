'use client'

import Link from 'next/link'
import { useState, type ChangeEvent, type FormEvent } from 'react'
import { Aviso, Botao, Campo, RotuloDeEnvio } from '@/components/ui'
import { inscrever, problemaDoEmail, type Resultado } from '@/lib/newsletter'

/**
 * Formulário de inscrição na newsletter. O campo `k7q` é uma isca, com nome que o preenchimento automático do navegador não reconhece: as pessoas não o veem nem chegam a ele pelo
 * teclado, e a API ignora quem o preenche. A resposta sai numa região anunciada por leitor de tela; erro do endereço
 * fica junto do campo. Com a inscrição ainda fechada na API, o formulário continua na página e mostra um aviso.
 */
export default function NewsletterForm() {
  const [email, setEmail] = useState('')
  const [isca, setIsca] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [resultado, setResultado] = useState<Resultado | null>(null)

  const enviar = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (ocupado) return
    const problema = problemaDoEmail(email)
    if (problema) {
      setResultado({ tipo: 'erro', frase: problema, noCampo: true })
      return
    }
    setOcupado(true)
    setResultado(null)
    const r = await inscrever(email, isca)
    setOcupado(false)
    setResultado(r)
    if (r.tipo === 'ok') setEmail('')
  }

  const erro = resultado?.tipo === 'erro' ? resultado : null
  const resposta = resultado && resultado.tipo !== 'erro' ? resultado : null

  return (
    <>
      <form
        aria-label="Inscrição na newsletter"
        noValidate
        onSubmit={enviar}
        className="relative mt-8 grid max-w-texto gap-x-3 gap-y-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
      >
        <input
          type="text"
          name="k7q"
          value={isca}
          onChange={(e) => setIsca(e.target.value)}
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className="absolute -left-[9999px] h-px w-px overflow-hidden"
        />
        <Campo
          rotulo="Seu e-mail"
          type="email"
          name="email"
          value={email}
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            setEmail(e.target.value)
            if (erro) setResultado(null)
          }}
          erro={erro?.noCampo ? erro.frase : undefined}
          ajuda="Enviamos uma mensagem de confirmação. A inscrição só vale depois que você confirmar."
          autoComplete="email"
          inputMode="email"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="send"
          maxLength={200}
          required
        />
        <Botao variante="principal" type="submit" aria-disabled={ocupado || undefined} className="sm:mt-[22px]">
          <RotuloDeEnvio parado="Receber a newsletter" enviando="Enviando o pedido…" ocupado={ocupado} />
        </Botao>
      </form>

      {erro && !erro.noCampo && (
        <p role="alert" className="campo-erro mt-3 max-w-texto">
          Erro: {erro.frase}
        </p>
      )}

      <div role="status" aria-live="polite" className={resposta ? 'mt-6 max-w-texto' : undefined}>
        {resposta?.tipo === 'ok' && (
          <Aviso titulo={resposta.mensagem}>
            <p>Abra a mensagem e clique no botão da página que vai abrir. Só depois desse clique a inscrição vale. O link dura 7 dias.</p>
            <p className="apoio mt-2 text-tinta-2">
              Não chegou em alguns minutos? Olhe a caixa de spam. Quem já está inscrito não recebe outra confirmação, e o mesmo e-mail só pode pedir uma
              nova a cada 10 minutos.
            </p>
          </Aviso>
        )}
        {resposta?.tipo === 'aviso' && (
          <Aviso titulo={resposta.titulo}>
            <p>{resposta.texto}</p>
          </Aviso>
        )}
      </div>

      <p className="apoio mt-4 max-w-texto text-tinta-2">
        Ao se inscrever, você concorda com a{' '}
        <Link href="/privacidade/#visitante" prefetch={false} className="ligacao">
          política de privacidade
        </Link>
        .
      </p>
    </>
  )
}
