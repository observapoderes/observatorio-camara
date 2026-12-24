/**
 * Arquivos anuais em lote da Câmara (https://dadosabertos.camara.leg.br/swagger/api.html?tab=staticfile).
 *
 * Cada arquivo é baixado só se mudou na fonte e importado inteiro numa transação:
 * as linhas daquele ano são trocadas de uma vez, e uma falha deixa as anteriores.
 */
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { createInflateRaw } from 'node:zlib'
import type { BancoFontes } from './banco'
import { registrarColeta, ultimaColeta } from './banco'
import { textoSemCpf } from './cpf'
import { idDaUri, inteiro, lerCsv, vazioNulo } from './csv'

export const ARQUIVOS_URL = 'https://dadosabertos.camara.leg.br/arquivos'
export const COTA_URL = 'https://www.camara.leg.br/cotas'

type Linha = Record<string, string>
type Valor = string | number | null

interface Importacao {
  /** Nome do arquivo na fonte, sem ano nem extensão. */
  nome: string
  tabela: string
  colunas: string[]
  /** `ano`: um arquivo por ano; `legislatura`: um por legislatura; `unico`: um só. */
  por: 'ano' | 'legislatura' | 'unico'
  /** Condição que separa, na tabela, as linhas deste arquivo das de outros. */
  recorte?: string
  /** Colunas que o arquivo precisa ter: mudança na fonte para a coleta em vez de gravar nulo. */
  exige: string[]
  linha(l: Linha, ano: number): Valor[] | null
}

const semHora = (v: string | undefined): string | null => vazioNulo(v)?.slice(0, 10) ?? null

export const IMPORTACOES: Importacao[] = [
  {
    nome: 'proposicoes', tabela: 'proposicoes', por: 'ano',
    colunas: ['id', 'arquivo_ano', 'sigla', 'cod_tipo', 'numero', 'ano', 'ementa', 'apresentacao', 'principal_id', 'anterior_id', 'posterior_id', 'relator_id', 'orgao', 'situacao_id', 'situacao', 'tramitacao_id', 'tramitacao', 'despacho', 'apreciacao', 'status_em'],
    exige: ['id', 'siglaTipo', 'codTipo', 'dataApresentacao', 'uriPropPrincipal', 'ultimoStatus_idSituacao'],
    linha: (l, ano) => {
      const id = inteiro(l.id)
      if (!id) return null
      return [
        id, ano, l.siglaTipo.trim(), inteiro(l.codTipo), inteiro(l.numero), inteiro(l.ano), vazioNulo(l.ementa), vazioNulo(l.dataApresentacao),
        idDaUri(l.uriPropPrincipal), idDaUri(l.uriPropAnterior), idDaUri(l.uriPropPosterior), idDaUri(l.ultimoStatus_uriRelator),
        vazioNulo(l.ultimoStatus_siglaOrgao), inteiro(l.ultimoStatus_idSituacao), vazioNulo(l.ultimoStatus_descricaoSituacao),
        inteiro(l.ultimoStatus_idTipoTramitacao), vazioNulo(l.ultimoStatus_descricaoTramitacao), vazioNulo(l.ultimoStatus_despacho)?.slice(0, 600) ?? null,
        vazioNulo(l.ultimoStatus_apreciacao), vazioNulo(l.ultimoStatus_dataHora),
      ]
    },
  },
  {
    nome: 'proposicoesAutores', tabela: 'autores', por: 'ano',
    colunas: ['proposicao_id', 'arquivo_ano', 'deputado_id', 'tipo_autor', 'nome', 'ordem', 'proponente'],
    exige: ['idProposicao', 'idDeputadoAutor', 'ordemAssinatura', 'proponente'],
    linha: (l, ano) => {
      const id = inteiro(l.idProposicao)
      return id ? [id, ano, inteiro(l.idDeputadoAutor), vazioNulo(l.tipoAutor), vazioNulo(l.nomeAutor), inteiro(l.ordemAssinatura), inteiro(l.proponente)] : null
    },
  },
  {
    nome: 'proposicoesTemas', tabela: 'temas', por: 'ano',
    colunas: ['proposicao_id', 'arquivo_ano', 'tema'],
    exige: ['uriProposicao', 'tema'],
    linha: (l, ano) => {
      const id = idDaUri(l.uriProposicao)
      return id && l.tema ? [id, ano, l.tema.trim()] : null
    },
  },
  {
    nome: 'votacoes', tabela: 'votacoes', por: 'ano',
    colunas: ['id', 'arquivo_ano', 'data', 'data_hora', 'orgao_id', 'orgao', 'evento_id', 'aprovacao', 'sim', 'nao', 'outros', 'descricao', 'apresentada_id', 'apresentada'],
    exige: ['id', 'data', 'siglaOrgao', 'aprovacao', 'descricao', 'ultimaApresentacaoProposicao_idProposicao', 'ultimaApresentacaoProposicao_descricao'],
    linha: (l, ano) => (l.id ? [
      l.id, ano, l.data, vazioNulo(l.dataHoraRegistro), inteiro(l.idOrgao), vazioNulo(l.siglaOrgao), inteiro(l.idEvento) || null,
      inteiro(l.aprovacao), inteiro(l.votosSim), inteiro(l.votosNao), inteiro(l.votosOutros), vazioNulo(l.descricao),
      inteiro(l.ultimaApresentacaoProposicao_idProposicao) || null, vazioNulo(l.ultimaApresentacaoProposicao_descricao)?.slice(0, 1500) ?? null,
    ] : null),
  },
  {
    nome: 'votacoesVotos', tabela: 'votos', por: 'ano',
    colunas: ['votacao_id', 'arquivo_ano', 'deputado_id', 'voto', 'partido'],
    exige: ['idVotacao', 'voto', 'deputado_id'],
    linha: (l, ano) => {
      const dep = inteiro(l.deputado_id)
      return dep ? [l.idVotacao, ano, dep, vazioNulo(l.voto), vazioNulo(l.deputado_siglaPartido)] : null
    },
  },
  {
    nome: 'votacoesObjetos', tabela: 'votacao_proposicoes', por: 'ano', recorte: `papel = 'objeto'`,
    colunas: ['votacao_id', 'arquivo_ano', 'proposicao_id', 'papel', 'titulo', 'ementa'],
    exige: ['idVotacao', 'proposicao_id'],
    linha: (l, ano) => {
      const p = inteiro(l.proposicao_id)
      return p ? [l.idVotacao, ano, p, 'objeto', vazioNulo(l.proposicao_titulo), vazioNulo(l.proposicao_ementa)?.slice(0, 500) ?? null] : null
    },
  },
  {
    nome: 'votacoesProposicoes', tabela: 'votacao_proposicoes', por: 'ano', recorte: `papel = 'afetada'`,
    colunas: ['votacao_id', 'arquivo_ano', 'proposicao_id', 'papel', 'titulo', 'ementa'],
    exige: ['idVotacao', 'proposicao_id'],
    linha: (l, ano) => {
      const p = inteiro(l.proposicao_id)
      return p ? [l.idVotacao, ano, p, 'afetada', vazioNulo(l.proposicao_titulo), vazioNulo(l.proposicao_ementa)?.slice(0, 500) ?? null] : null
    },
  },
  {
    nome: 'votacoesOrientacoes', tabela: 'orientacoes', por: 'ano',
    colunas: ['votacao_id', 'arquivo_ano', 'bancada', 'orientacao'],
    exige: ['idVotacao', 'siglaBancada', 'orientacao'],
    linha: (l, ano) => (l.siglaBancada ? [l.idVotacao, ano, l.siglaBancada.trim(), vazioNulo(l.orientacao)] : null),
  },
  {
    nome: 'eventos', tabela: 'eventos', por: 'ano',
    colunas: ['id', 'arquivo_ano', 'inicio', 'fim', 'situacao', 'tipo', 'descricao'],
    exige: ['id', 'dataHoraInicio', 'situacao', 'descricaoTipo'],
    linha: (l, ano) => {
      const id = inteiro(l.id)
      return id && l.dataHoraInicio ? [id, ano, l.dataHoraInicio, vazioNulo(l.dataHoraFim), vazioNulo(l.situacao), vazioNulo(l.descricaoTipo), vazioNulo(l.descricao)?.slice(0, 300) ?? null] : null
    },
  },
  {
    nome: 'eventosOrgaos', tabela: 'evento_orgaos', por: 'ano',
    colunas: ['evento_id', 'arquivo_ano', 'orgao_id', 'orgao'],
    exige: ['idEvento', 'idOrgao'],
    linha: (l, ano) => {
      const e = inteiro(l.idEvento)
      const o = inteiro(l.idOrgao)
      return e && o ? [e, ano, o, vazioNulo(l.siglaOrgao)] : null
    },
  },
  {
    nome: 'eventosPresencaDeputados', tabela: 'presencas', por: 'ano',
    colunas: ['evento_id', 'arquivo_ano', 'deputado_id'],
    exige: ['idEvento', 'idDeputado'],
    linha: (l, ano) => {
      const e = inteiro(l.idEvento)
      const d = inteiro(l.idDeputado)
      return e && d ? [e, ano, d] : null
    },
  },
  {
    nome: 'orgaos', tabela: 'orgaos', por: 'unico',
    colunas: ['id', 'sigla', 'nome', 'cod_tipo', 'tipo'],
    exige: ['uri', 'sigla', 'nome', 'codTipoOrgao'],
    linha: (l) => {
      const id = idDaUri(l.uri)
      return id ? [id, vazioNulo(l.sigla), vazioNulo(l.nomePublicacao) ?? vazioNulo(l.nome), inteiro(l.codTipoOrgao), vazioNulo(l.tipoOrgao)] : null
    },
  },
  {
    nome: 'orgaosDeputados', tabela: 'membros', por: 'legislatura',
    colunas: ['orgao_id', 'orgao', 'orgao_nome', 'deputado_id', 'cargo', 'inicio', 'fim'],
    exige: ['uriOrgao', 'uriDeputado', 'cargo', 'dataInicio', 'dataFim'],
    linha: (l) => {
      const o = idDaUri(l.uriOrgao)
      const d = idDaUri(l.uriDeputado)
      return o && d ? [o, vazioNulo(l.siglaOrgao), vazioNulo(l.nomePublicacaoOrgao) ?? vazioNulo(l.nomeOrgao), d, vazioNulo(l.cargo), semHora(l.dataInicio), semHora(l.dataFim)] : null
    },
  },
]

export interface ResultadoArquivo {
  arquivo: string
  acao: 'importado' | 'sem-mudanca' | 'ausente'
  linhas: number
}

export interface OpcoesLote {
  pasta: string
  /** Não vai à rede: importa o que está na pasta. */
  semRede?: boolean
  /** Arquivo que pode ainda não existir na fonte (ano 0: arquivo da legislatura). Fora disso, ausência é erro. */
  podeFaltar?: (ano: number) => boolean
  pausaMs?: number
  buscar?: typeof fetch
}

/** A fonte ainda não publicou o arquivo (HTTP 404): nos primeiros dias do ano ou da legislatura é esperado. */
export class ArquivoAusente extends Error {}
/** Só o cabeçalho: comum nos primeiros dias do ano. */
export class ArquivoVazio extends Error {}

/** Grava o corpo da resposta no arquivo e devolve quantos bytes vieram. */
type Gravador = (r: Response, arquivo: string) => Promise<number>

/** Tira o CPF das ementas linha a linha. Em latin1 cada byte vira um caractere, e o resto do arquivo sai igual. */
const gravarSemCpf: Gravador = async (r, arquivo) => {
  let recebidos = 0
  let resto = ''
  const limpar = new Transform({
    transform(pedaco: Buffer, _, pronto) {
      recebidos += pedaco.length
      const texto = resto + pedaco.toString('latin1')
      const corte = texto.lastIndexOf('\n') + 1
      resto = texto.slice(corte)
      pronto(null, Buffer.from(textoSemCpf(texto.slice(0, corte)), 'latin1'))
    },
    flush(pronto) { pronto(null, Buffer.from(textoSemCpf(resto), 'latin1')) },
  })
  await pipeline(Readable.fromWeb(r.body as import('node:stream/web').ReadableStream), limpar, createWriteStream(arquivo))
  return recebidos
}

const COLUNAS_CARTEIRA = ['ideCadastro', 'nuCarteiraParlamentar', 'codLegislatura'] as const

/**
 * Do arquivo da cota só interessa a ligação entre deputado e carteira. O zip traz CPF de fornecedor: é lido na
 * memória e nunca vai para o disco.
 */
export const gravarCarteiras: Gravador = async (r, arquivo) => {
  const zip = Buffer.from(await r.arrayBuffer())
  const linhas = new Set<string>()
  for await (const l of lerCsv(lerPrimeiroDoZip(zip))) {
    if (linhas.size === 0) for (const c of COLUNAS_CARTEIRA) if (!(c in l)) throw new Error(`arquivo da cota: falta a coluna ${c}`)
    linhas.add(COLUNAS_CARTEIRA.map((c) => `"${(l[c] ?? '').replace(/\D/g, '')}"`).join(';'))
  }
  await writeFile(arquivo, `${COLUNAS_CARTEIRA.map((c) => `"${c}"`).join(';')}\n${[...linhas].join('\n')}\n`)
  return zip.length
}

/** Baixa `url` para `destino` se a fonte tiver versão mais nova. Devolve a data da versão em disco. */
export async function baixarSeMudou(url: string, destino: string, buscar: typeof fetch = fetch, gravar: Gravador = gravarSemCpf): Promise<Date> {
  const local = await stat(destino).catch(() => null)
  let ultimo: unknown
  for (let tentativa = 1; tentativa <= 4; tentativa++) {
    try {
      const r = await buscar(url, {
        headers: local ? { 'If-Modified-Since': local.mtime.toUTCString() } : {},
        signal: AbortSignal.timeout(15 * 60_000),
      })
      if (r.status === 304 && local) return local.mtime
      if (r.status === 404) throw new ArquivoAusente(`${url}: HTTP 404`)
      if (!r.ok || !r.body) throw new Error(`HTTP ${r.status}`)
      const modificado = r.headers.get('last-modified')
      const data = modificado ? new Date(modificado) : new Date()
      if (local && modificado && data.getTime() <= local.mtimeMs) {
        await r.body.cancel()
        return local.mtime
      }
      const parcial = `${destino}.parcial`
      const size = await gravar(r, parcial)
      const esperado = Number(r.headers.get('content-length'))
      if (size === 0 || (esperado > 0 && !r.headers.get('content-encoding') && size !== esperado)) {
        await rm(parcial, { force: true })
        throw new Error(`tamanho ${size}, esperado ${esperado}`)
      }
      await utimes(parcial, data, data)
      await rename(parcial, destino)
      return data
    } catch (err) {
      if (err instanceof ArquivoAusente) throw err
      ultimo = err
      await new Promise((ok) => setTimeout(ok, tentativa * 15_000))
    }
  }
  throw new Error(`${url}: ${ultimo instanceof Error ? ultimo.message : String(ultimo)}`)
}

/** Importa um arquivo já em disco. `chave` separa as versões na tabela de coletas. */
export async function importarArquivo(
  db: BancoFontes, imp: Importacao, caminho: string, chave: string, ano: number, modificadoEm: Date, url: string,
): Promise<number> {
  const inserir = db.prepare(`INSERT OR REPLACE INTO ${imp.tabela} (${imp.colunas.join(', ')}) VALUES (${imp.colunas.map(() => '?').join(', ')})`)
  let linhas = 0
  let conferido = false
  db.exec('BEGIN IMMEDIATE')
  try {
    if (imp.por === 'ano') db.prepare(`DELETE FROM ${imp.tabela} WHERE arquivo_ano = ?${imp.recorte ? ` AND ${imp.recorte}` : ''}`).run(ano)
    else db.exec(`DELETE FROM ${imp.tabela}`)
    for await (const l of lerCsv(createReadStream(caminho, { highWaterMark: 1 << 20 }))) {
      if (!conferido) {
        const faltam = imp.exige.filter((c) => !(c in l))
        if (faltam.length > 0) throw new Error(`${imp.nome}: a fonte mudou, faltam as colunas ${faltam.join(', ')}`)
        conferido = true
      }
      const v = imp.linha(l, ano)
      if (!v) continue
      inserir.run(...v)
      linhas++
    }
    if (linhas === 0) throw new ArquivoVazio(`${imp.nome}-${chave}: arquivo sem linhas`)
    // Arquivo que encolhe muito é sinal de publicação incompleta: fica o anterior.
    const antes = ultimaColeta(db, imp.nome, chave)?.linhas ?? 0
    if (linhas < antes * 0.8) throw new Error(`${imp.nome}-${chave}: caiu de ${antes} para ${linhas} linhas; importação recusada`)
    registrarColeta(db, { fonte: imp.nome, chave, url, linhas, modificadoEm: modificadoEm.toISOString() })
    db.exec('COMMIT')
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
  return linhas
}

/** Traz e importa todos os arquivos da legislatura (`anos` civis, número `legislatura`). */
export async function coletarLote(db: BancoFontes, anos: number[], legislatura: number, o: OpcoesLote): Promise<ResultadoArquivo[]> {
  await mkdir(o.pasta, { recursive: true })
  const saida: ResultadoArquivo[] = []
  for (const imp of IMPORTACOES) {
    const alvos = imp.por === 'ano' ? anos.map((a) => ({ chave: String(a), sufixo: `-${a}`, ano: a }))
      : imp.por === 'legislatura' ? [{ chave: `L${legislatura}`, sufixo: `-L${legislatura}`, ano: 0 }]
        : [{ chave: 'todos', sufixo: '', ano: 0 }]
    for (const alvo of alvos) {
      const arquivo = `${imp.nome}${alvo.sufixo}.csv`
      const url = `${ARQUIVOS_URL}/${imp.nome}/csv/${arquivo}`
      const destino = join(o.pasta, arquivo)
      const anterior = ultimaColeta(db, imp.nome, alvo.chave)
      let modificado: Date
      try {
        modificado = o.semRede ? (await stat(destino)).mtime : await baixarSeMudou(url, destino, o.buscar)
      } catch (err) {
        if (!(err instanceof ArquivoAusente) || anterior || !o.podeFaltar?.(alvo.ano)) throw err
        saida.push({ arquivo, acao: 'ausente', linhas: 0 })
        continue
      }
      if (anterior?.modificado_em === modificado.toISOString()) {
        // Conferido hoje na fonte e igual: vale a data da conferência.
        if (!o.semRede) registrarColeta(db, { fonte: imp.nome, chave: alvo.chave, url, linhas: anterior.linhas, modificadoEm: anterior.modificado_em })
        saida.push({ arquivo, acao: 'sem-mudanca', linhas: anterior.linhas })
      } else {
        try {
          const linhas = await importarArquivo(db, imp, destino, alvo.chave, alvo.ano, modificado, url)
          saida.push({ arquivo, acao: 'importado', linhas })
        } catch (err) {
          if (!(err instanceof ArquivoVazio) || anterior || !o.podeFaltar?.(alvo.ano)) throw err
          saida.push({ arquivo, acao: 'ausente', linhas: 0 })
        }
      }
      if (!o.semRede) await new Promise((ok) => setTimeout(ok, o.pausaMs ?? 1500))
    }
  }
  return saida
}

/** Fluxo do primeiro arquivo de um zip (o da cota tem um CSV só). */
export async function* lerPrimeiroDoZip(zip: Buffer): AsyncGenerator<Buffer> {
  const eocd = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]))
  if (eocd < 0) throw new Error('não é um zip')
  const central = zip.readUInt32LE(eocd + 16)
  if (zip.readUInt32LE(central) !== 0x02014b50) throw new Error('diretório do zip ilegível')
  const metodo = zip.readUInt16LE(central + 10)
  const local = zip.readUInt32LE(central + 42)
  const inicio = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28)
  const dados = zip.subarray(inicio, inicio + zip.readUInt32LE(central + 20))
  if (metodo === 0) yield dados
  else if (metodo === 8) yield* Readable.from([dados]).pipe(createInflateRaw())
  else throw new Error(`compressão ${metodo} não suportada`)
}
