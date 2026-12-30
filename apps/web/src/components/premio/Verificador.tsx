'use client'

import Link from 'next/link'
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import AoMudarEndereco from '@/components/AoMudarEndereco'
import Dado, { Hash } from '@/components/premio/Dado'
import { Cod, Lista } from '@/components/texto'
import { Aviso, Botao, Campo, Estado, estiloBotao, RotuloDeEnvio } from '@/components/ui'
import { API_PUBLICA, NOME } from '@/lib/config'
import { dataCurta, dataDoInstante, nota } from '@/lib/formato'
import { useLegislaturas } from '@/lib/legislatura-contexto'
import { CAMINHO_PREMIO, CAMINHO_VERIFICAR, caminhoDoPremiado, getCertificado, legislaturaDoCodigo, lerCodigo, rotuloDoValor } from '@/lib/premio'
import type { RespostaCertificado } from '@/lib/types'

const MONO = { fontFamily: 'ui-monospace, Menlo, Consolas, monospace' } as const
const ALTURA_DA_ESPERA = 240

const ERRO_VAZIO = 'digite o código do certificado.'
const ERRO_FORMATO = 'o código tem o formato OC57-XXXXXXXX, com oito letras ou números depois do hífen. Confira com o certificado.'

type Consulta =
  | { tipo: 'parada' }
  | { tipo: 'carregando'; codigo: string }
  | { tipo: 'falhou'; codigo: string }
  | { tipo: 'ausente'; codigo: string }
  | { tipo: 'ok'; certificado: RespostaCertificado }

/** Registro que não confere com o selo de integridade: só o aviso. A ficha não aparece porque nenhum dado dela merece confiança. */
function Adulterado({ codigo }: { codigo: string }) {
  return (
    <div className="secao !mt-0">
      <h2 className="titulo-secao mt-2">Registro adulterado</h2>
      <p className="corpo texto-medida mt-3">
        {`O registro do código ${codigo} não confere com o selo de integridade gravado na emissão. Não considere este certificado.`}
      </p>
      <p className="ressalva mt-6 max-w-texto">
        Os dados do registro não são mostrados aqui, porque não há como saber qual deles foi alterado. O resultado da edição, com os premiados de cada
        categoria, continua na{' '}
        <Link href="/premiacao/" prefetch={false} className="ligacao">
          página do prêmio
        </Link>
        .
      </p>
    </div>
  )
}

/** O que a consulta devolve de um certificado divulgado: situação em palavras, ficha, o SHA-256 do PDF e o da apuração da edição. */
function Certificado({ c, caminho }: { c: RespostaCertificado; caminho: string | null }) {
  if (c.situacao === 'adulterado') return <Adulterado codigo={c.codigo} />
  const revogado = c.situacao === 'revogado'
  return (
    <div className="secao !mt-0">
      <h2 className="titulo-secao mt-2">{revogado ? 'Certificado revogado' : 'Certificado válido'}</h2>
      <p className="corpo texto-medida mt-3">
        {revogado
          ? `O código ${c.codigo} é de um certificado emitido pelo ${NOME} e revogado em ${dataDoInstante(c.revogadoEm)}. Ele deixou de valer como comprovante do prêmio.`
          : `O código ${c.codigo} é de um certificado emitido pelo ${NOME} e não revogado.`}
      </p>
      {revogado && (
        <Aviso titulo="Motivo da revogação" className="mt-4 max-w-texto">
          <p>{c.motivo || 'Motivo não informado.'}</p>
        </Aviso>
      )}
      <dl className="mt-6 max-w-[80ch] border-b border-linha">
        <Dado termo="Edição" emLinha>
          {c.edicao.titulo}. Registros de {dataCurta(c.edicao.periodo.inicio)} a {dataCurta(c.edicao.periodo.fim)}.
        </Dado>
        <Dado termo="Categoria" emLinha>
          {c.categoria.titulo}
        </Dado>
        {c.lugar && (
          <Dado termo="Lugar" emLinha>
            {c.lugar}º lugar
          </Dado>
        )}
        <Dado termo="Premiado" emLinha>
          {caminho ? (
            <Link href={caminho} prefetch={false} className="ligacao">
              {c.premiado.nome}
            </Link>
          ) : (
            c.premiado.nome
          )}
          , {c.premiado.partido}, {c.premiado.uf}
        </Dado>
        <Dado termo={rotuloDoValor(c.categoria)} emLinha>
          <span className="num">{nota(c.valor)}</span> de 100
        </Dado>
        <Dado termo="Emitido em" emLinha>
          {dataDoInstante(c.emitidoEm)}
        </Dado>
        {revogado && (
          <Dado termo="Revogado em" emLinha>
            {dataDoInstante(c.revogadoEm)}
          </Dado>
        )}
        <Dado termo="SHA-256 do PDF" emLinha>
          <Hash valor={c.pdfSha256} />
        </Dado>
        {c.edicao.sha256 && (
          <Dado termo="SHA-256 da apuração" emLinha>
            <Hash valor={c.edicao.sha256} />
          </Dado>
        )}
      </dl>
      {!revogado && (
        <a href={`${API_PUBLICA}/api/premio/certificado/${encodeURIComponent(c.codigo)}/pdf`} className={estiloBotao('principal', 'mt-6')}>
          Baixar o certificado (PDF)
        </a>
      )}
      <p className="ressalva mt-6 max-w-texto">
        Para comparar com o arquivo recebido, calcule o SHA-256 do PDF e veja se os 64 caracteres são iguais aos da linha SHA-256 do PDF:{' '}
        <Cod>sha256sum certificado.pdf</Cod> no Linux, <Cod>shasum -a 256 certificado.pdf</Cod> no macOS e <Cod>Get-FileHash certificado.pdf</Cod> no
        PowerShell do Windows. Um caractere diferente indica que o arquivo não é o que foi emitido.
        {c.edicao.sha256 && ' O SHA-256 da apuração identifica o resultado da edição e é o mesmo publicado na página do prêmio.'}
      </p>
    </div>
  )
}

/**
 * Consulta de certificado pelo código. O código vive no endereço (`?codigo=OC57-…`, o que o QR do certificado abre):
 * voltar, recarregar e compartilhar levam à mesma consulta. Nada é gravado no navegador.
 */
export default function Verificador() {
  const legislaturas = useLegislaturas()
  const [texto, setTexto] = useState('')
  const [erro, setErro] = useState('')
  const [consulta, setConsulta] = useState<Consulta>({ tipo: 'parada' })
  /** Só a resposta do último pedido vale. */
  const pedido = useRef(0)
  /** Último endereço já lido: a entrada na página e o vigia do roteador avisam da mesma mudança. */
  const lido = useRef<string | null>(null)

  const consultar = useCallback((codigo: string) => {
    const meu = ++pedido.current
    setConsulta({ tipo: 'carregando', codigo })
    getCertificado(codigo)
      .then((c) => {
        if (pedido.current === meu) setConsulta(c ? { tipo: 'ok', certificado: c } : { tipo: 'ausente', codigo })
      })
      .catch(() => {
        if (pedido.current === meu) setConsulta({ tipo: 'falhou', codigo })
      })
  }, [])

  const parar = useCallback((mensagem: string) => {
    pedido.current++
    setErro(mensagem)
    setConsulta({ tipo: 'parada' })
  }, [])

  // Endereço -> consulta, na entrada (o QR abre `?codigo=`), no voltar/avançar e em link interno para esta página.
  const lerEndereco = useCallback(() => {
    const busca = window.location.search
    if (lido.current === busca) return
    lido.current = busca
    const bruto = (new URLSearchParams(busca).get('codigo') ?? '').trim()
    const codigo = lerCodigo(bruto)
    setTexto(codigo ?? bruto.slice(0, 80))
    if (!codigo) return parar(bruto ? ERRO_FORMATO : '')
    setErro('')
    consultar(codigo)
  }, [consultar, parar])

  useEffect(() => {
    lerEndereco()
    window.addEventListener('popstate', lerEndereco)
    return () => window.removeEventListener('popstate', lerEndereco)
  }, [lerEndereco])

  const enviar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const codigo = lerCodigo(texto)
    if (!codigo) return parar(texto.trim() ? ERRO_FORMATO : ERRO_VAZIO)
    setErro('')
    setTexto(codigo)
    const busca = `?codigo=${encodeURIComponent(codigo)}`
    if (busca !== window.location.search) {
      lido.current = busca
      window.history.pushState(null, '', window.location.pathname + busca)
    }
    consultar(codigo)
  }

  const ocupado = consulta.tipo === 'carregando'

  return (
    <>
      <AoMudarEndereco aoMudar={lerEndereco} />
      <form
        role="search"
        aria-label="Conferir certificado"
        action={CAMINHO_VERIFICAR}
        method="get"
        noValidate
        onSubmit={enviar}
        className="mt-8 grid max-w-texto gap-x-3 gap-y-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start"
      >
        <Campo
          rotulo="Código do certificado"
          name="codigo"
          value={texto}
          onChange={(e: ChangeEvent<HTMLInputElement>) => {
            setTexto(e.target.value)
            if (erro) setErro('')
          }}
          erro={erro || undefined}
          ajuda="Formato OC57-XXXXXXXX. Maiúsculas, minúsculas, espaços e hífen não fazem diferença."
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          maxLength={200}
          style={MONO}
        />
        <Botao variante="principal" type="submit" className="sm:mt-[22px]">
          <RotuloDeEnvio parado="Conferir o código" enviando="Consultando…" ocupado={ocupado} />
        </Botao>
      </form>

      {consulta.tipo !== 'parada' && (
        <div className="mt-10" aria-live="polite">
          {consulta.tipo === 'carregando' && <Estado tipo="carregando" texto={`Consultando o código ${consulta.codigo}`} altura={ALTURA_DA_ESPERA} />}
          {consulta.tipo === 'falhou' && (
            <Estado
              tipo="falhou"
              texto={`Não foi possível consultar o código ${consulta.codigo} agora. A falha é de conexão e não diz nada sobre o certificado.`}
              aoTentar={() => consultar(consulta.codigo)}
              altura={ALTURA_DA_ESPERA}
              className="max-w-texto"
            />
          )}
          {consulta.tipo === 'ausente' && (
            <div className="secao !mt-0">
              <h2 className="titulo-secao mt-2">Código não encontrado</h2>
              <p className="corpo texto-medida mt-3">Nenhum certificado divulgado tem o código {consulta.codigo}.</p>
              <Lista>
                <li>Confira os oito caracteres depois do hífen com o certificado.</li>
                <li>
                  O certificado só aparece aqui depois que o resultado do prêmio é divulgado.{' '}
                  <Link href={CAMINHO_PREMIO} prefetch={false} className="ligacao">
                    Ver o resultado do prêmio
                  </Link>
                </li>
                <li>
                  Se o código está certo e o certificado veio do {NOME}, escreva para o{' '}
                  <Link href="/contato/" prefetch={false} className="ligacao">
                    contato
                  </Link>
                  .
                </li>
              </Lista>
            </div>
          )}
          {consulta.tipo === 'ok' && (
            <Certificado
              c={consulta.certificado}
              caminho={caminhoDoPremiado(consulta.certificado.premiado.deputadoId, legislaturaDoCodigo(consulta.certificado.codigo), legislaturas)}
            />
          )}
        </div>
      )}
    </>
  )
}
