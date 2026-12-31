import type { Metadata } from 'next'
import Link from 'next/link'
import Verificador from '@/components/premio/Verificador'
import { Lista, Secao } from '@/components/texto'
import { NOME } from '@/lib/config'
import { redes } from '@/lib/meta'
import { CAMINHO_PREMIO, CAMINHO_VERIFICAR } from '@/lib/premio'

const TITULO = `Conferir um certificado | ${NOME}`
const DESCRICAO = `Confira pelo código se um certificado do Prêmio ${NOME} é válido, a quem foi emitido e qual é o SHA-256 do PDF.`

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: CAMINHO_VERIFICAR },
  ...redes(TITULO, DESCRICAO, CAMINHO_VERIFICAR),
}

export default function VerificarPage() {
  return (
    <>
      <h1 className="titulo-pagina">Conferir um certificado</h1>
      <p className="abertura mt-3 max-w-texto">
        Digite o código do certificado do Prêmio {NOME}. A consulta diz se ele é válido, a quem foi emitido e em qual categoria.
      </p>

      <Verificador />

      <Secao id="como" titulo="Como a conferência funciona">
        <Lista>
          <li>
            O código está no certificado, ao lado do QR code, com o nome {'“Código de verificação”'}. O QR code abre esta página com o código já
            preenchido.
          </li>
          <li>
            O certificado é emitido para o primeiro lugar de cada categoria e, no Grande Prêmio, também para o segundo e o terceiro.
            Ele vai ao e-mail institucional do gabinete. Quem não tem endereço publicado pela Câmara pode recebê-lo em outro endereço público que divulgue, ou pedir o arquivo pelo{' '}
            <Link href="/contato/" prefetch={false} className="ligacao">
              contato
            </Link>
            .{' '}
            <Link href={CAMINHO_PREMIO} prefetch={false} className="ligacao">
              Ver as regras e o resultado do prêmio
            </Link>
          </li>
          <li>
            A consulta não grava cookie nem dado no navegador; o código aparece só no endereço da página. Ela envia só o código e não pede nome nem
            e-mail.
          </li>
          <li>
            O prêmio mede atividade registrada nos dados abertos da Câmara, não mérito. O {NOME} é uma iniciativa independente, sem vínculo com a
            Câmara dos Deputados, partidos ou governo.
          </li>
        </Lista>
      </Secao>
    </>
  )
}
