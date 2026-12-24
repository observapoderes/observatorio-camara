// As cinco dimensões da nota, com o nome na tela e o peso. Quem precisa de peso lê daqui.
import type { Dimensao } from './types'

export const DIMENSOES: readonly { chave: Dimensao; nome: string; peso: number; descricao: string }[] = [
  { chave: 'produtividade', nome: 'Produtividade', peso: 23, descricao: 'Proposições apresentadas e relatorias, pelo tempo de exercício' },
  { chave: 'efetividade', nome: 'Efetividade', peso: 27, descricao: 'Até onde avançaram na tramitação as propostas em que é o primeiro autor' },
  { chave: 'participacao', nome: 'Participação', peso: 23, descricao: 'Presença nos dias de sessão, nas votações nominais e nas reuniões de comissão' },
  { chave: 'fiscalizacao', nome: 'Fiscalização', peso: 15, descricao: 'Uso dos instrumentos de fiscalização' },
  { chave: 'cota', nome: 'Uso da cota', peso: 12, descricao: 'Gasto da cota parlamentar diante do limite do estado' },
]
