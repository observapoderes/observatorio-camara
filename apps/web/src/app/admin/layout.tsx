import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { NOME } from '@/lib/config'

// Uso interno: fora dos buscadores, do sitemap e do menu público. Quem protege os dados é a API, não esta marcação.
export const metadata: Metadata = {
  title: `Administração | ${NOME}`,
  robots: { index: false, follow: false },
}

export default function AdminLayout({ children }: { children: ReactNode }) {
  return children
}
