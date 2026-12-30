/**
 * Prêmio da legislatura, passo a passo e sempre à mão: nenhuma rotina agendada chama este arquivo.
 *
 *   DADOS_DIR=<pasta> tsx src/runtime/node/premio.ts <ação> [--legislatura=57]
 *
 *   apurar     [--fontes=ARQUIVO.db]  calcula com corte na data oficial, sobre cópia temporária do banco das fontes
 *              corrente ou, com --fontes, de um arquivo guardado, que só é lido
 *   aprovar    fecha a apuração e emite um certificado por categoria; lê no banco das fontes, sem gravar, o sexo de
 *              cada vencedor, para a linha de cargo do certificado
 *   podio      emite os certificados de segundo e terceiro lugar do Grande Prêmio de uma edição já aprovada ou
 *              divulgada; não muda os que existem, e rodar de novo não emite outros
 *   minuta     --pasta=DIR [--categoria=ID]  grava em DIR as amostras dos certificados de uma edição ainda apurada, com
 *              o código de zeros e a marca MINUTA, SEM VALIDADE; não grava certificado nem envia nada
 *   divulgar   põe o resultado no ar        recolher   tira do ar
 *   planilha   [--fontes=ARQUIVO.db]  grava a planilha do resultado de uma edição já aprovada ou divulgada. Refaz a conta
 *              sobre cópia temporária das fontes e só grava se der o SHA-256 da apuração; não muda a edição
 *   revogar    --codigo=OC57-XXXXXXXX --motivo="texto público"
 *   certificado --codigo=OC57-XXXXXXXX --formato=grafica|conferencia --saida=ARQUIVO.pdf
 *              gera, de um certificado já emitido, um PDF à parte, num dos formatos do desenho. O arquivo não é
 *              guardado no banco, e o certificado que vale continua a ser o digital
 *   selar      grava o selo de integridade nos certificados emitidos sem ele; não muda PDF, código nem dados
 *   estado     vencedores, margens, quem está fora do exercício e a situação do selo
 *
 * O selo usa um segredo lido do arquivo indicado em CERT_SEGREDO_ARQUIVO (permissão 600). Sem a variável, a emissão
 * e a consulta funcionam sem selo, e `estado` avisa.
 */
import { createHash } from 'node:crypto'
import {
  constants, copyFileSync, createReadStream, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync,
} from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { precisamDeTramitacao } from '../../calculo/etapas'
import { clienteUmPorVez, coletarTramitacoes } from '../../fontes/api-camara'
import { abrirFontes, caminhoFontes, tabelasDoEsquema, type BancoFontes } from '../../fontes/banco'
import type { Cliente } from '../../fontes/http'
import {
  apurarEGravar, aprovar, certificadosDaEdicao, codigoDeMinuta, conferirSePodeApurar, dadosDeMinuta, divulgar, gravarPlanilha, idDaEdicao, lerCertificado, lerEdicao, recolher,
  emitirPodio, estadoDoSelo, revogar, selarCertificados,
  type Certificado, type Edicao, type OrigemDasFontes, type Planilha,
} from '../../premio/edicoes'
import { nomeDoArquivo } from '../../premio/certificado-dados'
import type { GerarCertificado } from '../../premio/edicoes'
import { lerSegredoDoSelo, type SegredoDoSelo } from '../../premio/selo'
import type { DadosCertificado } from '../../premio/tipos'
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
 * Entrega a `usar` uma cópia das fontes, apagada no fim: o cálculo grava no banco das fontes, e o do site não pode mudar por causa do prêmio.
 * Na partida, apaga as cópias que apurações interrompidas deixaram há mais de um dia.
 * Com `o.fontes`, a cópia sai do arquivo indicado, e não do banco corrente; a edição e o cache continuam os de `raiz`.
 * Antes do cálculo, lê na fonte a tramitação das propostas cuja situação publicada tem data posterior à data oficial. As
 * respostas ficam no cache em disco, que é o que persiste entre uma apuração e outra.
 */
async function comCopiaDasFontes<T>(
  raiz: string, leg: Legislatura, o: OpcoesApuracao, conferir: () => void, usar: (copia: BancoFontes, indicadas: OrigemDasFontes | undefined) => T,
): Promise<T> {
  // Antes de conferir se pode apurar: a sobra ocupa o tamanho do banco das fontes mesmo quando a apuração é recusada.
  try {
    const sobras = limparSobrasDeApuracao(raiz)
    if (sobras.length > 0) o.log?.(`cópia de apuração interrompida apagada de tmp: ${sobras.join(', ')}`)
  } catch (e) {
    o.log?.(`não foi possível apagar as sobras de apuração em tmp: ${e instanceof Error ? e.message : String(e)}`)
  }
  conferir()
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
      return usar(copia, indicadas)
    } finally {
      copia.close()
    }
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
}

/** Apura a edição e a grava, no lugar da apuração anterior se houver. */
export const apurarPremio = (raiz: string, rankings: BancoRankings, leg: Legislatura, relogio: Relogio, o: OpcoesApuracao = {}): Promise<Edicao> =>
  comCopiaDasFontes(raiz, leg, o, () => conferirSePodeApurar(rankings, leg, relogio),
    (copia, fontes) => apurarEGravar(copia, rankings, leg, relogio, { simulacoes: o.simulacoes, fontes }))

/** Grava a planilha do resultado de uma edição já aprovada, com a conta refeita sobre as mesmas fontes. */
export const planilhaDoPremio = (raiz: string, rankings: BancoRankings, leg: Legislatura, relogio: Relogio, o: OpcoesApuracao = {}): Promise<Planilha> =>
  comCopiaDasFontes(raiz, leg, o, () => undefined,
    (copia, fontes) => gravarPlanilha(copia, rankings, leg, relogio, { simulacoes: o.simulacoes, fontes }))

const numero = (v: number): string => v.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** O que se lê antes de aprovar: cada vencedor, a distância para o segundo lugar e os casos a conferir à mão. */
export function relatorio(e: Edicao, certificados: Certificado[] = []): string {
  const vencedores = e.categorias.flatMap((c) => c.podio.slice(0, 1))
  const pessoas = new Map(vencedores.map((v) => [v.deputadoId, v]))
  const fora = [...pessoas.values()].filter((v) => !v.emExercicio)
  const vazias = e.categorias.filter((c) => c.podio.length === 0)
  const situacao = (id: string): string => {
    const doCertificado = certificados.filter((c) => c.dados.categoria.id === id)
    return doCertificado.map((c) => ` [${c.codigo}${c.dados.premiado.lugar ? `, ${c.dados.premiado.lugar}º lugar` : ''}${c.revogadoEm ? `, revogado: ${c.motivo}` : ''}]`).join('')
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

/** Uma função do desenho do certificado, que fica fora do pacote público de código. `modulo` só muda em teste. */
export async function funcaoDoDesenho<T>(nome: string, modulo = '../../premio/certificado'): Promise<T> {
  let carregado: Record<string, unknown>
  try {
    carregado = await import(modulo)
  } catch (erro) {
    if ((erro as { code?: string }).code !== 'ERR_MODULE_NOT_FOUND') throw erro
    throw new Error('este pacote não traz o desenho do certificado do prêmio, que fica fora do código público: sem ele não há como gerar o arquivo pedido')
  }
  if (typeof carregado[nome] !== 'function') throw new Error(`${modulo} não traz ${nome}`)
  return carregado[nome] as T
}

/** O que o registro guarda além do que o certificado mostra, para os formatos que o citam. */
export interface RegistroDoCertificado { pdfSha256: string; apuracaoSha256: string }
export type GerarFormato = (dados: DadosCertificado, registro: RegistroDoCertificado) => Promise<Buffer>

/** Formatos à parte do certificado emitido: onde está, no desenho, a função que gera cada um. Nenhum é guardado. */
export const FORMATOS: Record<string, { modulo: string; funcao: string }> = {
  grafica: { modulo: '../../premio/certificado', funcao: 'gerarParaGrafica' },
  conferencia: { modulo: '../../premio/certificado-conferencia', funcao: 'gerarConferencia' },
}

/** A linha do selo de integridade no fim do relatório. */
export function linhaDoSelo(db: BancoRankings, id: string, s: SegredoDoSelo): string {
  if (!s.segredo) return `selo de integridade: desligado (${s.aviso})`
  const { total, semSelo, divergem } = estadoDoSelo(db, id, s.segredo)
  if (total === 0) return 'selo de integridade: ligado; os certificados saem selados na emissão'
  return `selo de integridade: ${total - semSelo - divergem.length} de ${total} conferem` +
    (semSelo ? `; ${semSelo} sem selo (rode premio selar)` : '') + (divergem.length ? `; NÃO CONFEREM: ${divergem.join(', ')}` : '')
}

/** Ações que não mexem na edição: não repetem o relatório dela no fim. */
const SEM_RELATORIO = new Set(['certificado', 'minuta'])

if (chamadoDireto(import.meta.url)) {
  executar('prêmio', async () => {
    const { raiz, relogio } = ambiente()
    const selo = lerSegredoDoSelo()
    const leg = argumento('legislatura') ? legislatura(Number(argumento('legislatura'))) : legislaturaCorrente(relogio)
    const id = idDaEdicao(leg)
    const caminho = caminhoRankings(raiz)
    if (!existsSync(caminho)) throw new Error(`sem banco de rankings em ${raiz}: rode o cálculo antes`)
    const rankings = abrirRankings(caminho)
    // O banco das fontes só é lido: dele saem a linha de cargo e o tratamento de cada certificado.
    const fontesParaLer = (): BancoFontes => {
      const dasFontes = caminhoFontes(raiz, leg.numero)
      if (!existsSync(dasFontes)) throw new Error(`sem banco das fontes da ${leg.numero}ª legislatura em ${raiz}: é dele que sai a linha de cargo de cada certificado`)
      return abrirFontes(dasFontes, { somenteLeitura: true })
    }
    const acoes: Record<string, () => Promise<unknown> | unknown> = {
      apurar: () => {
        // `--fontes ARQUIVO`, sem o sinal de igual, não pode virar apuração calada sobre o banco corrente.
        if (tem('fontes')) throw new Error('informe --fontes=<arquivo.db>, com o sinal de igual')
        return apurarPremio(raiz, rankings, leg, relogio, { log: (m) => console.log(`[prêmio] ${m}`), fontes: argumento('fontes') })
      },
      // Só aqui o gerador de PDF é carregado: as outras ações não dependem dele. O banco das fontes só é lido.
      aprovar: async () => {
        const gerar = await geradorDeCertificado()
        const fontes = fontesParaLer()
        try {
          return await aprovar(rankings, fontes, id, relogio, gerar, { segredo: selo.segredo })
        } finally {
          fontes.close()
        }
      },
      podio: async () => {
        const gerar = await geradorDeCertificado()
        const fontes = fontesParaLer()
        try {
          const emitidos = await emitirPodio(rankings, fontes, id, relogio, gerar, { segredo: selo.segredo })
          console.log(emitidos.length === 0
            ? '[prêmio] segundo e terceiro lugares do Grande Prêmio já tinham certificado: nada foi emitido\n'
            : `[prêmio] emitidos agora: ${emitidos.map((c) => `${c.codigo}, ${c.dados.premiado.lugar}º lugar, ${c.dados.premiado.nome}`).join('; ')}. Os outros certificados não mudaram.\n`)
        } finally {
          fontes.close()
        }
      },
      minuta: async () => {
        const pasta = argumento('pasta')
        if (!pasta) throw new Error('informe --pasta=DIR, onde as amostras serão gravadas')
        const gerar = await funcaoDoDesenho<GerarCertificado>('gerarMinuta')
        const fontes = fontesParaLer()
        try {
          const todas = dadosDeMinuta(rankings, fontes, id, relogio)
          const categoria = argumento('categoria')
          const pedidas = categoria ? todas.filter((d) => d.categoria.id === categoria) : todas
          if (pedidas.length === 0) throw new Error(categoria ? `a edição ${id} não tem vencedor na categoria "${categoria}"` : `a edição ${id} não tem vencedor em categoria nenhuma`)
          mkdirSync(pasta, { recursive: true })
          const arquivos = pedidas.map((d) => join(pasta, nomeDoArquivo(d).replace(/\.pdf$/, '-minuta.pdf')))
          const repetido = arquivos.find((a) => existsSync(a))
          if (repetido) throw new Error(`${repetido} já existe: escolha outra pasta`)
          for (const [i, d] of pedidas.entries()) writeFileSync(arquivos[i], await gerar(d), { flag: 'wx', mode: 0o600 })
          console.log(`[prêmio] ${pedidas.length} ${pedidas.length === 1 ? 'minuta' : 'minutas'} em ${pasta}, com o código ${codigoDeMinuta(leg.numero)} e a marca de sem validade. Nada foi gravado no banco e nada foi enviado.`)
        } finally {
          fontes.close()
        }
      },
      planilha: async () => {
        if (tem('fontes')) throw new Error('informe --fontes=<arquivo.db>, com o sinal de igual')
        const p = await planilhaDoPremio(raiz, rankings, leg, relogio, { log: (m) => console.log(`[prêmio] ${m}`), fontes: argumento('fontes') })
        console.log(`[prêmio] planilha do resultado gravada: ${p.conteudo.trimEnd().split('\r\n').length - 1} deputados, sha256 ${p.sha256}. A conta refeita deu o SHA-256 da apuração.\n`)
      },
      divulgar: () => divulgar(rankings, id, relogio),
      recolher: () => recolher(rankings, id),
      revogar: () => {
        const codigo = argumento('codigo')
        if (!codigo) throw new Error('informe --codigo e --motivo')
        const c = revogar(rankings, codigo, argumento('motivo') ?? '', relogio)
        console.log(`[prêmio] ${c.codigo} (${c.dados.categoria.titulo}) revogado: ${c.motivo}\n`)
      },
      certificado: async () => {
        const [codigo, formato, saida] = [argumento('codigo'), argumento('formato'), argumento('saida')]
        const formatos = Object.keys(FORMATOS).join(' ou ')
        if (!codigo || !formato || !saida) throw new Error(`informe --codigo=OC57-XXXXXXXX, --formato=${formatos} e --saida=ARQUIVO.pdf`)
        if (!Object.hasOwn(FORMATOS, formato)) throw new Error(`formato desconhecido: "${formato}" (use ${formatos})`)
        const c = lerCertificado(rankings, codigo)
        const e = c && lerEdicao(rankings, c.edicaoId)
        if (!c || !e) throw new Error(`certificado não encontrado: ${codigo}`)
        if (formato === 'grafica' && c.revogadoEm) throw new Error(`o certificado ${c.codigo} foi revogado em ${c.revogadoEm}: não vai para a gráfica`)
        if (existsSync(saida)) throw new Error(`${saida} já existe: escolha outro nome`)
        const gerar = await funcaoDoDesenho<GerarFormato>(FORMATOS[formato].funcao, FORMATOS[formato].modulo)
        const pdf = await gerar(c.dados, { pdfSha256: c.pdfSha256, apuracaoSha256: e.sha256 })
        if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error(`o formato ${formato} de ${c.codigo} não saiu em PDF`)
        writeFileSync(saida, pdf, { flag: 'wx', mode: 0o600 })
        console.log(`[prêmio] ${c.codigo} (${c.dados.categoria.titulo}), formato ${formato}: ${saida}, ${pdf.length} bytes. Nada foi gravado no banco.`)
      },
      selar: () => {
        if (!selo.segredo) throw new Error(`não há como selar: ${selo.aviso}`)
        const r = selarCertificados(rankings, id, selo.segredo)
        console.log(`[prêmio] selo de integridade: ${r.selados} selados agora, ${r.conferem} já conferiam` +
          `${r.divergem.length ? `, NÃO CONFEREM e ficaram como estavam: ${r.divergem.join(', ')}` : ''}. PDF, código e dados não mudaram.\n`)
      },
      estado: () => undefined,
    }
    try {
      const acao = process.argv[2] ?? ''
      if (!Object.hasOwn(acoes, acao)) throw new Error(`ação desconhecida: "${acao}" (use ${Object.keys(acoes).join(', ')})`)
      await acoes[acao]()
      if (SEM_RELATORIO.has(acao)) return
      const e = lerEdicao(rankings, id)
      if (!e) throw new Error(`a edição ${id} ainda não foi apurada`)
      console.log(relatorio(e, certificadosDaEdicao(rankings, id)))
      console.log(linhaDoSelo(rankings, id, selo))
    } finally {
      rankings.close()
    }
  })
}
