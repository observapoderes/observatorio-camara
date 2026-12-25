import type { ReactNode } from 'react'

/**
 * Par de termo e valor de uma `<dl>`, com fio de 1 px em cima. Empilhado (padrão), o termo é legenda: serve à coluna
 * de metadados. `emLinha` põe o termo à esquerda, em peso 600, a partir de 640 px: serve à regra e à ficha lidas de cima a baixo.
 */
/** SHA-256 em monoespaçada de 14 px. A quebra de linha fica na metade: 32 e 32 caracteres, que cabem em 390 px. */
export function Hash({ valor }: { valor: string }) {
  const meio = Math.ceil(valor.length / 2)
  return (
    <code className="text-[14px] leading-5 [overflow-wrap:anywhere]" style={{ fontFamily: 'ui-monospace, Menlo, Consolas, monospace' }}>
      {valor.slice(0, meio)}
      <wbr />
      {valor.slice(meio)}
    </code>
  )
}

export default function Dado({ termo, children, emLinha = false }: { termo: string; children: ReactNode; emLinha?: boolean }) {
  return (
    <div className={`border-t border-linha py-3 ${emLinha ? 'sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-x-6' : ''}`.trim()}>
      <dt className={emLinha ? 'text-[14px] font-semibold leading-[25px] [font-stretch:88%]' : 'legenda'}>{termo}</dt>
      <dd className={emLinha ? 'corpo' : 'tabela mt-0.5'}>{children}</dd>
    </div>
  )
}
