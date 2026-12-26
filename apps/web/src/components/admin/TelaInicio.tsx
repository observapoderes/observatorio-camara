'use client'

import Link from 'next/link'
import { P, Secao } from '@/components/texto'
import { Aviso } from '@/components/ui'
import { Painel } from './Painel'

/** Entrada do painel: quem está fora vê o formulário de entrada; quem entrou, o caminho para cada painel. */
export default function TelaInicio() {
  return (
    <Painel titulo="Administração" atual="inicio">
      {({ estado }) => (
        <>
          {!estado.temPasskey && (
            <Aviso titulo="Cadastre uma passkey" className="mt-6 max-w-texto">
              <p>
                O painel ainda só abre com a senha. Com uma passkey, a entrada passa a ser pela digital, pelo rosto ou pelo PIN do aparelho.{' '}
                <Link href="/admin/acesso/" prefetch={false} className="ligacao">
                  Cadastrar uma passkey
                </Link>
                .
              </p>
            </Aviso>
          )}
          <Secao id="paineis" titulo="O que há aqui">
            <P>
              <Link href="/admin/newsletter/" prefetch={false} className="ligacao">
                Newsletter
              </Link>
              : inscritos, exclusão a pedido, edições guardadas e boletim avulso.
            </P>
            <P>
              <Link href="/admin/acesso/" prefetch={false} className="ligacao">
                Passkeys
              </Link>
              : cadastrar a deste aparelho e remover as que não são mais usadas.
            </P>
          </Secao>
        </>
      )}
    </Painel>
  )
}
