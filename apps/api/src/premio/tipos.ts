/** O que o certificado mostra. É gravado na emissão e não muda depois. */
import type { CategoriaPremio, Premiado } from '../contrato'

export interface DadosCertificado {
  codigo: string
  edicao: { id: string; legislatura: number; titulo: string; periodo: { inicio: string; fim: string } }
  categoria: Pick<CategoriaPremio, 'id' | 'eixo' | 'titulo' | 'recorte' | 'concorrentes'>
  premiado: Pick<Premiado, 'deputadoId' | 'nome' | 'partido' | 'uf' | 'meses' | 'nota' | 'valor'> & {
    /** Só nos certificados de segundo e terceiro lugar do Grande Prêmio. Ausente quer dizer primeiro lugar. */
    lugar?: 2 | 3
  }
  /**
   * A linha abaixo do nome, montada na emissão por `linhaDeCargo`: o cargo de quem estava em exercício na data oficial
   * do prêmio, ou o mandato exercido de quem não estava. Quem não estava em exercício mas segue com o mandato sai como
   * "Deputado Federal licenciado pelo Acre, ABC" (ou "afastado"), e não como quem exerceu o mandato, no passado.
   */
  cargo: string
  /**
   * O tratamento acima do nome de quem não estava em exercício na data oficial, lido na emissão do histórico oficial de
   * situação por `tratamentoForaDoExercicio`: "Deputado entre 2023 e 2025", "Deputada licenciada".
   * Ausente para quem estava em exercício e quando o histórico não permite afirmar: aí vale a linha de cargo.
   */
  tratamento?: string
  metodologia: string
  /** Início do SHA-256 da apuração. */
  apuracao: string
  emitidoEm: string
}
