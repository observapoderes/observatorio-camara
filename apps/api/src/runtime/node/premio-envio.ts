/**
 * E-mail dos certificados aos gabinetes, sempre à mão: nenhuma rotina agendada chama este arquivo.
 *
 *   DADOS_DIR=<pasta> tsx src/runtime/node/premio-envio.ts [ação] [--legislatura=57]
 *
 *   lista      (padrão) quem receberia, com que anexos, quem fica sem endereço oficial e quem já recebeu
 *   previa     --deputado=ID --pasta=DIR         grava o HTML, o texto e os anexos de um e-mail
 *   exportar   --pasta=DIR                       grava os PDFs dos certificados válidos da edição
 *   prova      --deputado=ID --para=ENDERECO     envia o e-mail de um premiado a um endereço de conferência
 *   enviar     --confirmar=N [--limite=N] [--repetir-incertos]     envio oficial
 *   avulso     --deputado=ID --para=ENDERECO     envio oficial a quem não tem endereço na Câmara, em endereço público dele
 *   resolver   --deputado=ID --resultado=aceito|falhou [--provedor-id=ID]     fecha um incerto conferido no painel
 *   estado     enviados, pendentes, falhas e incertos
 *
 * Toda ação trata de uma remessa: sem opção, a dos primeiros lugares; com --remessa=podio, a dos certificados de segundo
 * e terceiro lugar do Grande Prêmio, emitidos por `premio podio`. Uma não envia nem mostra os certificados da outra.
 *
 * Só `prova`, `enviar` e `avulso` usam a rede. Pedem RESEND_CHAVE_ARQUIVO (arquivo de permissão 600 com a chave do provedor)
 * e aceitam RESEND_URL, que só pode ser https://api.resend.com (o padrão) ou, em teste, http://127.0.0.1:<porta>.
 * A chave não vai a argumento, saída, erro nem banco.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { abrirFontes, caminhoFontes } from '../../fontes/banco'
import { nomeDoArquivo } from '../../premio/certificado-dados'
import { idDaEdicao, pdfDoCertificado } from '../../premio/edicoes'
import {
  chaveDeIdempotencia, COTA_DIARIA, enviarAvulso, enviarOficiais, enviarProva, filaDeEnvio, LIMITE_PADRAO, montarMensagem, planejar, repetivel, resolverIncerto,
  type Contexto, type Gabinete, type Plano, type Provedor, type Remessa, type Situacao,
} from '../../premio/envio'
import { abrirRankings, type BancoRankings } from '../../rankings/banco'
import { agora, legislatura, legislaturaCorrente } from '../../services/legislatura'
import { ambiente, argumento, caminhoRankings, chamadoDireto, executar, tem } from './ambiente'

/** A chave do provedor, lida de arquivo que só o dono lê. A mensagem de erro não mostra o conteúdo nem o caminho. */
export function lerChave(caminho: string | undefined): string {
  if (!caminho) throw new Error('RESEND_CHAVE_ARQUIVO não definida: é o caminho do arquivo com a chave do provedor')
  let s
  try { s = statSync(caminho) } catch { throw new Error('o arquivo de RESEND_CHAVE_ARQUIVO não existe ou não pode ser lido') }
  if (!s.isFile()) throw new Error('RESEND_CHAVE_ARQUIVO não aponta para um arquivo')
  const permissao = s.mode & 0o777
  if ((permissao & ~0o600) !== 0) throw new Error(`o arquivo da chave tem permissão ${permissao.toString(8)}: o máximo aceito é 600 (chmod 600)`)
  const chave = readFileSync(caminho, 'utf8').trim()
  // Só ASCII visível, de 0x21 a 0x7E. Outro caractere derruba o pedido ao montar o cabeçalho, antes da rede, e o envio
  // ficaria registrado como incerto sem ter saído.
  if (!/^[\x21-\x7e]+$/.test(chave)) {
    throw new Error('o arquivo da chave precisa trazer a chave e mais nada: só caracteres ASCII visíveis, sem espaço, acento nem caractere de controle')
  }
  return chave
}

const API_DO_PROVEDOR = 'https://api.resend.com'
const SERVIDOR_DE_TESTE = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/

/**
 * Endereço e chave do provedor. A chave só vai à API do provedor ou, em teste, a um servidor da própria máquina: o
 * endereço é comparado como texto, e qualquer outro valor é recusado antes de a chave ser lida. O erro não repete o valor.
 */
export function provedorDoAmbiente(env: Record<string, string | undefined> = process.env): Provedor {
  const url = (env.RESEND_URL?.trim() || API_DO_PROVEDOR).replace(/\/+$/, '')
  const porta = Number(SERVIDOR_DE_TESTE.exec(url)?.[1] ?? 0)
  if (url !== API_DO_PROVEDOR && !(porta >= 1 && porta <= 65535)) throw new Error(`RESEND_URL só aceita ${API_DO_PROVEDOR}; para teste, http://127.0.0.1:<porta>`)
  return { url, chave: lerChave(env.RESEND_CHAVE_ARQUIVO) }
}

const kB = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('pt-BR')} kB`
const quem = (g: Gabinete): string => `${g.deputadoId}  ${g.nome} (${g.partido}-${g.uf})`
const plural = (n: number, um: string, varios: string): string => `${n} ${n === 1 ? um : varios}`

/** Tamanho de cada PDF da edição, sem trazer os PDFs. */
export function tamanhoDosPdfs(db: BancoRankings, edicaoId: string): (codigo: string) => number {
  const linhas = db.prepare(`SELECT codigo, length(pdf) AS bytes FROM premio_certificados WHERE edicao_id = ?`).all(edicaoId) as { codigo: string; bytes: number }[]
  const mapa = new Map(linhas.map((l) => [l.codigo, l.bytes]))
  return (codigo) => mapa.get(codigo) ?? 0
}

const TITULO_DO_PODIO = 'remessa do pódio: só os certificados de segundo e terceiro lugar do Grande Prêmio'

/** O que se lê antes de enviar: cada gabinete, os anexos, quem fica de fora e o número a confirmar. */
export function textoDaLista(plano: Plano, instante: number, tamanho: (codigo: string) => number = () => 0): string {
  const { edicao: e, gabinetes, remessa } = plano
  const opcao = remessa === 'podio' ? ' --remessa=podio' : ''
  const em = (s: Situacao) => gabinetes.filter((g) => g.situacao === s)
  const anexos = (g: Gabinete) =>
    `${plural(g.certificados.length, 'anexo', 'anexos')}, ${kB(g.certificados.reduce((s, c) => s + tamanho(c.codigo), 0))}: `
    + g.certificados.map((c) => `${c.dados.categoria.titulo} [${c.codigo}]`).join('; ')
  const bloco = (titulo: string, lista: Gabinete[], linhas: (g: Gabinete) => string[]) =>
    [`${titulo} (${lista.length})`, ...lista.flatMap((g) => linhas(g).map((l, i) => `${i === 0 ? '  ' : '      '}${l}`)), '']
  const incertos = em('incerto')
  const pendentes = filaDeEnvio(plano, instante).length
  const repetiveis = incertos.filter((g) => repetivel(g, instante)).length
  const fim: string[] = []
  if (e.status !== 'divulgada') {
    fim.push(`A edição está ${e.status}: o e-mail só sai depois de divulgada.`)
  } else {
    if (pendentes > 0) fim.push(`Envio oficial (${plural(pendentes, 'pendente', 'pendentes')}): premio-envio enviar${opcao} --confirmar=${pendentes}`)
    else fim.push('Nenhum gabinete pendente.')
    if (repetiveis > 0) fim.push(`Incluindo ${plural(repetiveis, 'incerto repetível', 'incertos repetíveis')}: premio-envio enviar${opcao} --repetir-incertos --confirmar=${pendentes + repetiveis}`)
    if (incertos.length > repetiveis) fim.push(`${plural(incertos.length - repetiveis, 'incerto', 'incertos')} fora da janela de repetição (de 2 minutos a 23 horas depois do pedido): confira no painel do provedor e feche com "resolver".`)
  }
  fim.push(`Cota do provedor: ${COTA_DIARIA} e-mails por dia, somados aos do outro projeto do domínio. Cada execução envia até ${LIMITE_PADRAO}; mude com --limite=N.`)
  return [
    `${e.titulo} (${e.id}): ${e.status}`,
    ...(remessa === 'podio' ? [TITULO_DO_PODIO] : []),
    `${plural(gabinetes.reduce((s, g) => s + g.certificados.length, 0), 'certificado válido', 'certificados válidos')} de ${plural(gabinetes.length, 'premiado', 'premiados')}`,
    '',
    ...bloco('A enviar', em('pendente'), (g) => [
      `${quem(g)} <${g.endereco}>`, anexos(g), ...(g.envio?.status === 'falhou' ? [`tentativa anterior falhou em ${g.envio.iniciadoEm}: ${g.envio.erro}`] : []),
    ]),
    ...bloco('Já receberam', em('enviado'), (g) => [`${quem(g)} <${g.envio?.destinatario}>`, `aceito em ${g.envio?.concluidoEm}, id do provedor ${g.envio?.provedorId ?? 'não informado'}`]),
    ...bloco('Resultado incerto', incertos, (g) => [
      `${quem(g)} <${g.envio?.destinatario}>`, `pedido de ${g.envio?.iniciadoEm}: ${g.envio?.erro ?? 'incerto: sem resposta registrada'}`,
    ]),
    ...bloco('Sem endereço oficial', em('sem-endereco'), (g) => [`${quem(g)}: ${g.semEndereco}`, anexos(g)]),
    ...fim,
  ].join('\n')
}

/** Contagem e as tentativas que pedem atenção. */
export function textoDoEstado(plano: Plano): string {
  const { edicao: e, gabinetes, envios } = plano
  const n = (s: Situacao) => gabinetes.filter((g) => g.situacao === s).length
  const nome = (id: number) => gabinetes.find((g) => g.deputadoId === id)?.nome ?? `deputado ${id}`
  const provas = envios.filter((x) => x.tipo === 'prova')
  const falhas = envios.filter((x) => x.tipo === 'oficial' && x.status === 'falhou')
  const incertos = envios.filter((x) => x.tipo === 'oficial' && x.status === 'enviando')
  return [
    `${e.titulo} (${e.id}): ${e.status}`,
    ...(plano.remessa === 'podio' ? [TITULO_DO_PODIO] : []),
    `enviados: ${n('enviado')}; pendentes: ${n('pendente')}; incertos: ${n('incerto')}; sem endereço oficial: ${n('sem-endereco')}`,
    `tentativas oficiais que falharam: ${falhas.length}; provas: ${provas.filter((x) => x.status === 'aceito').length} aceitas de ${provas.length}`,
    ...falhas.map((x) => `  falhou   ${x.iniciadoEm}  ${nome(x.deputadoId)}: ${x.erro}`),
    ...incertos.map((x) => `  incerto  ${x.iniciadoEm}  ${nome(x.deputadoId)}: ${x.erro ?? 'incerto: sem resposta registrada'}`),
    ...provas.map((x) => `  prova    ${x.iniciadoEm}  ${nome(x.deputadoId)} para ${x.destinatario}: ${x.status === 'aceito' ? `aceita (${x.provedorId})` : x.erro ?? x.status}`),
  ].join('\n')
}

/** Grava o e-mail de um premiado em arquivos, para revisão: cabeçalho, HTML, texto e anexos. Devolve os nomes gravados. */
export function gravarPrevia(rankings: BancoRankings, plano: Plano, deputadoId: number, pasta: string, o: { prova?: boolean } = {}): string[] {
  const g = plano.gabinetes.find((x) => x.deputadoId === deputadoId)
  if (!g) throw new Error(`o deputado ${deputadoId} não tem certificado válido na edição ${plano.edicao.id}, nesta remessa`)
  const m = montarMensagem(rankings, g, g.endereco ?? '', o)
  mkdirSync(pasta, { recursive: true })
  const arquivos: [string, string | Buffer][] = [
    ['cabecalho.txt', [
      `De: ${m.de}`,
      `Para: ${g.endereco ?? `(sem endereço oficial: ${g.semEndereco})`}`,
      `Responder a: ${m.resposta}`,
      `Assunto: ${m.email.assunto}`,
      ...Object.entries(m.cabecalhos).map(([k, v]) => `${k}: ${v}`),
      `Idempotency-Key: ${chaveDeIdempotencia(plano.edicao.id, g.deputadoId, plano.remessa)}`,
      `Anexos: ${m.anexos.map((a) => `${a.nome} (${kB(a.pdf.length)})`).join(', ')}`,
      '',
    ].join('\n')],
    ['mensagem.html', m.email.html],
    ['mensagem.txt', m.email.texto],
    ...m.anexos.map((a): [string, Buffer] => [a.nome, a.pdf]),
  ]
  for (const [nome, conteudo] of arquivos) writeFileSync(join(pasta, nome), conteudo)
  return arquivos.map(([nome]) => nome)
}

/** Grava os PDFs dos certificados válidos da edição, conferidos com o hash da emissão. Devolve os nomes gravados. */
export function exportarCertificados(rankings: BancoRankings, plano: Plano, pasta: string): string[] {
  const certificados = plano.gabinetes.flatMap((g) => g.certificados)
  const nomes = certificados.map((c) => nomeDoArquivo(c.dados))
  if (new Set(nomes).size !== nomes.length) throw new Error('dois certificados sairiam com o mesmo nome de arquivo')
  mkdirSync(pasta, { recursive: true })
  for (const [i, c] of certificados.entries()) {
    const pdf = pdfDoCertificado(rankings, c.codigo)
    if (!pdf || createHash('sha256').update(pdf).digest('hex') !== c.pdfSha256) throw new Error(`o PDF do certificado ${c.codigo} não bate com o SHA-256 da emissão`)
    writeFileSync(join(pasta, nomes[i]), pdf)
  }
  return nomes
}

/** Só leitura para quem só lê. Banco gravado por versão sem a tabela de envios é aberto para escrita uma vez, para completar o esquema. */
function abrirParaLer(caminho: string): BancoRankings {
  const db = abrirRankings(caminho, { somenteLeitura: true })
  if (db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'premio_envios'`).get()) return db
  db.close()
  return abrirRankings(caminho)
}

const ACOES = ['lista', 'previa', 'exportar', 'prova', 'enviar', 'avulso', 'resolver', 'estado']

function inteiro(nome: string): number {
  const v = argumento(nome)
  if (v === undefined || !/^\d+$/.test(v)) throw new Error(`informe --${nome}=N, com N inteiro`)
  return Number(v)
}
function exigido(nome: string): string {
  const v = argumento(nome)?.trim()
  if (!v) throw new Error(`informe --${nome}=...`)
  return v
}

/** A remessa pedida. Valor errado ou sem o sinal de igual não pode virar, calado, a remessa dos primeiros lugares. */
function remessaPedida(): Remessa {
  if (tem('remessa')) throw new Error('informe --remessa=podio, com o sinal de igual')
  const v = argumento('remessa') ?? 'vencedores'
  if (v !== 'vencedores' && v !== 'podio') throw new Error(`remessa desconhecida: "${v}" (use vencedores ou podio)`)
  return v
}

if (chamadoDireto(import.meta.url)) {
  executar('prêmio-envio', async () => {
    const { raiz, relogio } = ambiente()
    const leg = argumento('legislatura') ? legislatura(Number(argumento('legislatura'))) : legislaturaCorrente(relogio)
    const edicaoId = idDaEdicao(leg)
    const acao = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'lista'
    const remessa = remessaPedida()
    if (!ACOES.includes(acao)) throw new Error(`ação desconhecida: "${acao}" (use ${ACOES.join(', ')})`)
    const doRanking = caminhoRankings(raiz)
    const dasFontes = caminhoFontes(raiz, leg.numero)
    if (!existsSync(doRanking)) throw new Error(`sem banco de rankings em ${raiz}`)
    if (!existsSync(dasFontes)) throw new Error(`sem banco das fontes da ${leg.numero}ª legislatura em ${raiz}: é dele que sai o e-mail de cada gabinete`)
    // A chave é lida antes de abrir os bancos: arquivo errado não deixa nada começado.
    const provedor = acao === 'prova' || acao === 'enviar' || acao === 'avulso' ? provedorDoAmbiente() : null
    const grava = provedor !== null || acao === 'resolver'
    const rankings = grava ? abrirRankings(doRanking) : abrirParaLer(doRanking)
    const fontes = abrirFontes(dasFontes, { somenteLeitura: true })
    // O registro de antes do pedido tem de estar no disco quando o pedido sai.
    if (grava) rankings.pragma('synchronous = FULL')
    const dizer = (linha: string) => console.log(`[prêmio-envio] ${linha}`)
    const plano = () => planejar(rankings, fontes, edicaoId, remessa)
    const contexto = (): Contexto => ({ rankings, fontes, edicaoId, remessa, relogio, provedor: provedor!, dizer })
    try {
      if (acao === 'lista') {
        console.log(textoDaLista(plano(), agora(relogio).getTime(), tamanhoDosPdfs(rankings, edicaoId)))
      } else if (acao === 'estado') {
        console.log(textoDoEstado(plano()))
      } else if (acao === 'previa') {
        const pasta = exigido('pasta')
        const nomes = gravarPrevia(rankings, plano(), inteiro('deputado'), pasta, { prova: tem('prova') })
        dizer(`prévia gravada em ${pasta}: ${nomes.join(', ')}`)
      } else if (acao === 'exportar') {
        const pasta = exigido('pasta')
        dizer(`${exportarCertificados(rankings, plano(), pasta).length} certificados gravados em ${pasta}`)
      } else if (acao === 'resolver') {
        const como = exigido('resultado')
        if (como !== 'aceito' && como !== 'falhou') throw new Error('--resultado é aceito ou falhou')
        resolverIncerto(rankings, edicaoId, inteiro('deputado'), como, relogio, argumento('provedor-id')?.trim() || null, remessa)
        console.log(textoDoEstado(plano()))
      } else if (acao === 'prova') {
        const r = await enviarProva(contexto(), inteiro('deputado'), exigido('para'))
        console.log(textoDoEstado(plano()))
        if (r.tipo !== 'aceito') throw new Error(`a prova não foi aceita: ${r.erro}`)
        dizer(`prova aceita pelo provedor (${r.id})`)
      } else if (acao === 'avulso') {
        const r = await enviarAvulso(contexto(), inteiro('deputado'), exigido('para'))
        console.log(textoDoEstado(plano()))
        if (r.tipo !== 'aceito') throw new Error(r.tipo === 'incerto' ? `resultado incerto, não repita: ${r.erro}` : `o envio avulso falhou: ${r.erro}`)
        dizer(`envio avulso aceito pelo provedor (${r.id})`)
      } else {
        const r = await enviarOficiais(contexto(), {
          confirmar: inteiro('confirmar'),
          limite: argumento('limite') === undefined ? undefined : inteiro('limite'),
          repetirIncertos: tem('repetir-incertos'),
        })
        dizer(`fila de ${r.naFila}: ${r.aceitos} aceitos, ${r.falhas} com falha, ${r.incertos} incertos, ${r.pulados} pulados`)
        console.log(textoDoEstado(plano()))
        if (r.parouPor) throw new Error(`a fila parou: ${r.parouPor}`)
      }
    } finally {
      fontes.close()
      rankings.close()
    }
  })
}
