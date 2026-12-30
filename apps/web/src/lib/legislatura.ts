// Legislatura corrente: o site não faz conta de data nem escreve o número à mão.
// Tudo vem de GET /api/legislatura, lido uma vez no build (legislatura-build.ts).
// Este arquivo é puro (sem React, sem rede) para servir a componentes de servidor, de cliente e a testes.

import type { Fase, RespostaLegislatura } from './types'

export type { RespostaLegislatura }
export type FaseLegislatura = Fase
export type LegislaturaCorrente = RespostaLegislatura['corrente']
export type LegislaturaArquivada = RespostaLegislatura['arquivadas'][number]
export type StatusArquivo = LegislaturaArquivada['status']

/** Meses de exercício que dão posição numa legislatura inteira (fase plena). */
export const MESES_POSICAO_PLENA = 24

/** Uma legislatura dura 48 meses. */
export const MESES_DA_LEGISLATURA = 48

/** Data (AAAA-MM-DD) ou instante ISO: devolve o dia, em Brasília, no formato AAAA-MM-DD. */
export function diaDeBrasilia(valor: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(valor)) return valor
  const d = new Date(valor)
  if (Number.isNaN(d.getTime())) return valor.slice(0, 10)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

const DATA = /^\d{4}-\d{2}-\d{2}$/
const FASES: FaseLegislatura[] = ['registros', 'parcial', 'plena']

/** Confere o corpo de /api/legislatura. Sem número, datas e anos não há o que mostrar: lança erro, não inventa valor. */
export function lerRespostaLegislatura(corpo: unknown): RespostaLegislatura {
  const c = (corpo as { corrente?: Partial<LegislaturaCorrente> } | null)?.corrente
  if (!c || !Number.isInteger(c.numero) || (c.numero as number) < 1) throw new Error('a resposta não traz corrente.numero')
  if (typeof c.inicio !== 'string' || !DATA.test(c.inicio) || typeof c.fim !== 'string' || !DATA.test(c.fim)) throw new Error('a resposta não traz o início e o fim da legislatura corrente')
  if (!Array.isArray(c.anos) || c.anos.length === 0 || !c.anos.every(Number.isInteger)) throw new Error('a resposta não traz os anos da legislatura corrente')
  if (!c.fase || !FASES.includes(c.fase)) throw new Error('a resposta não traz a fase da legislatura corrente')
  const arquivadas = (corpo as { arquivadas?: LegislaturaArquivada[] }).arquivadas
  // Arquivada sem número, início ou fim publicaria "encerrada em undefined": o build para, como para a corrente.
  if (Array.isArray(arquivadas)) {
    for (const a of arquivadas) {
      if (!a || !Number.isInteger(a.numero) || a.numero < 1) throw new Error('uma legislatura arquivada veio sem número')
      if (typeof a.inicio !== 'string' || !DATA.test(a.inicio) || typeof a.fim !== 'string' || !DATA.test(a.fim)) throw new Error(`a ${a.numero}ª Legislatura arquivada veio sem início ou fim`)
    }
  }
  return {
    corrente: {
      numero: c.numero as number,
      inicio: c.inicio,
      fim: c.fim,
      anos: c.anos,
      rotulo: typeof c.rotulo === 'string' && c.rotulo ? c.rotulo : `${c.numero}ª Legislatura`,
      fase: c.fase,
      publicaNota: c.publicaNota !== false,
      mesesMinReferencia: typeof c.mesesMinReferencia === 'number' ? c.mesesMinReferencia : null,
      mesesMinPosicao: typeof c.mesesMinPosicao === 'number' ? c.mesesMinPosicao : null,
      notaAPartirDe: typeof c.notaAPartirDe === 'string' ? c.notaAPartirDe : '',
    },
    arquivadas: Array.isArray(arquivadas)
      ? arquivadas.map((a) => ({
          ...a,
          // Sem o status, o ranking final não é dado como congelado.
          status: a.status === 'encerrada' ? 'encerrada' : 'fechando',
          // A API manda a data (2027-02-21) ou o instante (2027-02-21T03:20:00.000Z): o site mostra sempre o dia de Brasília.
          fechadaEm: a.fechadaEm ? diaDeBrasilia(a.fechadaEm) : null,
          rankingSha256: a.rankingSha256 ?? null,
          csvSha256: a.csvSha256 ?? null,
          fechamentoPrevisto: a.fechamentoPrevisto ?? '',
        }))
      : [],
  }
}

type Periodo = Pick<LegislaturaCorrente, 'numero' | 'inicio' | 'fim'>

const MESES_EXTENSO = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** "2023-02-01" vira "1º de fevereiro de 2023"; "2027-01-31" vira "31 de janeiro de 2027". */
export function dataPorExtenso(iso: string): string {
  const p = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso)
  if (!p) return iso
  const dia = Number(p[3])
  return `${dia === 1 ? '1º' : dia} de ${MESES_EXTENSO[Number(p[2]) - 1]} de ${p[1]}`
}

/** O dia seguinte a uma data AAAA-MM-DD (UTC, sem fuso): "2027-01-31" vira "2027-02-01". */
export function diaSeguinte(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

const ano = (iso: string): string => iso.slice(0, 4)

/** "57ª Legislatura". */
export const rotuloLegislatura = (l: Pick<Periodo, 'numero'>): string => `${l.numero}ª Legislatura`

/** "2023–2027". */
export const anosEmTexto = (l: Pick<Periodo, 'inicio' | 'fim'>): string => `${ano(l.inicio)}–${ano(l.fim)}`

/** "57ª Legislatura (2023–2027)". */
export const rotuloComAnos = (l: Periodo): string => `${rotuloLegislatura(l)} (${anosEmTexto(l)})`

/** "1º de fevereiro de 2023 a 31 de janeiro de 2027". */
export const periodoPorExtenso = (l: Periodo): string => `${dataPorExtenso(l.inicio)} a ${dataPorExtenso(l.fim)}`

/** "de 1º de fevereiro de 2023 a 31/01/2027". */
export const periodoMisto = (l: Periodo): string => `de ${dataPorExtenso(l.inicio)} a ${l.fim.slice(8, 10)}/${l.fim.slice(5, 7)}/${l.fim.slice(0, 4)}`

/** "2023 a 2027". */
export const intervaloDeAnos = (l: Pick<LegislaturaCorrente, 'anos'>): string => `${l.anos[0]} a ${l.anos[l.anos.length - 1]}`

/** Anos da legislatura, do mais antigo ao mais recente. */
export const listaDeAnos = (l: Pick<LegislaturaCorrente, 'anos'>): number[] => [...l.anos]

/** Meses de exercício da régua de referência, em texto: "12 meses". Sem régua (início de legislatura), um texto neutro. */
export const textoReguaReferencia = (l: Pick<LegislaturaCorrente, 'mesesMinReferencia'>): string =>
  l.mesesMinReferencia === null ? 'o tempo mínimo de exercício da fase atual' : `${l.mesesMinReferencia} meses`

// ---- Arquivo: endereços num só lugar -------------------------------------------------------------

/** Página da lista das legislaturas arquivadas. */
export const CAMINHO_LEGISLATURAS = '/legislatura/'

/** Página do arquivo de uma legislatura encerrada (ranking final). */
export const caminhoArquivo = (numero: number): string => `/legislatura/${numero}/`
/** Página de um deputado dentro do arquivo. */
export const caminhoArquivoDeputado = (numero: number, codigo: string | number): string => `/legislatura/${numero}/deputado/${codigo}/`
/** Dados (planilha final) dentro do arquivo. */
export const caminhoArquivoDados = (numero: number): string => `/legislatura/${numero}/dados/`
/** Planilha da legislatura pedida, servida pela API (a corrente, sem número). */
export const caminhoCsv = (numero?: number): string => (numero === undefined ? '/api/ranking.csv' : `/api/ranking.csv?legislatura=${numero}`)

/** A legislatura arquivada mais recente (a imediatamente anterior à corrente), ou null se não houver. */
export function legislaturaAnterior(r: Pick<RespostaLegislatura, 'corrente' | 'arquivadas'>): LegislaturaArquivada | null {
  const antes = r.arquivadas.filter((a) => a.numero < r.corrente.numero).sort((a, b) => b.numero - a.numero)
  return antes[0] ?? null
}

/** "Resultado final da 57ª Legislatura", ou "Ranking da 57ª Legislatura, em fechamento" enquanto o ranking final não foi congelado. */
export const rotuloDoArquivo = (a: Pick<LegislaturaArquivada, 'numero' | 'status'>): string =>
  a.status === 'fechando' ? `Ranking da ${rotuloLegislatura(a)}, em fechamento` : `Resultado final da ${rotuloLegislatura(a)}`

/** Dia do congelamento: o real, depois de feito; o previsto, enquanto o ranking final está em fechamento. */
export const dataDoFechamento = (a: Pick<LegislaturaArquivada, 'fechadaEm' | 'fechamentoPrevisto'>): string | null => a.fechadaEm ?? (a.fechamentoPrevisto || null)

/** Em começo de legislatura (sem nota): o ranking e a posição não existem ainda. */
export const semNota = (l: Pick<LegislaturaCorrente, 'publicaNota'>): boolean => !l.publicaNota

/** Fase parcial: há nota, com régua menor que a normal. */
export const notaParcial = (l: Pick<LegislaturaCorrente, 'fase'>): boolean => l.fase === 'parcial'

/** O que a API de um pedido sem `?legislatura=` diz sobre si, para comparar com o que o build assumiu. */
export interface EnvelopeLegislatura {
  legislatura?: number | null
  fase?: FaseLegislatura | null
  publicaNota?: boolean | null
}

/** A resposta é de outra legislatura ou fase que a do build? Sem os campos (API antiga), não há divergência. */
export function divergeDoBuild(l: Pick<LegislaturaCorrente, 'numero' | 'fase'>, e: EnvelopeLegislatura | null | undefined): boolean {
  if (!e) return false
  if (typeof e.legislatura === 'number' && e.legislatura !== l.numero) return true
  return typeof e.fase === 'string' && e.fase !== l.fase
}

// ---- Textos da troca de legislatura (TEXTOS-VIRADA.md) -------------------------------------------

type Datas = Pick<LegislaturaCorrente, 'numero' | 'inicio' | 'notaAPartirDe'>
type Anterior = Pick<LegislaturaArquivada, 'numero' | 'status'>

const dataDaNota = (l: Pick<LegislaturaCorrente, 'notaAPartirDe'>): string => (l.notaAPartirDe ? dataPorExtenso(l.notaAPartirDe) : 'a data prevista')

/** Item 1: título do aviso da página inicial na fase de registros. */
export const tituloAvisoRegistros = (l: Datas): string => `Notas da ${rotuloLegislatura(l)} saem em ${dataDaNota(l)}`

/** Item 1: parágrafo do aviso. O link para a legislatura anterior é montado pela tela (o rótulo muda com o status). */
export const paragrafoAvisoRegistros = (l: Datas): string =>
  `A ${rotuloLegislatura(l)} começou em ${dataPorExtenso(l.inicio)}. Nos seis primeiros meses, o site mostra só os registros de cada deputado: votos, proposições, relatorias, gastos e comissões. Com poucos meses, a comparação entre deputados seria frágil.`

/** Item 2: aviso da página inicial na fase parcial. */
export const avisoParcial = (l: Datas): string =>
  `Desde ${dataDaNota(l)}, a nota da ${rotuloLegislatura(l)} é publicada como parcial: conta os registros a partir de ${dataPorExtenso(l.inicio)} e compara os deputados com 6 meses ou mais de exercício.`

export const ROTULO_NOTA_PARCIAL = 'Nota parcial'

/** Item 3: texto de ajuda do rótulo "Nota parcial". */
export const ajudaNotaParcial = (l: Pick<LegislaturaCorrente, 'inicio'>): string =>
  `Conta os registros desde ${dataPorExtenso(l.inicio)} e compara quem tem 6 meses ou mais de exercício. Vale até a legislatura completar 12 meses.`

/** Item 4: frase no lugar da nota no perfil. */
export const fraseSemNotaNoPerfil = (l: Datas): string =>
  `A nota da ${rotuloLegislatura(l)} sai em ${dataDaNota(l)}. Até lá, esta página mostra só os registros do mandato: votos, proposições, relatorias, gastos e comissões.`

/** Item 4: texto do link para a nota na legislatura anterior. */
export const textoLinkNotaAnterior = (a: Pick<LegislaturaArquivada, 'numero'>): string => `Ver a nota na ${rotuloLegislatura(a)}`

/** Item 5: perfil com nota e sem posição. */
export const fraseSemPosicao = (mesesMinPosicao: number): string =>
  `Sem posição: entra na ordem só quem tem ao menos ${mesesMinPosicao} meses de exercício nesta legislatura.`

/** Item 6: título e frase do comparar vazio. A frase termina antes do link para o arquivo. */
export const TITULO_COMPARAR_VAZIO = 'Ainda não há nota para comparar'
export const fraseCompararVazio = (l: Datas, a: Pick<LegislaturaArquivada, 'status'> | null): string =>
  a
    ? `A comparação volta em ${dataDaNota(l)}, quando sai a primeira nota da ${rotuloLegislatura(l)}; o ranking ${a.status === 'fechando' ? 'da anterior, ainda em fechamento,' : 'final da anterior'} está no`
    : `A comparação volta em ${dataDaNota(l)}, quando sai a primeira nota da ${rotuloLegislatura(l)}.`
/** Item 6: texto do link. */
export const textoLinkArquivo = (a: Pick<LegislaturaArquivada, 'numero'>): string => `arquivo da ${rotuloLegislatura(a)}`
/** Item 9: dados. */
export const fraseDadosSemNota = (l: Datas): string =>
  `Até ${dataDaNota(l)}, a planilha da ${rotuloLegislatura(l)} traz só os registros de cada deputado, e as colunas de nota ficam em branco.`
export const fraseDadosPlanilhaFinal = (a: Anterior, dataFechamento: string): string =>
  `A planilha final da ${rotuloLegislatura(a)} foi congelada em ${dataPorExtenso(dataFechamento)} e tem o código SHA-256 abaixo, que muda se qualquer número do arquivo mudar.`
export const textoLinkPlanilhaFinal = (a: Anterior): string => `Baixar a planilha final da ${rotuloLegislatura(a)} (CSV)`

/** Item 16: aviso do arquivo em fechamento (usado pela S3; fica aqui para o texto ser um só). */
export const avisoArquivoEmFechamento = (a: Pick<LegislaturaArquivada, 'numero' | 'fim' | 'fechamentoPrevisto'>): string =>
  `A ${rotuloLegislatura(a)} terminou em ${dataPorExtenso(a.fim)}. Os números desta página ainda podem mudar: a Câmara leva alguns dias para lançar os últimos registros.${a.fechamentoPrevisto ? ` O ranking final é congelado a partir de ${dataPorExtenso(a.fechamentoPrevisto)}.` : ''}`

// ---- Arquivo (S3): textos dos itens 10, 11 e 12 -------------------------------------------------

/** Os anos civis que a legislatura toca, do primeiro ao último: 2023 a 2027 na 57ª. */
export const anosDoPeriodo = (l: Pick<Periodo, 'inicio' | 'fim'>): number[] => {
  const de = Number(l.inicio.slice(0, 4))
  const ate = Number(l.fim.slice(0, 4))
  return Array.from({ length: Math.max(1, ate - de + 1) }, (_, i) => de + i)
}

/** Meses de exercício da régua de referência numa legislatura inteira (fase plena). */
export const MESES_REFERENCIA_PLENA = 12

/**
 * A legislatura arquivada com o formato da corrente, para as telas que já leem `useLegislatura()`
 * (ranking, perfil, abas) mostrarem a legislatura do arquivo: fase plena, com nota e régua de posição.
 */
export function comoCorrente(a: LegislaturaArquivada): LegislaturaCorrente {
  return {
    numero: a.numero,
    inicio: a.inicio,
    fim: a.fim,
    anos: anosDoPeriodo(a),
    rotulo: rotuloLegislatura(a),
    fase: 'plena',
    publicaNota: true,
    mesesMinReferencia: MESES_REFERENCIA_PLENA,
    mesesMinPosicao: MESES_POSICAO_PLENA,
    notaAPartirDe: '',
  }
}

/** Soma meses a uma data AAAA-MM-DD, sempre no dia 1º ou no mesmo dia do mês (UTC, sem fuso). */
export function somarMeses(iso: string, meses: number): string {
  const d = new Date(`${iso.slice(0, 10)}T00:00:00Z`)
  d.setUTCMonth(d.getUTCMonth() + meses)
  return d.toISOString().slice(0, 10)
}

/** Item 10: título da página do arquivo. Em fechamento não é "resultado final". */
export const tituloDoArquivo = (a: Pick<LegislaturaArquivada, 'numero' | 'inicio' | 'fim' | 'status'>): string =>
  `${rotuloComAnos(a)}: ${a.status === 'fechando' ? 'ranking em fechamento' : 'resultado final'}`

/** Item 10: abertura. Em fechamento, só o que já vale (o congelamento ainda não houve). */
export const aberturaDoArquivo = (a: Pick<LegislaturaArquivada, 'numero' | 'fim' | 'status' | 'fechadaEm'>): string => {
  const base = `Este é o arquivo da ${rotuloLegislatura(a)} da Câmara, encerrada em ${dataPorExtenso(a.fim)}. Reúne o ranking final, a página de cada deputado e a planilha.`
  if (a.status !== 'encerrada' || !a.fechadaEm) return `${base} Todos os números vêm dos dados abertos da Câmara dos Deputados.`
  return `${base} O Observatório calculou o ranking com os registros até ${dataPorExtenso(a.fim)} e o congelou em ${dataPorExtenso(a.fechadaEm)}, depois do prazo para a Câmara lançar os últimos registros do período. Os números daqui não mudam mais. Todos vêm dos dados abertos da Câmara dos Deputados.`
}

/** Item 10: topo de cada página arquivada de deputado (ranking final já congelado). */
export const topoDeputadoArquivado = (a: Pick<LegislaturaArquivada, 'numero' | 'inicio' | 'fim'>, dataFechamento: string): string =>
  `Esta página mostra os números finais da ${rotuloComAnos(a)}, congelados em ${dataPorExtenso(dataFechamento)}, e não é mais atualizada.`

/** Item 11. */
export const TITULO_LEGISLATURAS = 'Legislaturas'
export const FRASE_LEGISLATURAS =
  'Cada legislatura encerrada fica aqui como arquivo, com o ranking final, a página de cada deputado e a planilha; a legislatura em andamento é a que aparece no resto do site.'

/** Frase da página curta de quem só está no arquivo, no tom do site. */
export const fraseForaDeExercicio = (corrente: Pick<LegislaturaCorrente, 'numero'>): string => `não está em exercício na ${rotuloLegislatura(corrente)}.`

/** Entrada do histórico de correções que aparece sozinha quando existe legislatura arquivada. */
export function textoTrocaDeLegislatura(corrente: Datas, anterior: Pick<LegislaturaArquivada, 'numero' | 'fim'>) {
  const N = rotuloLegislatura(corrente)
  const A = rotuloLegislatura(anterior)
  const nota = dataDaNota(corrente)
  const fim = dataPorExtenso(anterior.fim)
  return {
    mudou: {
      antes: `A ${N} começou e o ranking recomeçou: só contam os registros a partir de ${dataPorExtenso(corrente.inicio)}. Até ${nota}, o site mostra os registros de cada deputado, sem nota nem posição. A ${A} passou para o arquivo, em `,
      depois: '.',
    },
    porque: `A nota avalia uma legislatura por vez, e a ${A} terminou em ${fim}. A primeira nota espera alguns meses porque, com pouco registro, a comparação entre deputados seria frágil.`,
    efeito: `A troca não altera as notas da ${A}: o ranking final conta os registros até ${fim} e fica no arquivo. A fórmula e os pesos são os mesmos.`,
  }
}
