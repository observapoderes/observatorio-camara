'use client'

import type { CSSProperties } from 'react'
import { CENTRO_DA_MARCA, DESTAQUE, RAIOS_MEDIO } from '@/lib/marca-desenho'

/**
 * Símbolo de 27 raios desenhado em linha, para 32 px ou mais (DESIGN.md, seção 1). O de 513 cadeiras existe só como
 * arquivo: em linha pesaria 27 KB em toda página. Quando aparece, os 27 raios
 * saem do centro em sequência, no mesmo ritmo da assinatura do cabeçalho. Sem script, ou com movimento reduzido,
 * aparece inteiro. `branca` é a versão de uma cor, para foto e fundo verde; `cor` mantém o raio do DF em destaque.
 */
export default function Simbolo({ versao = 'cor', className = '' }: { versao?: 'cor' | 'branca'; className?: string }) {
  const cor = (uf: string) => (versao === 'branca' ? '#fff' : uf === DESTAQUE ? 'var(--brasil)' : 'var(--marca)')
  return (
    <svg viewBox="0 0 240 240" width={64} height={64} aria-hidden="true" focusable="false" className={`marca-monta ${className}`.trim()} style={{ '--centro-marca': CENTRO_DA_MARCA } as CSSProperties}>
      {RAIOS_MEDIO.map((r, i) => (
        <path key={r.uf} className="marca-raio" style={{ '--i': i } as CSSProperties} fill={cor(r.uf)} d={r.d} />
      ))}
    </svg>
  )
}
