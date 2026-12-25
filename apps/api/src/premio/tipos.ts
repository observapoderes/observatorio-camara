/** O que o certificado mostra. É gravado na emissão e não muda depois. */
import type { CategoriaPremio, Premiado } from '../contrato'

export interface DadosCertificado {
  codigo: string
  edicao: { id: string; legislatura: number; titulo: string; periodo: { inicio: string; fim: string } }
  categoria: Pick<CategoriaPremio, 'id' | 'eixo' | 'titulo' | 'recorte' | 'concorrentes'>
  premiado: Pick<Premiado, 'deputadoId' | 'nome' | 'partido' | 'uf' | 'meses' | 'nota' | 'valor'>
  /**
   * A linha abaixo do nome, montada na emissão por `linhaDeCargo`: o cargo de quem estava em exercício na data oficial
   * do prêmio, ou o mandato exercido de quem não estava.
   */
  cargo: string
  metodologia: string
  /** Início do SHA-256 da apuração. */
  apuracao: string
  emitidoEm: string
}
