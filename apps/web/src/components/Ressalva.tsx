import Link from 'next/link'
import { Aviso } from '@/components/ui'
import { dataCurta } from '@/lib/formato'
import { PRELIMINAR } from '@/lib/config'

/** A ressalva que acompanha toda nota e todo ranking, com a data dos dados. */
export function Ressalva({ dadosAte, className = '' }: { dadosAte?: string | null; className?: string }) {
  return (
    <p className={`ressalva max-w-texto ${className}`}>
      Iniciativa independente, sem vínculo com a Câmara dos Deputados. O índice mede atividade registrada em dado oficial, sem juízo moral, ideológico ou
      eleitoral. {dadosAte ? `Dados até ${dataCurta(dadosAte)}.` : ''}
    </p>
  )
}

/** Aviso de versão preliminar; só aparece com `PRELIMINAR` ligado, e o padrão é desligado. */
export function AvisoPreliminar({ className = 'mt-6 max-w-texto' }: { className?: string }) {
  if (!PRELIMINAR) return null
  return (
    <Aviso className={className} titulo="Versão preliminar">
      <p>
        A metodologia está em revisão: notas e posições podem mudar.{' '}
        <Link href="/metodologia/" prefetch={false} className="ligacao">
          Ver a metodologia
        </Link>
      </p>
    </Aviso>
  )
}
