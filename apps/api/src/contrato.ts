/**
 * Contrato da API pública. O site tem uma cópia destes tipos em apps/web/src/lib/types.ts;
 * tests/contrato.test.ts falha se as duas divergirem.
 *
 * Datas em AAAA-MM-DD, instantes em ISO UTC, dinheiro em reais, notas de 0 a 100 com uma casa.
 * Na fase de registros (seis primeiros meses da legislatura) nota, posição, faixa e dimensões vêm nulas.
 */

export type Fase = 'registros' | 'parcial' | 'plena'
export type Etapa = 0 | 1 | 2 | 3 | 4
export type Dimensao = 'produtividade' | 'efetividade' | 'participacao' | 'fiscalizacao' | 'cota'

/** Vai em toda resposta que depende de legislatura. */
export interface Envelope {
  legislatura: number
  fase: Fase
  publicaNota: boolean
  /** Nulo na legislatura corrente. */
  arquivo: { status: 'fechando' | 'encerrada'; fechadaEm: string | null; rankingSha256: string | null; csvSha256: string | null } | null
}

/** Uma linha do ranking. */
export interface Avaliacao {
  deputadoId: number
  nome: string
  partido: string
  uf: string
  fotoUrl: string | null
  /** Titular, Suplente ou Efetivado, como a Câmara informa. */
  condicao: string | null
  emExercicio: boolean
  /** Primeiro e último dia de exercício na legislatura; `ultimoDia` nulo para quem segue no cargo. */
  primeiroDia: string
  ultimoDia: string | null
  meses: number
  nota: number | null
  posicao: number | null
  /** Onde a posição cai em 90% das simulações, da melhor para a pior. */
  faixa: [number, number] | null
  dimensoes: Record<Dimensao, number> | null
  // Contagens que sustentam a nota.
  proposicoes: number
  aprovadas: number
  normas: number
  relatorias: number
  /** Percentuais de 0 a 100, uma casa; nulos sem base para calcular. */
  presenca: number | null
  votacoes: number | null
  comissoes: number | null
  fiscalizacao: number
  /** Gasto da cota sobre o limite do estado no período, em %; pode passar de 100. */
  cotaUso: number | null
  cotaGasto: number
  discursos: number
}

export interface RespostaRanking extends Envelope {
  metodologia: string | null
  /** Instante do cálculo; nulo enquanto não houver ranking. */
  calculadoEm: string | null
  /** Último dia coberto pelos dados. */
  dadosAte: string | null
  total: number
  /** Quantos têm posição: é o denominador de "12º de 473". */
  comPosicao: number
  data: Avaliacao[]
}

export interface RespostaDeputado extends Avaliacao, Envelope {
  metodologia: string | null
  calculadoEm: string | null
  dadosAte: string | null
  comPosicao: number
  /** Nota sem o encolhimento, só para conferência. */
  notaBruta: number | null
  /** Média de cada dimensão entre quem tem posição. */
  medias: Record<Dimensao, number> | null
  detalhe: {
    exercicio: { de: string; ate: string; aberto: boolean }[]
    /** Percentis das duas partes da produtividade. */
    partes: { autoria: number; relatorias: number } | null
    autoria: { total: number; primeiroAutor: number; homenagens: number; pontos: number; porTipo: Record<string, number> }
    /** Propostas como primeiro autor em cada etapa da tramitação (0 a 4). */
    etapas: Record<Etapa, number>
    participacao: {
      dias: number; diasPresente: number; diasJustificados: number
      votacoes: number; votou: number
      reunioes: number; reunioesPresente: number
    }
    fiscalizacao: { chave: string; rotulo: string; total: number }[]
    cota: { gasto: number; limite: number; divulgacao: number; ultimoMes: string | null; porTipo: { tipo: string; total: number }[] }
    tribuna: { total: number; porTipo: { tipo: string; total: number }[] }
    cargos: { cargo: string; orgao: string; nome: string; inicio: string | null; fim: string | null }[]
  }
  perfil: {
    nomeCivil: string | null
    nascimento: { municipio: string | null; uf: string | null }
    escolaridade: string | null
    email: string | null
    gabinete: string | null
    paginaOficial: string
  }
}

/** Listas do perfil. `pagina` começa em 1; `porPagina` vai até 100 (padrão 20). */
export interface Lista<T> extends Pick<Envelope, 'legislatura'> {
  total: number
  pagina: number
  porPagina: number
  /** Endereço da fonte oficial e quando foi coletada. */
  fonte: string
  coletadoEm: string | null
  data: T[]
}

/** GET /api/deputado/:id/proposicoes?tipo=PL&etapa=2 */
export interface ItemProposicao {
  id: number
  titulo: string
  ementa: string
  data: string
  tipo: string
  primeiroAutor: boolean
  proponentes: number
  homenagem: boolean
  situacao: string | null
  etapa: Etapa
  etapaRotulo: string
  evidencia: { data: string | null; descricao: string } | null
  url: string
}

/** GET /api/deputado/:id/relatorias */
export interface ItemRelatoria { id: number; titulo: string; ementa: string; data: string; pareceres: number; url: string }

/** GET /api/deputado/:id/votacoes?ano=2026 */
export interface ItemVotacao {
  id: string
  data: string
  descricao: string
  materia: string | null
  ementa: string | null
  /** Sim, Não, Abstenção, Obstrução, Presidiu, Voto secreto, Sem registro de voto, Justificada ou Impedido (art. 17). */
  voto: string
  resultado: 'aprovada' | 'rejeitada' | null
  url: string
}
export interface RespostaVotacoes extends Lista<ItemVotacao> { ano: number; resumo: Record<string, number> }

/** GET /api/deputado/:id/comissoes */
export interface ItemComissao { orgaoId: number; sigla: string; nome: string; cargo: string; inicio: string | null; fim: string | null; ativo: boolean }

/** GET /api/deputado/:id/fiscalizacao */
export interface ItemFiscalizacao { id: number; instrumento: string; titulo: string; ementa: string; data: string; proponentes: number; url: string }

/** GET /api/deputado/:id/discursos?ano=2026 */
export interface ItemDiscurso { data: string; tipo: string; fase: string | null; sumario: string | null; url: string | null }

/** GET /api/deputado/:id/despesas?ano=2026&tipo=... */
export interface ItemDespesa { ano: number; mes: number; data: string | null; tipo: string; fornecedor: string; cnpj: string | null; valor: number; glosa: number; url: string | null }
export interface RespostaDespesas extends Lista<ItemDespesa> {
  ano: number
  resumo: {
    gasto: number
    limite: number
    porTipo: { tipo: string; total: number; notas: number }[]
    porMes: { mes: number; total: number; limite: number }[]
    fornecedores: { nome: string; cnpj: string | null; total: number; notas: number }[]
  }
}

/** GET /api/legislatura */
export interface RespostaLegislatura {
  corrente: {
    numero: number; inicio: string; fim: string; anos: number[]; rotulo: string; fase: Fase; publicaNota: boolean
    mesesMinReferencia: number | null
    mesesMinPosicao: number | null
    notaAPartirDe: string
  }
  arquivadas: {
    numero: number; inicio: string; fim: string; status: 'fechando' | 'encerrada'; fechadaEm: string | null
    rankingSha256: string | null; csvSha256: string | null; fechamentoPrevisto: string
  }[]
}

/** GET /api/fontes: o que foi coletado, de onde e quando. */
export interface RespostaFontes extends Pick<Envelope, 'legislatura'> {
  data: { fonte: string; url: string | null; coletadoEm: string; publicadoEm: string | null; linhas: number }[]
}

export type EixoPremio = 'geral' | 'regiao' | 'estado' | 'dimensao'

/** Um lugar no pódio. Notas, meses e situação são os da data oficial do prêmio, não os de hoje. */
export interface Premiado {
  lugar: number
  deputadoId: number
  nome: string
  partido: string
  uf: string
  fotoUrl: string | null
  emExercicio: boolean
  meses: number
  nota: number
  posicaoGeral: number
  faixa: [number, number] | null
  /** O que ordena a categoria: a nota do índice ou a da dimensão. */
  valor: number
}

export interface CategoriaPremio {
  id: string
  eixo: EixoPremio
  titulo: string
  descricao: string
  /** UF, sigla da região ou chave da dimensão; nulo na categoria geral. */
  recorte: string | null
  concorrentes: number
  /** Até três lugares; o primeiro é quem recebe o prêmio. No Grande Prêmio, o segundo e o terceiro também recebem certificado. */
  podio: Premiado[]
}

/** GET /api/premio?legislatura=57. Responde 404 enquanto o resultado não estiver divulgado. */
export interface RespostaPremio extends Pick<Envelope, 'legislatura'> {
  edicao: string
  titulo: string
  periodo: { inicio: string; fim: string }
  metodologia: string
  apuradoEm: string
  divulgadoEm: string
  /** SHA-256 da apuração (categorias e população). */
  sha256: string
  mesesMinReferencia: number
  mesesMinPremio: number
  populacao: { avaliados: number; referencia: number; concorrentes: number }
  categorias: CategoriaPremio[]
  /**
   * Certificados revogados depois da divulgação; vazio quando não há. No Grande Prêmio, `lugar` diz de qual. A revogação não refaz
   * o resultado: o pódio continua o da apuração, e a página marca a categoria com a data e o motivo. Fica fora do SHA-256.
   */
  revogados: CertificadoRevogado[]
  /** A planilha do resultado, em GET /api/premio.csv; ausente quando a edição não tem. O SHA-256 é o do arquivo. */
  planilha?: { sha256: string }
}

export interface CertificadoRevogado {
  /** O `id` da categoria. */
  categoria: string
  /** 1, 2 ou 3; ausente em resposta de API anterior ao campo, quando só o primeiro lugar tinha certificado. */
  lugar?: number
  codigo: string
  revogadoEm: string
  /** Texto público, escrito por quem revogou. */
  motivo: string
}

/** GET /api/premio/certificado/:codigo */
export interface RespostaCertificado {
  codigo: string
  /**
   * `adulterado`: o registro deste código não confere com o selo de integridade gravado na emissão. Só aparece em API
   * com o selo ligado; os outros campos vêm como estão no registro e não devem ser considerados.
   */
  situacao: 'valido' | 'revogado' | 'adulterado'
  revogadoEm: string | null
  motivo: string | null
  /** `sha256` é o da apuração da edição, o mesmo de /api/premio; ausente em resposta de API anterior ao campo. */
  edicao: { id: string; titulo: string; periodo: { inicio: string; fim: string }; sha256?: string }
  categoria: { id: string; titulo: string }
  /** 1, 2 ou 3; ausente em resposta de API anterior ao campo. O segundo e o terceiro só existem no Grande Prêmio. */
  lugar?: number
  premiado: { deputadoId: number; nome: string; partido: string; uf: string }
  valor: number
  emitidoEm: string
  /** SHA-256 do PDF entregue ao gabinete. */
  pdfSha256: string
}
