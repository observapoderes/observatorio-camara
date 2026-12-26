/**
 * Prêmio da legislatura, passo a passo e sempre à mão: nenhuma rotina agendada chama este arquivo.
 *
 *   DADOS_DIR=<pasta> tsx src/runtime/node/premio.ts <ação> [--legislatura=57]
 *
 *   apurar     [--fontes=ARQUIVO.db]  calcula com corte na data oficial, sobre cópia temporária do banco das fontes
 *              corrente ou, com --fontes, de um arquivo guardado, que só é lido
 *   aprovar    fecha a apuração e emite um certificado por categoria; lê no banco das fontes, sem gravar, o sexo de
 *              cada vencedor, para a linha de cargo do certificado
 *   divulgar   põe o resultado no ar        recolher   tira do ar
 *   revogar    --codigo=OC57-XXXXXXXX --motivo="texto público"
 *   estado     vencedores, margens e quem está fora do exercício
 */
import { createHash } from 'node:crypto'
import {
  constants, copyFileSync, createReadStream, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { precisamDeTramitacao } from '../../calculo/etapas'
import { clienteUmPorVez, coletarTramitacoes } from '../../fontes/api-camara'
import { abrirFontes, caminhoFontes, tabelasDoEsquema, type BancoFontes } from '../../fontes/banco'
import type { Cliente } from '../../fontes/http'
import {
  apurarEGravar, aprovar, certificadosDaEdicao, conferirSePodeApurar, divulgar, idDaEdicao, lerEdicao, recolher, revogar,
  type Certificado, type Edicao, type OrigemDasFontes,
} from '../../premio/edicoes'
import type { GerarCertificado } from '../../premio/edicoes'
import { abrirRankings, type BancoRankings } from '../../rankings/banco'
import { dataOficialDoPremio, legislatura, legislaturaCorrente, type Legislatura, type Relogio } from '../../services/legislatura'
import { ambiente, argumento, caminhoRankings, chamadoDireto, executar, tem } from './ambiente'
import { copiarBanco } from './copiar-banco'

export interface OpcoesApuracao {
  simulacoes?: number
  /** Arquivo guardado do banco das fontes (`--fontes`), no lugar do corrente de `raiz`. Só é lido; a apuração trabalha na cópia. */
  fontes?: string
  /** Cliente da consulta à tramitação oficial. Os testes passam um que não vai à rede. */
  cliente?: Cliente
  esperar?: (ms: number) => Promise<void>
  log?: (mensagem: string) => void
}

/** Cópia mexida há menos tempo que isto pode ser de apuração em curso: a limpeza da partida não toca nela. */
const IDADE_DA_SOBRA_MS = 24 * 3_600_000

/**
 * Apaga de `<raiz>/tmp` as cópias que apurações interrompidas (Ctrl-C, queda da máquina) deixaram: pastas `apuracao-*`
 * em que nada muda há mais de um dia. Só esse nome e só nessa pasta. Link simbólico não é seguido nem apagado, e a pasta
 * só some se o caminho resolvido dela for ela mesma, dentro do caminho resolvido de `<raiz>/tmp`. Devolve os nomes apagados.
 */
export function limparSobrasDeApuracao(raiz: string, instante: number = Date.now()): string[] {
  const tmp = join(raiz, 'tmp')
  let base: string
  try {
    // `tmp` trocada por link levaria a limpeza para outra pasta.
    if (!lstatSync(tmp).isDirectory()) return []
    base = realpathSync(tmp)
  } catch {
    return []
  }
  const apagadas: string[] = []
  for (const item of readdirSync(base, { withFileTypes: true })) {
    // `isDirectory` não segue link: link com nome de sobra fica onde está.
    if (!item.name.startsWith('apuracao-') || !item.isDirectory()) continue
    const pasta = join(base, item.name)
    if (realpathSync(pasta) !== pasta) continue
    // Vale a mudança mais recente entre a pasta e o que há nela: o banco de uma apuração em curso muda sem a pasta mudar.
    const mudancas = [pasta, ...readdirSync(pasta).map((nome) => join(pasta, nome))].map((c) => lstatSync(c).mtimeMs)
    if (instante - Math.max(...mudancas) <= IDADE_DA_SOBRA_MS) continue
    rmSync(pasta, { recursive: true, force: true })
    apagadas.push(item.name)
  }
  return apagadas
}

/**
 * Tabelas que a própria apuração preenche na cópia, com a tramitação oficial. Coleta guardada por versão anterior a elas
 * não as traz, e a abertura da cópia as cria: não entram no que se exige do arquivo indicado.
 */
const TABELAS_DA_APURACAO = new Set(['tramitacoes'])

/** Confere, na cópia, se o arquivo indicado é um banco das fontes inteiro e da legislatura. */
function conferirFontesIndicadas(copia: string, leg: Legislatura): void {
  let db: BancoFontes | undefined
  try {
    let tabelas: string[]
    try {
      db = abrirFontes(copia, { somenteLeitura: true })
      tabelas = db.prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).pluck().all() as string[]
    } catch {
      throw new Error('o arquivo de --fontes não é um banco SQLite')
    }
    const faltam = tabelasDoEsquema().filter((t) => !TABELAS_DA_APURACAO.has(t) && !tabelas.includes(t))
    if (faltam.length > 0) throw new Error(`o arquivo de --fontes não é um banco das fontes: faltam as tabelas ${faltam.join(', ')}`)
    // O coletor registra a lista de deputados com a chave da legislatura: é o que diz de qual delas é o banco.
    if (!db.prepare(`SELECT 1 FROM coletas WHERE fonte = 'deputados' AND chave = ?`).get(`L${leg.numero}`)) {
      throw new Error(`o arquivo de --fontes não traz a coleta de deputados da ${leg.numero}ª legislatura: não é o banco das fontes dela`)
    }
    const integridade = db.pragma('integrity_check', { simple: true })
    if (integridade !== 'ok') throw new Error(`integridade do arquivo de --fontes: ${String(integridade)}`)
  } finally {
    db?.close()
  }
}

/**
 * Copia para `destino`, byte a byte, o arquivo de fontes indicado em `--fontes` e devolve o nome dele e o SHA-256 do que
 * foi copiado. O arquivo indicado só é lido, como arquivo comum: nenhuma conexão de banco é aberta nele e nada é criado
 * ao lado. Recusa o que não existe, o que tem WAL ou diário pendente e o que não é o banco das fontes da legislatura.
 */
async function copiarFontesIndicadas(indicado: string, destino: string, leg: Legislatura): Promise<OrigemDasFontes> {
  const arquivo = resolve(indicado)
  let s
  try { s = statSync(arquivo) } catch { throw new Error(`--fontes: arquivo não encontrado: ${arquivo}`) }
  if (!s.isFile()) throw new Error(`--fontes não aponta para um arquivo: ${arquivo}`)
  // Cópia de bytes não leva o que ainda está no WAL ou no diário: só vale banco fechado.
  for (const sufixo of ['-wal', '-journal']) {
    if (existsSync(arquivo + sufixo) && statSync(arquivo + sufixo).size > 0) {
      throw new Error(`--fontes: há um arquivo ${sufixo} ao lado do banco indicado; guarde uma cópia fechada dele`)
    }
  }
  copyFileSync(arquivo, destino, constants.COPYFILE_EXCL)
  // O SHA-256 sai da cópia, antes de qualquer conexão: é o dos bytes sobre os quais a apuração roda.
  const hash = createHash('sha256')
  for await (const bloco of createReadStream(destino)) hash.update(bloco as Buffer)
  const sha256 = hash.digest('hex')
  conferirFontesIndicadas(destino, leg)
  return { arquivo: basename(arquivo), sha256 }
}

/**
 * Apura sobre uma cópia, apagada no fim: o cálculo grava no banco das fontes, e o do site não pode mudar por causa do prêmio.
 * Na partida, apaga as cópias que apurações interrompidas deixaram há mais de um dia.
 * Com `o.fontes`, a cópia sai do arquivo indicado, e não do banco corrente; a edição e o cache continuam os de `raiz`.
 * Antes do cálculo, lê na fonte a tramitação das propostas cuja situação publicada tem data posterior à data oficial. As
 * respostas ficam no cache em disco, que é o que persiste entre uma apuração e outra.
 */
export async function apurarPremio(raiz: string, rankings: BancoRankings, leg: Legislatura, relogio: Relogio, o: OpcoesApuracao = {}): Promise<Edicao> {
  // Antes de conferir se pode apurar: a sobra ocupa o tamanho do banco das fontes mesmo quando a apuração é recusada.
  try {
    const sobras = limparSobrasDeApuracao(raiz)
    if (sobras.length > 0) o.log?.(`cópia de apuração interrompida apagada de tmp: ${sobras.join(', ')}`)
  } catch (e) {
    o.log?.(`não foi possível apagar as sobras de apuração em tmp: ${e instanceof Error ? e.message : String(e)}`)
  }
  conferirSePodeApurar(rankings, leg, relogio)
  mkdirSync(join(raiz, 'tmp'), { recursive: true })
  const pasta = mkdtempSync(join(raiz, 'tmp', 'apuracao-'))
  try {
    const destino = join(pasta, 'fontes.db')
    const indicadas = o.fontes === undefined ? undefined : await copiarFontesIndicadas(o.fontes, destino, leg)
    if (indicadas) o.log?.(`banco das fontes indicado: ${indicadas.arquivo}, sha256 ${indicadas.sha256}`)
    else await copiarBanco(caminhoFontes(raiz, leg.numero), destino)
    const copia = abrirFontes(destino)
    try {
      const corte = dataOficialDoPremio(leg)
      const ids = precisamDeTramitacao(copia, { inicio: leg.inicio, fim: corte })
      // Evento datado até o corte não muda depois dele: vale a cópia em disco baixada depois da data oficial.
      const maxIdadeMs = Math.max(0, Date.now() - Date.parse(`${corte}T23:59:59-03:00`))
      const cliente = o.cliente ?? clienteUmPorVez({ pastaCache: join(raiz, 'cache', 'api') })
      const t = await coletarTramitacoes(copia, cliente, ids, maxIdadeMs, { esperar: o.esperar })
      o.log?.(`tramitação oficial de ${t.propostas} propostas: ${t.daRede} pedidos à fonte, ${t.doDisco} respostas do disco`)
      return apurarEGravar(copia, rankings, leg, relogio, { simulacoes: o.simulacoes, fontes: indicadas })
    } finally {
      copia.close()
    }
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

const numero = (v: number): string => v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** O que se lê antes de aprovar: cada vencedor, a distância para o segundo lugar e os casos a conferir à mão. */
export function relatorio(e: Edicao, certificados: Certificado[] = []): string {
  const vencedores = e.categorias.flatMap((c) => c.podio.slice(0, 1))
  const pessoas = new Map(vencedores.map((v) => [v.deputadoId, v]))
  const fora = [...pessoas.values()].filter((v) => !v.emExercicio)
  const vazias = e.categorias.filter((c) => c.podio.length === 0)
  const situacao = (id: string): string => {
    const doCertificado = certificados.filter((c) => c.dados.categoria.id === id)
    return doCertificado.map((c) => ` [${c.codigo}${c.revogadoEm ? `, revogado: ${c.motivo}` : ''}]`).join('')
  }
  return [
    `${e.titulo} (${e.id}): ${e.status}`,
    `registros de ${e.periodo.inicio} a ${e.periodo.fim}, metodologia ${e.metodologia}, sha256 ${e.sha256}`,
    `apurada em ${e.apuradaEm}, aprovada em ${e.aprovadaEm ?? '-'}, divulgada em ${e.divulgadaEm ?? '-'}`,
    `banco das fontes: ${e.fontes ? `${e.fontes.arquivo}, sha256 ${e.fontes.sha256}` : 'o corrente de DADOS_DIR (apuração sem --fontes)'}`,
    `${e.populacao.avaliados} avaliados, ${e.populacao.referencia} na referência (${e.mesesMinReferencia} meses), ${e.populacao.concorrentes} concorrentes (${e.mesesMinPremio} meses)`,
    '',
    ...e.categorias.map((c) => {
      const [v, segundo] = c.podio
      if (!v) return `${c.titulo}: sem concorrente`
      const margem = Math.round((v.valor - (segundo?.valor ?? 0)) * 10) / 10
      const disputa = !segundo ? 'único concorrente' : `margem ${numero(margem)}${margem === 0 ? ', decidida no desempate' : ''} sobre ${segundo.nome}`
      return `${c.titulo}: ${v.nome} (${v.partido}-${v.uf}) ${numero(v.valor)}; ${disputa}${v.emExercicio ? '' : '; FORA DO EXERCÍCIO'}${situacao(c.id)}`
    }),
    '',
    `${e.categorias.length - vazias.length} categorias com vencedor, ${pessoas.size} vencedores distintos`,
    `fora do exercício na data oficial: ${fora.length === 0 ? 'ninguém' : fora.map((v) => `${v.nome} (${v.partido}-${v.uf})`).join(', ')}`,
    ...(e.etapasPelaTramitacao?.length
      ? ['', `etapa provada pela tramitação oficial em ${e.etapasPelaTramitacao.length} propostas:`,
        ...e.etapasPelaTramitacao.map((p) => `  ${p.sigla} ${p.numero}/${p.ano} (${p.id}): da etapa ${p.antes} para a ${p.etapa} em ${p.data}; ${p.evento}`)]
      : []),
  ].join('\n')
}

/**
 * O gerador do PDF do certificado. O desenho dele fica fora do pacote público de código: sem ele, a aprovação para
 * aqui, antes de ler o banco das fontes e de gravar o que for. `modulo` só muda em teste.
 */
export async function geradorDeCertificado(modulo = '../../premio/certificado'): Promise<GerarCertificado> {
  let carregado: { gerarCertificado?: unknown }
  try {
    carregado = await import(modulo)
  } catch (erro) {
    if ((erro as { code?: string }).code !== 'ERR_MODULE_NOT_FOUND') throw erro
    throw new Error('este pacote não traz o desenho do certificado do prêmio, que fica fora do código público: sem ele não há como aprovar a edição e emitir os certificados')
  }
  if (typeof carregado.gerarCertificado !== 'function') throw new Error(`${modulo} não traz o gerador do certificado`)
  return carregado.gerarCertificado as GerarCertificado
}

if (chamadoDireto(import.meta.url)) {
  executar('prêmio', async () => {
    const { raiz, relogio } = ambiente()
    const leg = argumento('legislatura') ? legislatura(Number(argumento('legislatura'))) : legislaturaCorrente(relogio)
    const id = idDaEdicao(leg)
    const caminho = caminhoRankings(raiz)
    if (!existsSync(caminho)) throw new Error(`sem banco de rankings em ${raiz}: rode o cálculo antes`)
    const rankings = abrirRankings(caminho)
    const acoes: Record<string, () => Promise<unknown> | unknown> = {
      apurar: () => {
        // `--fontes ARQUIVO`, sem o sinal de igual, não pode virar apuração calada sobre o banco corrente.
        if (tem('fontes')) throw new Error('informe --fontes=<arquivo.db>, com o sinal de igual')
        return apurarPremio(raiz, rankings, leg, relogio, { log: (m) => console.log(`[prêmio] ${m}`), fontes: argumento('fontes') })
      },
      // Só aqui o gerador de PDF é carregado: as outras ações não dependem dele. O banco das fontes só é lido.
      aprovar: async () => {
        const gerar = await geradorDeCertificado()
        const dasFontes = caminhoFontes(raiz, leg.numero)
        if (!existsSync(dasFontes)) throw new Error(`sem banco das fontes da ${leg.numero}ª legislatura em ${raiz}: é dele que sai a linha de cargo de cada certificado`)
        const fontes = abrirFontes(dasFontes, { somenteLeitura: true })
        try {
          return await aprovar(rankings, fontes, id, relogio, gerar)
        } finally {
          fontes.close()
        }
      },
      divulgar: () => divulgar(rankings, id, relogio),
      recolher: () => recolher(rankings, id),
      revogar: () => {
        const codigo = argumento('codigo')
        if (!codigo) throw new Error('informe --codigo e --motivo')
        const c = revogar(rankings, codigo, argumento('motivo') ?? '', relogio)
        console.log(`[prêmio] ${c.codigo} (${c.dados.categoria.titulo}) revogado: ${c.motivo}\n`)
      },
      estado: () => undefined,
    }
    try {
      const acao = process.argv[2] ?? ''
      if (!Object.hasOwn(acoes, acao)) throw new Error(`ação desconhecida: "${acao}" (use ${Object.keys(acoes).join(', ')})`)
      await acoes[acao]()
      const e = lerEdicao(rankings, id)
      if (!e) throw new Error(`a edição ${id} ainda não foi apurada`)
      console.log(relatorio(e, certificadosDaEdicao(rankings, id)))
    } finally {
      rankings.close()
    }
  })
}
