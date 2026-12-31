/**
 * Envio dos certificados por e-mail. Nenhum teste fala com o provedor de verdade: os pedidos vão a um servidor HTTP
 * local, aberto em porta livre de 127.0.0.1, e os bancos são temporários. Nomes, endereços e chave são inventados.
 */
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingHttpHeaders } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { CONFIG } from '../src/config'
import type { Avaliacao } from '../src/contrato'
import { abrirFontes, caminhoFontes } from '../src/fontes/banco'
import { enderecoDeVerificacao } from '../src/premio/certificado-dados'
import { aprovar, certificadosDaEdicao, divulgar, hashDaApuracao, pdfDoCertificado, revogar, type Apuracao } from '../src/premio/edicoes'
import { montarEmail } from '../src/premio/email'
import {
  chaveDeIdempotencia, enderecoAvulso, enderecoDeProva, enderecoOficial, enviarAvulso, enviarOficiais, enviarProva, filaDeEnvio, planejar, repetivel, resolverIncerto, type Contexto,
} from '../src/premio/envio'
import { apurar } from '../src/premio/regras'
import type { DadosCertificado } from '../src/premio/tipos'
import { abrirRankings, type BancoRankings } from '../src/rankings/banco'
import { caminhoRankings } from '../src/runtime/node/ambiente'
import { exportarCertificados, gravarPrevia, lerChave, provedorDoAmbiente, tamanhoDosPdfs, textoDaLista, textoDoEstado } from '../src/runtime/node/premio-envio'

const ID = 'L57'
const SITE = CONFIG.siteUrl
const CHAVE = 'chave-inventada-para-teste-0123456789'
const relogio = (iso: string) => ({ ENVIRONMENT: 'development', RELOGIO_SIMULADO: iso })
/**
 * Endereço montado em partes. Os de gabinete, fictícios, vão por extenso; os casos de recusa (outra casa, subdomínio,
 * domínio parecido) são montados aqui, para o arquivo não trazer por extenso endereço que não é caixa de gabinete.
 */
const em = (local: string, dominio: string): string => `${local}@${dominio}`
const DEPOIS = relogio('2026-12-10T12:00:00-03:00')
const DEZ_MINUTOS_DEPOIS = relogio('2026-12-10T12:10:00-03:00')
const DOIS_DIAS_DEPOIS = relogio('2026-12-12T12:00:00-03:00')
const AGORA = Date.parse(DEPOIS.RELOGIO_SIMULADO)
const falso = async (d: DadosCertificado) => Buffer.from(`%PDF-1.7 ${d.codigo} ${d.categoria.id}`)

/**
 * Seis premiados. O 1 vence a categoria geral, a região, o estado e as cinco dimensões (8 certificados); o 3 vence só o
 * estado dele; o 4 não tem e-mail publicado; o 5 tem e-mail de outro domínio. Recebem o 1, o 2, o 6 e o 3, nessa ordem.
 */
const DEPUTADOS: { id: number; nome: string; uf: string; email: string | null }[] = [
  { id: 1, nome: 'Ana <b>Teste</b> & "Cia"', uf: 'SP', email: 'dep.ana@camara.leg.br' },
  { id: 2, nome: 'Deputado Dois', uf: 'AC', email: ' Dep.Dois@Camara.leg.br ' },
  { id: 3, nome: 'Deputado Três', uf: 'RJ', email: 'dep.tres@camara.leg.br' },
  { id: 4, nome: 'Deputado Quatro', uf: 'BA', email: null },
  { id: 5, nome: 'Deputado Cinco', uf: 'RS', email: 'cinco@exemplo.test' },
  { id: 6, nome: 'Deputado Seis', uf: 'GO', email: 'dep.seis@camara.leg.br' },
]
const ENDERECOS = ['dep.ana@camara.leg.br', 'dep.dois@camara.leg.br', 'dep.seis@camara.leg.br', 'dep.tres@camara.leg.br']

function linha(deputadoId: number, nome: string, uf: string, posicao: number): Avaliacao {
  const nota = 90 - posicao
  return {
    deputadoId, nome, partido: 'P1', uf, fotoUrl: null, condicao: 'Titular', emExercicio: true, primeiroDia: '2023-02-01', ultimoDia: null, meses: 46,
    nota, posicao, faixa: [posicao, posicao + 1],
    dimensoes: { produtividade: nota, efetividade: nota, participacao: nota, fiscalizacao: nota, cota: nota },
    proposicoes: 0, aprovadas: 0, normas: 0, relatorias: 0, presenca: null, votacoes: null, comissoes: null, fiscalizacao: 0, cotaUso: null, cotaGasto: 0, discursos: 0,
  }
}

function fontesFicticias() {
  const fontes = abrirFontes(':memory:')
  const inserir = fontes.prepare(`INSERT INTO deputados (id, nome, partido, uf, em_exercicio, email) VALUES (?, ?, 'P1', ?, ?, ?)`)
  for (const d of DEPUTADOS) inserir.run(d.id, d.nome, d.uf, d.email ? 1 : 0, d.email)
  return fontes
}

/** Edição aprovada, com os 17 certificados, e divulgada salvo pedido em contrário. */
async function edicaoFicticia(rankings: BancoRankings, o: { divulgar?: boolean } = {}): Promise<void> {
  const apuracao: Apuracao = {
    titulo: 'Prêmio Observatório da Câmara, 57ª Legislatura', periodo: { inicio: '2023-02-01', fim: '2026-11-30' }, metodologia: 'v1',
    mesesMinReferencia: 12, mesesMinPremio: 24, populacao: { avaliados: 6, referencia: 6, concorrentes: 6 },
    categorias: apurar(DEPUTADOS.map((d, i) => linha(d.id, d.nome, d.uf, i + 1))),
  }
  rankings.prepare(`INSERT INTO premio_edicoes (id, legislatura, status, apuracao, sha256, apurada_em) VALUES (?, 57, 'apurada', ?, ?, ?)`)
    .run(ID, JSON.stringify(apuracao), hashDaApuracao(apuracao), '2026-12-10T14:00:00.000Z')
  await aprovar(rankings, fontesFicticias(), ID, DEPOIS, falso)
  if (o.divulgar !== false) divulgar(rankings, ID, DEPOIS)
}

async function cenario(o: { divulgar?: boolean } = {}) {
  const rankings = abrirRankings(':memory:')
  await edicaoFicticia(rankings, o)
  return { fontes: fontesFicticias(), rankings }
}
type Cenario = Awaited<ReturnType<typeof cenario>>

interface Corpo {
  from: string; to: string[]; reply_to: string; subject: string; html: string; text: string
  attachments: { filename: string; content: string; content_type: string }[]
  headers: Record<string, string>; tags: { name: string; value: string }[]; cc?: unknown; bcc?: unknown
}
interface Pedido { metodo: string; caminho: string; cabecalhos: IncomingHttpHeaders; corpo: Corpo }
/** O que o servidor faz com o próximo pedido: responder, calar (não responde) ou cair (fecha a conexão). Sem roteiro, aceita. */
type Passo = { status: number; corpo?: unknown } | 'calar' | 'cair'

async function provedorFalso(t: TestContext) {
  const pedidos: Pedido[] = []
  const roteiro: Passo[] = []
  let n = 0
  const servidor = createServer((req, res) => {
    const partes: Buffer[] = []
    req.on('data', (b: Buffer) => partes.push(b))
    req.on('end', () => {
      pedidos.push({ metodo: req.method ?? '', caminho: req.url ?? '', cabecalhos: req.headers, corpo: JSON.parse(Buffer.concat(partes).toString('utf8')) as Corpo })
      const passo = roteiro.shift() ?? { status: 200 }
      if (passo === 'calar') return
      if (passo === 'cair') { req.socket.destroy(); return }
      res.writeHead(passo.status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(passo.corpo ?? { id: `falso-${++n}` }))
    })
  })
  await new Promise<void>((ok) => { servidor.listen(0, '127.0.0.1', ok) })
  t.after(() => new Promise<void>((ok) => { servidor.closeAllConnections(); servidor.close(() => ok()) }))
  return { url: `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`, pedidos, roteiro }
}

function contexto(c: Cenario, url: string, o: Partial<Contexto> = {}) {
  const ditas: string[] = []
  const pausas: number[] = []
  const ctx: Contexto = {
    rankings: c.rankings, fontes: c.fontes, edicaoId: ID, relogio: DEPOIS, provedor: { url, chave: CHAVE, prazoMs: 300 },
    dizer: (l) => ditas.push(l), esperar: async (ms) => { pausas.push(ms) }, ...o,
  }
  return { ctx, ditas, pausas }
}

const registros = (db: BancoRankings) => db.prepare(
  `SELECT deputado_id AS d, tipo, status, destinatario AS para, provedor_id AS pid, erro, concluido_em AS fim FROM premio_envios ORDER BY id`,
).all() as { d: number; tipo: string; status: string; para: string; pid: string | null; erro: string | null; fim: string | null }[]
const resumo = (db: BancoRankings) => registros(db).map((r) => `${r.d}:${r.tipo}:${r.status}`)
const destinos = (pedidos: Pedido[]) => pedidos.map((x) => x.corpo.to.join(','))

function dados(o: { codigo: string; categoria?: Partial<DadosCertificado['categoria']>; valor: number; nome?: string; titulo?: string; deputadoId?: number }): DadosCertificado {
  return {
    codigo: o.codigo,
    edicao: { id: ID, legislatura: 57, titulo: o.titulo ?? 'Prêmio Observatório da Câmara, 57ª Legislatura', periodo: { inicio: '2023-02-01', fim: '2026-11-30' } },
    categoria: { id: 'geral', eixo: 'geral', titulo: 'Grande Prêmio', recorte: null, concorrentes: 1513, ...o.categoria },
    premiado: { deputadoId: o.deputadoId ?? 1, nome: o.nome ?? 'Fulana de Tal', partido: 'P1', uf: 'SP', meses: 46, nota: o.valor, valor: o.valor },
    cargo: 'Deputada Federal por São Paulo, P1',
    metodologia: 'v1', apuracao: 'abcdef012345', emitidoEm: '2026-12-10T15:00:00.000Z',
  }
}
const UM = dados({ codigo: 'OC57-AAAAAAA1', valor: 78.44 })
const TRES = [
  UM,
  dados({ codigo: 'OC57-BBBBBBB2', valor: 91.26, categoria: { id: 'dimensao-cota', eixo: 'dimensao', titulo: 'Menor uso da cota', recorte: 'cota' } }),
  dados({ codigo: 'OC57-CCCCCCC3', valor: 60, categoria: { id: 'estado-rr', eixo: 'estado', titulo: 'Destaque Roraima', recorte: 'RR', concorrentes: 1 } }),
]

/** O que o e-mail tem de dizer, no HTML e no texto puro. */
const OBRIGATORIOS = [
  'Prêmio Observatório da Câmara, 57ª Legislatura',
  'Excelentíssima Senhora Deputada Fulana de Tal,',
  'O Observatório da Câmara tem a satisfação de comunicar que Vossa Excelência obteve o primeiro lugar',
  'do Prêmio Observatório da Câmara, 57ª Legislatura, que reconhece a atividade parlamentar registrada de 01/02/2023 a 30/11/2026.',
  'O resultado completo está em',
  'O prêmio não tem inscrição, indicação nem votação.',
  'O resultado decorre exclusivamente dos dados abertos da Câmara dos Deputados, aplicados ao Índice de Desempenho dos Deputados (IDDep), cuja metodologia e cujo código-fonte são públicos e podem ser conferidos por qualquer pessoa.',
  'O Observatório da Câmara é uma iniciativa cidadã independente.',
  'A metodologia está em',
  'O código-fonte está em',
  'em PDF. Para consult',
  'informe o código em',
  'livremente.',
  'Dúvidas, correções ou pedido para que o Observatório não escreva mais a este endereço: basta responder a este e-mail.',
  'O prêmio não tem custo nem contrapartida, e esta é a única mensagem desta edição.',
  'Respeitosamente,',
]

test('e-mail: assunto, itens obrigatórios e o mesmo conteúdo no HTML e no texto, no singular e no plural', () => {
  const um = montarEmail([UM])
  assert.equal(um.assunto, 'Prêmio Observatório da Câmara: certificado de 1º lugar de Fulana de Tal')
  const tres = montarEmail(TRES)
  assert.equal(tres.assunto, 'Prêmio Observatório da Câmara: certificados de 1º lugar de Fulana de Tal')
  for (const e of [um, tres]) {
    for (const frase of OBRIGATORIOS) {
      assert.ok(e.texto.includes(frase), `texto sem: ${frase}`)
      assert.ok(e.html.includes(frase), `HTML sem: ${frase}`)
    }
    // O e-mail não fala em mérito, não lista com quem o projeto não tem vínculo e não qualifica a metodologia.
    for (const corpo of [e.texto, e.html]) assert.ok(!/m[ée]rito|sem v[íi]nculo|preliminar/i.test(corpo))
    for (const pagina of ['/premiacao/', '/metodologia/', '/codigo/', '/premiacao/verificar/']) {
      assert.ok(e.texto.includes(`${SITE}${pagina}\n`), `texto sem ${pagina}`)
      assert.ok(e.html.includes(`href="${SITE}${pagina}"`), `HTML sem ${pagina}`)
    }
    assert.deepEqual(e.texto.trimEnd().split('\n').slice(-4), ['Respeitosamente,', 'Observatório da Câmara', SITE, 'contato@observacamara.org'], 'assina o projeto, sem nome de pessoa')
    assert.ok(e.html.includes('Respeitosamente,<br><strong>Observatório da Câmara</strong>'))
    assert.doesNotMatch(e.texto + e.html + e.assunto, /[\u2013\u2014]/, 'sem travessão')
    assert.doesNotMatch(e.texto + e.html + e.assunto, /\p{Extended_Pictographic}/u, 'sem emoji')
    assert.doesNotMatch(e.texto + e.html, /PROVA/)
    // A saudação oficial abre o e-mail, o comunicado vem em seguida e as categorias logo depois; quem escreve se apresenta uma vez só.
    const linhas = e.texto.split('\n')
    assert.ok(linhas[2] === 'Excelentíssima Senhora Deputada Fulana de Tal,' && linhas[4].startsWith('O Observatório da Câmara tem a satisfação de comunicar que Vossa Excelência'))
    assert.ok(e.html.indexOf('Excelentíssima Senhora Deputada') < e.html.indexOf('tem a satisfação de comunicar') && e.html.indexOf('tem a satisfação de comunicar') < e.html.indexOf('OC57-AAAAAAA1'))
    assert.ok(e.html.indexOf('OC57-AAAAAAA1') < e.html.indexOf('iniciativa cidadã independente'))
    for (const corpo of [e.texto, e.html]) assert.equal(corpo.match(/iniciativa cidadã independente/g)?.length, 1)
    // Em frase, "primeiro lugar"; o numeral só no nome do documento.
    assert.doesNotMatch((e.texto + e.html).replace(/[Cc]ertificados? de 1º lugar/g, ''), /1º/)
    assert.doesNotMatch(e.texto + e.html + e.assunto, /\(a\)/)
  }
  for (const [e, frases] of [
    [um, ['obteve o primeiro lugar na categoria abaixo do Prêmio', 'Segue anexo o certificado em PDF. Para consultá-lo, informe o código em', 'O gabinete pode divulgar o certificado livremente.']],
    [tres, ['obteve o primeiro lugar em três categorias do Prêmio', 'Seguem anexos os certificados em PDF. Para consultar cada um, informe o código em', 'O gabinete pode divulgar os certificados livremente.']],
  ] as const) {
    for (const frase of frases) assert.ok(e.texto.includes(frase) && e.html.includes(frase), frase)
  }
  // O valor sai com uma casa e vírgula; a dimensão e a categoria de concorrente único mudam a frase.
  for (const frase of [
    'Primeiro lugar entre 1.513 concorrentes, com nota 78,4 no IDDep.',
    'Primeiro lugar entre 1.513 concorrentes, com nota 91,3 nesta dimensão do IDDep.',
    'Único concorrente da categoria, com nota 60,0 no IDDep.',
  ]) assert.ok(tres.texto.includes(frase) && tres.html.includes(frase), frase)
  for (const c of TRES) {
    const url = enderecoDeVerificacao(c.codigo)
    assert.ok(url.startsWith(`${SITE}/premiacao/verificar/?codigo=`), 'o link do e-mail é o do QR do certificado')
    assert.ok(tres.texto.includes(`${c.categoria.titulo}\n`) && tres.html.includes(`>${c.categoria.titulo}</p>`))
    assert.ok(tres.texto.includes(`Certificado ${c.codigo}. Verificação: ${url}\n`))
    assert.ok(tres.html.includes(`>${c.codigo}</span>`) && tres.html.includes(`href="${url}"`))
  }
  assert.ok(!um.texto.includes(TRES[1].codigo) && !um.html.includes(TRES[1].codigo))
})

test('e-mail: a saudação usa a forma oficial de tratamento, pelo que a emissão gravou', () => {
  const com = (cargo: string, tratamento?: string) => montarEmail([{ ...UM, cargo, ...(tratamento ? { tratamento } : {}) }])
  for (const [e, saudacao, quem] of [
    [com('Deputada Federal por São Paulo, P1'), 'Excelentíssima Senhora Deputada Fulana de Tal,', 'Vossa Excelência'],
    [com('Deputado Federal pelo Acre, P1'), 'Excelentíssimo Senhor Deputado Fulana de Tal,', 'Vossa Excelência'],
    [com('Deputado Federal licenciado pelo Ceará, P1', 'Deputado licenciado'), 'Excelentíssimo Senhor Deputado Fulana de Tal,', 'Vossa Excelência'],
    // Mandato encerrado: o tratamento fica, o cargo não.
    [com('Exerceu o mandato pelo Ceará na 57ª Legislatura, P1', 'Deputada entre 2023 e 2026'), 'Excelentíssima Senhora Fulana de Tal,', 'Vossa Excelência'],
    [com('Exerceu o mandato pelo Amapá na 57ª Legislatura, P1', 'Deputado em 2024'), 'Excelentíssimo Senhor Fulana de Tal,', 'Vossa Excelência'],
    // Sem gênero gravado, o e-mail fala ao gabinete e não supõe tratamento.
    [com('Mandato por São Paulo na 57ª Legislatura, P1'), 'Ao gabinete de Fulana de Tal,', 'o mandato'],
    [com('Exerceu o mandato pelo Paraná na 57ª Legislatura, P1'), 'Ao gabinete de Fulana de Tal,', 'o mandato'],
  ] as const) {
    assert.equal(e.texto.split('\n')[2], saudacao)
    assert.ok(e.html.includes(`>${saudacao}</p>`), saudacao)
    for (const corpo of [e.texto, e.html]) assert.ok(corpo.includes(`tem a satisfação de comunicar que ${quem} obteve o primeiro lugar na categoria abaixo`), quem)
  }
})

test('e-mail: HTML de 600 px, com a marca do site como única imagem e sem script, fonte ou outro endereço remoto fora dos links', () => {
  const { html: inteiro, texto } = montarEmail(TRES)
  assert.ok(inteiro.includes('max-width:600px') && inteiro.includes('width="600"'))
  assert.ok(inteiro.includes('prefers-color-scheme:dark') && inteiro.includes('name="color-scheme" content="light dark"'))
  // A marca vem do site, em https, com o nome no texto alternativo; nada mais é buscado ao abrir o e-mail.
  const imagens = inteiro.match(/<img\b[^>]*>/g) ?? []
  assert.equal(imagens.length, 1)
  assert.ok(imagens[0]!.startsWith(`<img src="${SITE}/marca/assinatura-horizontal-branca.png" width="163" height="48" alt="Observatório da Câmara" style="display:block;border:0;`))
  assert.ok(inteiro.includes(`<a href="${SITE}" style="display:block;text-decoration:none;color:#ffffff;">${imagens[0]}</a>`))
  assert.doesNotMatch(texto, /assinatura-horizontal|<img/)
  const html = inteiro.replace(imagens[0]!, '')
  assert.doesNotMatch(html, /<(img|script|link|iframe|object|embed|form|video|audio|svg|picture|source|base|input|button)\b/i)
  assert.doesNotMatch(html, /\b(src|srcset|background|poster|action|on[a-z]+)\s*=/i)
  assert.doesNotMatch(html, /url\(|@import|@font-face|expression\(|javascript:/i)
  // Todo endereço com http está num href, e todo href vai ao site ou à caixa de resposta.
  assert.equal(html.match(/https?:\/\//g)!.length, html.match(/href="https?:\/\//g)!.length)
  const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])
  assert.ok(hrefs.length >= 8)
  for (const h of hrefs) assert.ok(h === SITE || h.startsWith(`${SITE}/`) || h === 'mailto:contato@observacamara.org', h)
})

test('e-mail: texto de fora sai escapado, o assunto fica em uma linha, e não mistura premiados', () => {
  const nome = 'Ana <b>Teste</b> & "Cia"'
  const e = montarEmail([dados({ codigo: 'OC57-AAAAAAA1', valor: 70, nome, categoria: { titulo: 'Destaque <i>X</i>' } })])
  assert.ok(e.texto.includes(`Excelentíssima Senhora Deputada ${nome},`))
  assert.ok(e.html.includes('Ana &#60;b&#62;Teste&#60;/b&#62; &#38; &#34;Cia&#34;'))
  assert.doesNotMatch(e.html, /<b>|<i>|"Cia"/)
  const forjado = montarEmail([dados({ codigo: 'OC57-AAAAAAA1', valor: 70, titulo: 'Prêmio\r\nBcc: alguem@exemplo.test' })])
  assert.doesNotMatch(forjado.assunto, /[\r\n]/)
  // O nome vai no assunto: quebra de linha e caractere de controle vindos dele viram espaço.
  const comControle = montarEmail([dados({ codigo: 'OC57-AAAAAAA1', valor: 70, nome: ' Fulana\r\nBcc: alguem@exemplo.test\u0085de\u2028Tal\t\u0000' })])
  assert.equal(comControle.assunto, 'Prêmio Observatório da Câmara: certificado de 1º lugar de Fulana Bcc: alguem@exemplo.test de Tal')
  assert.doesNotMatch(comControle.assunto + comControle.texto.split('\n')[2], /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/)
  assert.throws(() => montarEmail([]), /sem certificado/)
  assert.throws(() => montarEmail([UM, dados({ codigo: 'OC57-DDDDDDD4', valor: 50, deputadoId: 2 })]), /um só premiado/)
})

test('e-mail de prova: faixa "PROVA" no assunto e no corpo', () => {
  const e = montarEmail([UM], { prova: true })
  assert.equal(e.assunto, '[PROVA] Prêmio Observatório da Câmara: certificado de 1º lugar de Fulana de Tal')
  assert.ok(e.texto.startsWith('PROVA. Cópia de teste, enviada a um endereço de conferência e não ao gabinete.\n'))
  assert.ok(e.html.includes('>PROVA. Cópia de teste, enviada a um endereço de conferência e não ao gabinete.</td>'))
})

test('destinatário: só o endereço de @camara.leg.br, um por vez', () => {
  assert.equal(enderecoOficial('dep.fulano@camara.leg.br'), 'dep.fulano@camara.leg.br')
  assert.equal(enderecoOficial(' Dep.Fulano@Camara.leg.br '), 'dep.fulano@camara.leg.br')
  for (const ruim of [
    null, '', 'fulano@exemplo.test', em('fulano', 'senado.leg.br'), 'fulano@camara.leg.br.exemplo.test', em('fulano', 'xcamara.leg.br'), em('fulano', 'sub.camara.leg.br'),
    'a@exemplo.test, dep.b@camara.leg.br', 'dep.a@camara.leg.br;dep.b@camara.leg.br', em('dep a', 'camara.leg.br'), 'Fulano <dep.a@camara.leg.br>', '@camara.leg.br',
    'dep.a@camara.leg.br\nBcc: b@exemplo.test',
  ]) assert.equal(enderecoOficial(ruim), null, String(ruim))
  assert.equal(enderecoDeProva(' conferencia@exemplo.test '), 'conferencia@exemplo.test')
  assert.throws(() => enderecoDeProva('a@exemplo.test,b@exemplo.test'), /um só/)
  assert.throws(() => enderecoDeProva('sem-arroba'), /um só/)
  assert.throws(() => enderecoDeProva('dep.fulano@camara.leg.br'), /não vai a endereço da Câmara/)
  assert.throws(() => enderecoDeProva(em('fulano', 'sub.camara.leg.br')), /não vai a endereço da Câmara/)
})

test('lista: quem recebe, quem fica sem endereço oficial e o número a confirmar; sem rede', async () => {
  const c = await cenario()
  const plano = planejar(c.rankings, c.fontes, ID)
  assert.deepEqual(plano.gabinetes.map((g) => [g.deputadoId, g.situacao, g.endereco, g.certificados.length]), [
    [1, 'pendente', 'dep.ana@camara.leg.br', 8], [2, 'pendente', 'dep.dois@camara.leg.br', 2], [4, 'sem-endereco', null, 2],
    [6, 'pendente', 'dep.seis@camara.leg.br', 2], [5, 'sem-endereco', null, 2], [3, 'pendente', 'dep.tres@camara.leg.br', 1],
  ])
  const por = new Map(plano.gabinetes.map((g) => [g.deputadoId, g]))
  assert.equal(por.get(4)!.semEndereco, 'sem e-mail publicado pela Câmara')
  assert.equal(por.get(5)!.semEndereco, 'o e-mail publicado não é de @camara.leg.br')
  assert.deepEqual(filaDeEnvio(plano, AGORA).map((g) => g.deputadoId), [1, 2, 6, 3])
  const texto = textoDaLista(plano, AGORA, tamanhoDosPdfs(c.rankings, ID))
  for (const trecho of [
    '17 certificados válidos de 6 premiados', 'A enviar (4)', 'Já receberam (0)', 'Resultado incerto (0)', 'Sem endereço oficial (2)',
    '<dep.ana@camara.leg.br>', '8 anexos, 1 kB: Grande Prêmio [OC57-', 'Deputado Quatro (P1-BA): sem e-mail publicado pela Câmara',
    'Deputado Cinco (P1-RS): o e-mail publicado não é de @camara.leg.br', 'premio-envio enviar --confirmar=4',
  ]) assert.ok(texto.includes(trecho), trecho)
  assert.ok(!texto.includes('cinco@exemplo.test'), 'o endereço recusado não é mostrado como destino')
  assert.deepEqual(registros(c.rankings), [], 'listar não grava nada')
})

test('prévia e exportação: gravam o e-mail e os PDFs como estão no banco', async () => {
  const c = await cenario()
  const pasta = mkdtempSync(join(tmpdir(), 'envio-previa-'))
  try {
    const plano = planejar(c.rankings, c.fontes, ID)
    const nomes = gravarPrevia(c.rankings, plano, 1, join(pasta, 'um'))
    assert.deepEqual(nomes.slice(0, 3), ['cabecalho.txt', 'mensagem.html', 'mensagem.txt'])
    assert.deepEqual(readdirSync(join(pasta, 'um')).sort(), [...nomes].sort())
    assert.equal(nomes.filter((n) => n.endsWith('.pdf')).length, 8)
    const cabecalho = readFileSync(join(pasta, 'um', 'cabecalho.txt'), 'utf8')
    for (const trecho of [
      'De: Observatório da Câmara <contato@observacamara.org>', 'Para: dep.ana@camara.leg.br', 'Responder a: contato@observacamara.org',
      'Assunto: Prêmio Observatório da Câmara: certificados de 1º lugar de Ana <b>Teste</b> & "Cia"', 'List-Unsubscribe: <mailto:contato@observacamara.org?subject=',
      'Idempotency-Key: premio-camara/L57/oficial/1',
    ]) assert.ok(cabecalho.includes(trecho), trecho)
    assert.equal(readFileSync(join(pasta, 'um', 'mensagem.html'), 'utf8'), montarEmail(plano.gabinetes[0].certificados.map((x) => x.dados)).html)
    assert.match(readFileSync(join(pasta, 'um', 'mensagem.txt'), 'utf8'), /em oito categorias do Prêmio Observatório da Câmara, 57ª Legislatura,/)
    gravarPrevia(c.rankings, plano, 4, join(pasta, 'quatro'))
    assert.match(readFileSync(join(pasta, 'quatro', 'cabecalho.txt'), 'utf8'), /Para: \(sem endereço oficial: sem e-mail publicado pela Câmara\)/)
    assert.throws(() => gravarPrevia(c.rankings, plano, 99, join(pasta, 'nada')), /não tem certificado válido/)

    const exportados = exportarCertificados(c.rankings, plano, join(pasta, 'pdf'))
    assert.equal(exportados.length, 17)
    assert.equal(new Set(exportados).size, 17)
    const certificados = plano.gabinetes.flatMap((g) => g.certificados)
    for (const [i, nome] of exportados.entries()) assert.deepEqual(readFileSync(join(pasta, 'pdf', nome)), pdfDoCertificado(c.rankings, certificados[i].codigo))
    assert.deepEqual(registros(c.rankings), [])
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('envio oficial: um e-mail por gabinete com endereço da Câmara, registrado, e rodar de novo não duplica', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const { ctx, pausas, ditas } = contexto(c, p.url)
  const r = await enviarOficiais(ctx, { confirmar: 4 })
  assert.deepEqual(r, { naFila: 4, aceitos: 4, falhas: 0, incertos: 0, pulados: 0, parouPor: null })
  assert.deepEqual(destinos(p.pedidos), ENDERECOS, 'quem não tem endereço oficial ficou de fora')
  assert.deepEqual(pausas, [1000, 1000, 1000], 'um segundo entre uma mensagem e a seguinte')
  assert.equal(ditas.length, 4)

  const plano = planejar(c.rankings, c.fontes, ID)
  for (const [i, x] of p.pedidos.entries()) {
    const g = plano.gabinetes.find((y) => y.endereco === ENDERECOS[i])!
    assert.deepEqual([x.metodo, x.caminho], ['POST', '/emails'])
    assert.equal(x.cabecalhos.authorization, `Bearer ${CHAVE}`)
    assert.equal(x.cabecalhos['content-type'], 'application/json')
    assert.equal(x.cabecalhos['idempotency-key'], `premio-camara/L57/oficial/${g.deputadoId}`)
    assert.equal(x.cabecalhos['idempotency-key'], chaveDeIdempotencia(ID, g.deputadoId))
    assert.equal(x.corpo.from, 'Observatório da Câmara <contato@observacamara.org>')
    assert.equal(x.corpo.reply_to, 'contato@observacamara.org')
    assert.deepEqual(x.corpo.to, [ENDERECOS[i]], 'um destinatário por mensagem')
    assert.ok(!('cc' in x.corpo) && !('bcc' in x.corpo))
    assert.match(x.corpo.headers['List-Unsubscribe'], /^<mailto:contato@observacamara\.org\?subject=[^>\s]+>$/)
    assert.deepEqual(Object.keys(x.corpo.headers), ['List-Unsubscribe'])
    const email = montarEmail(g.certificados.map((y) => y.dados))
    assert.deepEqual([x.corpo.subject, x.corpo.html, x.corpo.text], [email.assunto, email.html, email.texto])
    assert.equal(x.corpo.attachments.length, g.certificados.length)
    for (const [k, a] of x.corpo.attachments.entries()) {
      assert.match(a.filename, /^certificado-premio-camara-57-[a-z0-9-]+\.pdf$/)
      assert.equal(a.content_type, 'application/pdf')
      assert.deepEqual(Buffer.from(a.content, 'base64'), pdfDoCertificado(c.rankings, g.certificados[k].codigo))
    }
    assert.ok(x.corpo.tags.every((e) => /^[A-Za-z0-9_-]+$/.test(e.name) && /^[A-Za-z0-9_-]+$/.test(e.value)))
  }
  assert.deepEqual(p.pedidos.map((x) => x.corpo.attachments.length), [8, 2, 2, 1])
  assert.equal(p.pedidos[0].corpo.subject, 'Prêmio Observatório da Câmara: certificados de 1º lugar de Ana <b>Teste</b> & "Cia"')
  assert.equal(p.pedidos[3].corpo.subject, 'Prêmio Observatório da Câmara: certificado de 1º lugar de Deputado Três')

  assert.deepEqual(registros(c.rankings).map((x) => [x.d, x.tipo, x.status, x.para, x.pid, x.erro]), [
    [1, 'oficial', 'aceito', ENDERECOS[0], 'falso-1', null], [2, 'oficial', 'aceito', ENDERECOS[1], 'falso-2', null],
    [6, 'oficial', 'aceito', ENDERECOS[2], 'falso-3', null], [3, 'oficial', 'aceito', ENDERECOS[3], 'falso-4', null],
  ])
  assert.ok(registros(c.rankings).every((x) => x.fim !== null))

  // De novo: a fila está vazia, a confirmação antiga não vale e nada sai.
  await assert.rejects(enviarOficiais(ctx, { confirmar: 4 }), /a confirmação não bate: há 0 gabinetes na fila e veio 4/)
  assert.deepEqual(await enviarOficiais(ctx, { confirmar: 0 }), { naFila: 0, aceitos: 0, falhas: 0, incertos: 0, pulados: 0, parouPor: null })
  assert.deepEqual(await enviarOficiais(ctx, { confirmar: 0, repetirIncertos: true }), { naFila: 0, aceitos: 0, falhas: 0, incertos: 0, pulados: 0, parouPor: null })
  assert.equal(p.pedidos.length, 4)
  assert.equal(registros(c.rankings).length, 4)
  const depois = planejar(c.rankings, c.fontes, ID)
  assert.deepEqual(depois.gabinetes.map((g) => g.situacao), ['enviado', 'enviado', 'sem-endereco', 'enviado', 'sem-endereco', 'enviado'])
  assert.match(textoDaLista(depois, AGORA), /Já receberam \(4\)[\s\S]*Nenhum gabinete pendente\./)
  assert.match(textoDoEstado(depois), /enviados: 4; pendentes: 0; incertos: 0; sem endereço oficial: 2/)
})

test('envio oficial: edição não divulgada não envia, nem a prova', async (t) => {
  const c = await cenario({ divulgar: false })
  const p = await provedorFalso(t)
  const { ctx } = contexto(c, p.url)
  await assert.rejects(enviarOficiais(ctx, { confirmar: 4 }), /está aprovada: o e-mail só sai depois de divulgada/)
  await assert.rejects(enviarProva(ctx, 1, 'conferencia@exemplo.test'), /só sai depois de divulgada/)
  assert.match(textoDaLista(planejar(c.rankings, c.fontes, ID), AGORA), /A edição está aprovada: o e-mail só sai depois de divulgada\./)
  assert.deepEqual([p.pedidos.length, registros(c.rankings).length], [0, 0])
})

test('envio oficial: confirmação errada, ausente ou limite fora da cota não envia', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const { ctx } = contexto(c, p.url)
  for (const confirmar of [3, 5, 0, 6, 4.5, Number.NaN]) await assert.rejects(enviarOficiais(ctx, { confirmar }), /a confirmação não bate: há 4 gabinetes na fila/)
  for (const limite of [0, 101, 1.5]) await assert.rejects(enviarOficiais(ctx, { confirmar: 4, limite }), /limite por execução vai de 1 a 100/)
  assert.deepEqual([p.pedidos.length, registros(c.rankings).length], [0, 0])
  // O limite corta a execução, não a confirmação: o número confirmado é sempre o da fila inteira.
  assert.deepEqual((await enviarOficiais(ctx, { confirmar: 4, limite: 1 })).aceitos, 1)
  await assert.rejects(enviarOficiais(ctx, { confirmar: 4, limite: 1 }), /há 3 gabinetes na fila e veio 4/)
  assert.deepEqual((await enviarOficiais(ctx, { confirmar: 3, limite: 2 })).aceitos, 2)
  assert.deepEqual(destinos(p.pedidos), ENDERECOS.slice(0, 3))
})

test('resultado incerto: prazo esgotado para a fila, não se repete sozinho e só sai de novo a pedido, com a mesma chave', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const { ctx } = contexto(c, p.url)
  p.roteiro.push('calar')
  const r = await enviarOficiais(ctx, { confirmar: 4 })
  assert.deepEqual([r.aceitos, r.falhas, r.incertos], [0, 0, 1])
  assert.match(r.parouPor ?? '', /resultado incerto no envio a Ana .*sem resposta do provedor em 0\.3 s.*Confira no painel/)
  assert.equal(p.pedidos.length, 1, 'a fila parou no incerto')
  assert.deepEqual(registros(c.rankings).map((x) => [x.d, x.status, x.erro, x.fim]), [[1, 'enviando', 'incerto: sem resposta do provedor em 0.3 s', null]])

  // Rodar de novo pula o incerto: os outros três saem, o primeiro continua esperando alguém conferir.
  let plano = planejar(c.rankings, c.fontes, ID)
  assert.equal(plano.gabinetes[0].situacao, 'incerto')
  assert.match(textoDaLista(plano, AGORA), /Resultado incerto \(1\)[\s\S]*enviar --confirmar=3\n1 incerto fora da janela de repetição/)
  await assert.rejects(enviarOficiais(ctx, { confirmar: 4 }), /há 3 gabinetes na fila e veio 4/)
  assert.equal((await enviarOficiais(ctx, { confirmar: 3 })).aceitos, 3)
  assert.deepEqual(destinos(p.pedidos), [ENDERECOS[0], ...ENDERECOS.slice(1)])
  assert.deepEqual(await enviarOficiais(ctx, { confirmar: 0 }), { naFila: 0, aceitos: 0, falhas: 0, incertos: 0, pulados: 0, parouPor: null })
  // Com a opção, mas cedo demais: o pedido pode ainda estar em curso.
  assert.equal((await enviarOficiais(ctx, { confirmar: 0, repetirIncertos: true })).naFila, 0)
  assert.equal(p.pedidos.length, 4)

  // Dez minutos depois, com a opção: sai de novo, com a chave do primeiro pedido.
  const depois = { ...ctx, relogio: DEZ_MINUTOS_DEPOIS }
  plano = planejar(c.rankings, c.fontes, ID)
  assert.match(textoDaLista(plano, Date.parse(DEZ_MINUTOS_DEPOIS.RELOGIO_SIMULADO)), /Incluindo 1 incerto repetível: premio-envio enviar --repetir-incertos --confirmar=1/)
  await assert.rejects(enviarOficiais(depois, { confirmar: 1 }), /há 0 gabinetes na fila e veio 1/, 'sem a opção, o incerto não entra na fila')
  assert.equal((await enviarOficiais(depois, { confirmar: 1, repetirIncertos: true })).aceitos, 1)
  assert.equal(p.pedidos.length, 5)
  assert.equal(p.pedidos[4].cabecalhos['idempotency-key'], p.pedidos[0].cabecalhos['idempotency-key'])
  assert.deepEqual(p.pedidos[4].corpo, p.pedidos[0].corpo, 'o mesmo corpo: o provedor reconhece o pedido repetido')
  assert.deepEqual(registros(c.rankings).filter((x) => x.d === 1).map((x) => [x.status, x.erro]), [
    ['falhou', 'incerto: sem resposta do provedor em 0.3 s; repetido com a mesma chave'], ['aceito', null],
  ])
})

test('resultado incerto: queda de conexão, erro 5xx e resposta sem id; depois de 23 horas só fecha à mão', async (t) => {
  const p = await provedorFalso(t)
  for (const [passo, erro] of [
    ['cair', /^incerto: a conexão com o provedor caiu antes da resposta/],
    [{ status: 500, corpo: { name: 'application_error', message: 'erro inesperado' } }, /^incerto: 500 application_error: erro inesperado$/],
    [{ status: 200, corpo: { recebido: true } }, /^incerto: resposta 200 sem o id da mensagem$/],
    // Todo 409 é da chave de idempotência: o provedor já recebeu um pedido com ela, em curso ou com outro corpo.
    [{ status: 409, corpo: { name: 'concurrent_idempotent_requests', message: 'em curso' } }, /^incerto: 409 concurrent_idempotent_requests: em curso; .*painel do provedor.*"resolver"$/],
    [{ status: 409, corpo: { name: 'invalid_idempotent_request', message: 'outro corpo' } }, /^incerto: 409 invalid_idempotent_request: outro corpo; .*painel do provedor.*"resolver"$/],
    [{ status: 409, corpo: {} }, /^incerto: 409: \{\}; .*painel do provedor.*"resolver"$/],
  ] as const) {
    const c = await cenario()
    p.roteiro.push(passo)
    const antes = p.pedidos.length
    const r = await enviarOficiais(contexto(c, p.url).ctx, { confirmar: 4 })
    assert.deepEqual([r.incertos, p.pedidos.length - antes], [1, 1])
    assert.deepEqual(resumo(c.rankings), ['1:oficial:enviando'])
    assert.match(registros(c.rankings)[0].erro ?? '', erro)
  }

  const c = await cenario()
  p.roteiro.push('cair')
  await enviarOficiais(contexto(c, p.url).ctx, { confirmar: 4 })
  const tarde = contexto(c, p.url, { relogio: DOIS_DIAS_DEPOIS }).ctx
  const antes = p.pedidos.length
  // A chave de idempotência já venceu no provedor: a opção não repete mais.
  await assert.rejects(enviarOficiais(tarde, { confirmar: 4, repetirIncertos: true }), /há 3 gabinetes na fila e veio 4/)
  assert.equal(p.pedidos.length, antes)
  assert.throws(() => resolverIncerto(c.rankings, ID, 2, 'falhou', DOIS_DIAS_DEPOIS), /não há envio incerto do deputado 2/)
  resolverIncerto(c.rankings, ID, 1, 'falhou', DOIS_DIAS_DEPOIS)
  assert.match(registros(c.rankings)[0].erro ?? '', /^incerto: a conexão .*; conferido à mão: falhou$/)
  assert.equal(planejar(c.rankings, c.fontes, ID).gabinetes[0].situacao, 'pendente', 'conferido que não saiu, volta à fila')
  assert.equal((await enviarOficiais(tarde, { confirmar: 4 })).aceitos, 4)

  const outro = await cenario()
  p.roteiro.push('cair')
  await enviarOficiais(contexto(outro, p.url).ctx, { confirmar: 4 })
  resolverIncerto(outro.rankings, ID, 1, 'aceito', DOIS_DIAS_DEPOIS, 'id-visto-no-painel')
  assert.deepEqual(registros(outro.rankings).map((x) => [x.status, x.pid]), [['aceito', 'id-visto-no-painel']])
  assert.deepEqual(filaDeEnvio(planejar(outro.rankings, outro.fontes, ID), AGORA).map((g) => g.deputadoId), [2, 6, 3])
})

test('resultado incerto: a repetição em cadeia conta a janela do primeiro pedido, não da última tentativa', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const { ctx } = contexto(c, p.url)
  const em = (iso: string) => ({ ctx: { ...ctx, relogio: relogio(iso) }, instante: Date.parse(iso) })
  const ana = (instante: number) => {
    const plano = planejar(c.rankings, c.fontes, ID)
    return { g: plano.gabinetes[0], fila: filaDeEnvio(plano, instante, true).map((x) => x.deputadoId) }
  }
  // 12h00: o primeiro pedido chega ao provedor e a resposta se perde.
  p.roteiro.push('calar')
  await enviarOficiais(ctx, { confirmar: 4 })
  // 20 horas depois, dentro da janela: a repetição sai com a mesma chave e também fica sem resposta.
  const vinte = em('2026-12-11T08:00:00-03:00')
  assert.equal(repetivel(ana(vinte.instante).g, vinte.instante), true)
  p.roteiro.push('cair')
  const repeticao = await enviarOficiais(vinte.ctx, { confirmar: 4, repetirIncertos: true })
  assert.deepEqual([repeticao.aceitos, repeticao.incertos], [0, 1])
  assert.equal(p.pedidos.length, 2)
  assert.equal(ana(vinte.instante).g.primeiroPedidoEm, new Date(AGORA).toISOString(), 'a janela continua presa ao primeiro pedido')
  // 22 horas depois do primeiro pedido (2 depois da repetição): ainda dentro do prazo da chave.
  const vinteEDuas = em('2026-12-11T10:00:00-03:00')
  assert.equal(repetivel(ana(vinteEDuas.instante).g, vinteEDuas.instante), true)
  // 30 horas depois do primeiro pedido (10 depois da repetição): a chave pode ter vencido no provedor, que aceitaria
  // o pedido como novo. Contada da última tentativa, a janela ainda estaria aberta e a mensagem poderia sair duas vezes.
  const trinta = em('2026-12-11T18:00:00-03:00')
  const depois = ana(trinta.instante)
  assert.equal(depois.g.situacao, 'incerto')
  assert.equal(repetivel(depois.g, trinta.instante), false)
  assert.deepEqual(depois.fila, [2, 6, 3], 'só os pendentes; o incerto fica para quem conferir no painel')
  await assert.rejects(enviarOficiais(trinta.ctx, { confirmar: 4, repetirIncertos: true }), /há 3 gabinetes na fila e veio 4/)
  assert.equal(p.pedidos.length, 2, 'nenhum pedido novo ao gabinete incerto')
})

test('resultado incerto: 409 de mesma chave com outro corpo não devolve o gabinete à fila, e vencida a chave ele não recebe de novo', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const { ctx } = contexto(c, p.url)
  // O primeiro pedido chega ao provedor e a resposta se perde.
  p.roteiro.push('calar')
  await enviarOficiais(ctx, { confirmar: 4 })
  // O conteúdo muda entre as tentativas: um dos certificados da Ana é revogado.
  const daAna = certificadosDaEdicao(c.rankings, ID).find((x) => x.dados.premiado.deputadoId === 1 && x.dados.categoria.id === 'dimensao-cota')!
  revogar(c.rankings, daAna.codigo, 'erro de teste', DEPOIS)
  // A repetição leva a mesma chave com outro corpo, e o provedor responde 409: o primeiro pedido chegou lá.
  p.roteiro.push({ status: 409, corpo: { name: 'invalid_idempotent_request', message: 'a chave já foi usada com outro corpo' } })
  const repeticao = await enviarOficiais({ ...ctx, relogio: DEZ_MINUTOS_DEPOIS }, { confirmar: 4, repetirIncertos: true })
  // Dois dias depois a chave venceu no provedor, que aceitaria o pedido como novo. Sai o que a lista der como pendente.
  const tarde = { ...ctx, relogio: DOIS_DIAS_DEPOIS }
  const pendentes = filaDeEnvio(planejar(c.rankings, c.fontes, ID), Date.parse(DOIS_DIAS_DEPOIS.RELOGIO_SIMULADO))
  await enviarOficiais(tarde, { confirmar: pendentes.length })

  const paraAna = p.pedidos.filter((x) => x.corpo.to[0] === ENDERECOS[0])
  assert.equal(paraAna.length, 2, 'depois do 409 não sai pedido novo ao mesmo gabinete: a mensagem não chega duas vezes')
  assert.equal(paraAna[1].cabecalhos['idempotency-key'], paraAna[0].cabecalhos['idempotency-key'])
  assert.deepEqual(paraAna.map((x) => x.corpo.attachments.length), [8, 7], 'a mesma chave, com outro corpo')
  assert.deepEqual([repeticao.aceitos, repeticao.falhas, repeticao.incertos], [0, 0, 1], 'o 409 é incerto e para a fila')
  assert.match(repeticao.parouPor ?? '', /^resultado incerto no envio a Ana .*: 409 invalid_idempotent_request: .*confira no painel do provedor se a mensagem saiu e feche com "resolver"$/)
  assert.deepEqual(destinos(p.pedidos), [ENDERECOS[0], ENDERECOS[0], ...ENDERECOS.slice(1)], 'os outros três só saem no envio seguinte')
  const daAnaNoRegistro = registros(c.rankings).filter((x) => x.d === 1)
  assert.deepEqual(daAnaNoRegistro.map((x) => x.status), ['falhou', 'enviando'])
  assert.match(daAnaNoRegistro[1].erro ?? '', /^incerto: 409 invalid_idempotent_request: a chave já foi usada com outro corpo; .*painel do provedor.*"resolver"$/)
  assert.equal(planejar(c.rankings, c.fontes, ID).gabinetes[0].situacao, 'incerto')
  // A janela de repetição também passou: nem com a opção o pedido sai de novo.
  assert.equal((await enviarOficiais(tarde, { confirmar: 0, repetirIncertos: true })).naFila, 0)
  assert.equal(p.pedidos.length, 5)
  // Fecha-se à mão, com o que o painel do provedor mostrou.
  resolverIncerto(c.rankings, ID, 1, 'aceito', DOIS_DIAS_DEPOIS, 'id-visto-no-painel')
  assert.equal(planejar(c.rankings, c.fontes, ID).gabinetes[0].situacao, 'enviado')
})

test('cota: 429 para a fila na hora, com mensagem clara, e o que faltou sai depois', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const { ctx, ditas } = contexto(c, p.url)
  p.roteiro.push({ status: 200 }, { status: 429, corpo: { statusCode: 429, name: 'daily_quota_exceeded', message: 'You have reached your daily email sending quota.' } })
  const r = await enviarOficiais(ctx, { confirmar: 4 })
  assert.deepEqual([r.aceitos, r.falhas, r.incertos], [1, 1, 0])
  assert.match(r.parouPor ?? '', /recusou por cota ou ritmo \(429 daily_quota_exceeded\)\. A cota é de 100 e-mails por dia.*meia-noite UTC/)
  assert.equal(p.pedidos.length, 2, 'nenhum pedido depois do 429')
  assert.deepEqual(registros(c.rankings).map((x) => [x.d, x.status, x.erro]), [
    [1, 'aceito', null], [2, 'falhou', '429 daily_quota_exceeded: You have reached your daily email sending quota.'],
  ])
  assert.match(ditas[1], /Deputado Dois .*falhou \(429 daily_quota_exceeded/)
  const plano = planejar(c.rankings, c.fontes, ID)
  assert.match(textoDaLista(plano, AGORA), /tentativa anterior falhou em .*: 429 daily_quota_exceeded/)
  assert.match(textoDoEstado(plano), /enviados: 1; pendentes: 3; incertos: 0[\s\S]*tentativas oficiais que falharam: 1/)
  // O 429 diz que não saiu: o gabinete volta à fila e o novo pedido usa a mesma chave.
  assert.equal((await enviarOficiais(ctx, { confirmar: 3 })).aceitos, 3)
  assert.deepEqual(destinos(p.pedidos.slice(2)), ENDERECOS.slice(1))
  assert.equal(p.pedidos[2].cabecalhos['idempotency-key'], p.pedidos[1].cabecalhos['idempotency-key'])
  assert.deepEqual(resumo(c.rankings), ['1:oficial:aceito', '2:oficial:falhou', '2:oficial:aceito', '6:oficial:aceito', '3:oficial:aceito'])
})

test('falhas: chave recusada para na hora; erro de uma mensagem deixa a fila seguir até três seguidos', async (t) => {
  const p = await provedorFalso(t)
  const recusada = await cenario()
  p.roteiro.push({ status: 401, corpo: { name: 'validation_error', message: 'API key is invalid' } })
  const r = await enviarOficiais(contexto(recusada, p.url).ctx, { confirmar: 4 })
  assert.match(r.parouPor ?? '', /recusou a chave ou o remetente \(401 validation_error\)/)
  assert.deepEqual([p.pedidos.length, resumo(recusada.rankings)], [1, ['1:oficial:falhou']])

  const c = await cenario()
  const erro = { status: 422, corpo: { name: 'missing_required_field', message: 'falta campo' } }
  p.roteiro.push(erro, { status: 200 }, erro, erro)
  const s = await enviarOficiais(contexto(c, p.url).ctx, { confirmar: 4 })
  assert.deepEqual([s.aceitos, s.falhas, s.parouPor], [1, 3, null])
  assert.deepEqual(resumo(c.rankings), ['1:oficial:falhou', '2:oficial:aceito', '6:oficial:falhou', '3:oficial:falhou'])
  p.roteiro.push(erro, erro, erro)
  const u = await enviarOficiais(contexto(c, p.url).ctx, { confirmar: 3 })
  assert.deepEqual([u.falhas, u.parouPor], [3, '3 falhas seguidas'])
})

test('chave: arquivo com permissão mais aberta que 600 é recusado, e a mensagem não mostra a chave', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'envio-chave-'))
  try {
    const arquivo = join(pasta, 'chave')
    writeFileSync(arquivo, `${CHAVE}\n`)
    for (const modo of [0o644, 0o640, 0o604, 0o620, 0o660, 0o700, 0o666]) {
      chmodSync(arquivo, modo)
      assert.throws(() => lerChave(arquivo), (e: Error) => e.message.includes(`permissão ${modo.toString(8)}`) && !e.message.includes(CHAVE) && !e.message.includes(pasta), modo.toString(8))
      assert.throws(() => provedorDoAmbiente({ RESEND_CHAVE_ARQUIVO: arquivo }), /o máximo aceito é 600/)
    }
    for (const modo of [0o600, 0o400]) {
      chmodSync(arquivo, modo)
      assert.equal(lerChave(arquivo), CHAVE)
    }
    assert.throws(() => lerChave(undefined), /RESEND_CHAVE_ARQUIVO não definida/)
    assert.throws(() => lerChave(join(pasta, 'nada')), /não existe/)
    assert.throws(() => lerChave(pasta), /não aponta para um arquivo/)
    assert.deepEqual(provedorDoAmbiente({ RESEND_CHAVE_ARQUIVO: arquivo }), { url: 'https://api.resend.com', chave: CHAVE })
    assert.equal(provedorDoAmbiente({ RESEND_CHAVE_ARQUIVO: arquivo, RESEND_URL: 'http://127.0.0.1:9/' }).url, 'http://127.0.0.1:9')
    assert.throws(() => provedorDoAmbiente({ RESEND_CHAVE_ARQUIVO: arquivo, RESEND_URL: 'http://exemplo.test' }), /RESEND_URL só aceita/)
    chmodSync(arquivo, 0o600)
    writeFileSync(arquivo, 'duas palavras\n')
    assert.throws(() => lerChave(arquivo), /a chave e mais nada/)
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('chave: vazia ou com caractere fora do ASCII visível (0x21 a 0x7E) é recusada, e a mensagem não a mostra', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'envio-chave-'))
  try {
    const arquivo = join(pasta, 'chave')
    writeFileSync(arquivo, '', { mode: 0o600 })
    chmodSync(arquivo, 0o600)
    const ruins: (string | Buffer)[] = [
      '', '\n', ' \t\r\n', 'SEGREDO com espaço', 'SEGREDO-com-acento-é', 'SEGREDO\u0000resto', 'SEGREDO\u007f', 'SEGREDO\rresto', 'SEGREDO\u200bresto', 'SEGREDO\u00a0resto',
      Buffer.from([0x53, 0x45, 0x47, 0xff, 0x52]),
    ]
    for (const [i, conteudo] of ruins.entries()) {
      writeFileSync(arquivo, conteudo)
      assert.throws(
        () => lerChave(arquivo),
        (e: Error) => /a chave e mais nada: só caracteres ASCII visíveis/.test(e.message) && !e.message.includes('SEG') && !e.message.includes(pasta),
        `conteúdo ${i}`,
      )
      // O erro vem ao montar o provedor, antes de qualquer pedido: caractere que o cabeçalho não aceita não vira envio incerto.
      assert.throws(() => provedorDoAmbiente({ RESEND_CHAVE_ARQUIVO: arquivo, RESEND_URL: 'http://127.0.0.1:9' }), /a chave e mais nada/, `conteúdo ${i}`)
    }
    const visivel = Array.from({ length: 0x7e - 0x21 + 1 }, (_, i) => String.fromCharCode(0x21 + i)).join('')
    writeFileSync(arquivo, `${visivel}\n`)
    assert.equal(lerChave(arquivo), visivel, 'todo o ASCII visível vale')
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('endereço do provedor: só a API do Resend ou, em teste, 127.0.0.1 com porta; o resto é recusado antes de ler a chave', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'envio-url-'))
  try {
    const arquivo = join(pasta, 'chave')
    writeFileSync(arquivo, `${CHAVE}\n`, { mode: 0o600 })
    chmodSync(arquivo, 0o600)
    for (const url of [undefined, '', '  ', 'https://api.resend.com', ' https://api.resend.com/ ']) {
      assert.equal(provedorDoAmbiente({ RESEND_CHAVE_ARQUIVO: arquivo, RESEND_URL: url }).url, 'https://api.resend.com')
    }
    assert.equal(provedorDoAmbiente({ RESEND_CHAVE_ARQUIVO: arquivo, RESEND_URL: 'http://127.0.0.1:65535' }).url, 'http://127.0.0.1:65535')
    // O arquivo da chave não existe: se a recusa viesse depois da leitura, o erro seria o do arquivo.
    const semChave = join(pasta, 'nada')
    for (const url of [
      'https://exemplo.test', 'https://api.resend.com.exemplo.test', 'https://exemplo.test/api.resend.com', 'https://api.resend.com@exemplo.test',
      `https://${em('usuario:senha', 'api.resend.com')}`, 'https://api.resend.com:8443', 'https://api.resend.com/emails', 'https://api.resend.com?x=1', 'https://api.resend.com#x',
      'http://api.resend.com', 'https://API.RESEND.COM', 'https://127.0.0.1:9', 'http://127.0.0.1', 'http://127.0.0.1:0', 'http://127.0.0.1:65536', 'http://127.0.0.1:9/caminho',
      'http://127.0.0.1.exemplo.test:9', 'http://usuario@127.0.0.1:9', 'http://localhost:9', 'http://[::1]:9', 'http://127.0.0.2:9', 'http://0.0.0.0:9', 'ftp://127.0.0.1:9',
      'isto não é endereço',
    ]) {
      assert.throws(
        () => provedorDoAmbiente({ RESEND_CHAVE_ARQUIVO: semChave, RESEND_URL: url }),
        // A mensagem é fixa: não repete o valor recusado, que pode trazer usuário e senha.
        /^Error: RESEND_URL só aceita https:\/\/api\.resend\.com; para teste, http:\/\/127\.0\.0\.1:<porta>$/,
        url,
      )
    }
    assert.throws(() => provedorDoAmbiente({ RESEND_CHAVE_ARQUIVO: semChave }), /não existe/, 'com endereço aceito, a chave é lida')
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('chave: não vai ao banco nem às linhas ditas, mesmo quando o provedor a devolve no erro', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const { ctx, ditas } = contexto(c, p.url)
  p.roteiro.push({ status: 422, corpo: { name: `nome-${CHAVE}`, message: `a chave ${CHAVE} não serve\ncom quebra de linha` } }, { status: 200, corpo: { id: `id-${CHAVE}` } })
  await enviarOficiais(ctx, { confirmar: 4, limite: 2 })
  const gravado = registros(c.rankings)
  assert.equal(gravado[0].erro, '422 nome-[chave]: a chave [chave] não serve com quebra de linha')
  assert.equal(gravado[1].pid, 'id-[chave]')
  assert.ok(!JSON.stringify(gravado).includes(CHAVE) && !ditas.join('\n').includes(CHAVE))
  assert.ok(!c.rankings.serialize().includes(CHAVE), 'a chave não está em lugar nenhum do banco')
})

test('prova: vai ao endereço de conferência com a faixa, fica registrada como prova e não conta como envio oficial', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const { ctx } = contexto(c, p.url)
  await assert.rejects(enviarProva(ctx, 1, 'dep.ana@camara.leg.br'), /não vai a endereço da Câmara/)
  await assert.rejects(enviarProva(ctx, 1, 'a@exemplo.test, b@exemplo.test'), /um só/)
  await assert.rejects(enviarProva(ctx, 99, 'conferencia@exemplo.test'), /não tem certificado válido/)
  assert.deepEqual([p.pedidos.length, registros(c.rankings).length], [0, 0])

  assert.deepEqual(await enviarProva(ctx, 1, 'conferencia@exemplo.test'), { tipo: 'aceito', id: 'falso-1' })
  assert.deepEqual(await enviarProva(ctx, 4, 'conferencia@exemplo.test'), { tipo: 'aceito', id: 'falso-2' }, 'a prova serve também para quem não tem endereço oficial')
  const [x, y] = p.pedidos
  assert.deepEqual(x.corpo.to, ['conferencia@exemplo.test'])
  assert.equal(x.corpo.subject, '[PROVA] Prêmio Observatório da Câmara: certificados de 1º lugar de Ana <b>Teste</b> & "Cia"')
  assert.ok(x.corpo.html.includes('PROVA. Cópia de teste') && x.corpo.text.startsWith('PROVA. Cópia de teste'))
  assert.equal(x.corpo.attachments.length, 8)
  assert.equal(x.cabecalhos['idempotency-key'], 'premio-camara/L57/prova/1/1')
  assert.notEqual(x.cabecalhos['idempotency-key'], chaveDeIdempotencia(ID, 1))
  assert.notEqual(x.cabecalhos['idempotency-key'], y.cabecalhos['idempotency-key'])
  assert.deepEqual(registros(c.rankings).map((r) => [r.d, r.tipo, r.status, r.para, r.pid]), [
    [1, 'prova', 'aceito', 'conferencia@exemplo.test', 'falso-1'], [4, 'prova', 'aceito', 'conferencia@exemplo.test', 'falso-2'],
  ])

  // Para o envio oficial nada mudou: os quatro continuam pendentes e recebem.
  const plano = planejar(c.rankings, c.fontes, ID)
  assert.deepEqual(plano.gabinetes.map((g) => g.situacao), ['pendente', 'pendente', 'sem-endereco', 'pendente', 'sem-endereco', 'pendente'])
  assert.match(textoDoEstado(plano), /enviados: 0; pendentes: 4;[\s\S]*provas: 2 aceitas de 2/)
  assert.equal((await enviarOficiais(ctx, { confirmar: 4 })).aceitos, 4)
  assert.deepEqual(destinos(p.pedidos.slice(2)), ENDERECOS)
  assert.ok(!p.pedidos[2].corpo.html.includes('PROVA') && !p.pedidos[2].corpo.subject.includes('PROVA'))
})

test('envio avulso: só a quem não tem endereço oficial, registrado como oficial, sem faixa de prova e sem repetir', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const { ctx } = contexto(c, p.url)
  assert.equal(enderecoAvulso(' Contato@Exemplo.test '), 'contato@exemplo.test')
  for (const ruim of ['', 'a@exemplo.test, b@exemplo.test', 'Nome <a@exemplo.test>', 'dep.quatro@camara.leg.br']) {
    await assert.rejects(enviarAvulso(ctx, 4, ruim), /envio avulso/)
  }
  await assert.rejects(enviarAvulso(ctx, 1, 'contato@exemplo.test'), /só para quem não tem endereço oficial/)
  await assert.rejects(enviarAvulso(ctx, 99, 'contato@exemplo.test'), /não tem certificado válido/)
  assert.equal(p.pedidos.length, 0, 'recusa acontece antes da rede')

  const r = await enviarAvulso(ctx, 4, 'contato@exemplo.test')
  assert.equal(r.tipo, 'aceito')
  assert.deepEqual(destinos(p.pedidos), ['contato@exemplo.test'])
  assert.doesNotMatch(p.pedidos[0].corpo.subject, /PROVA/)
  assert.equal(p.pedidos[0].cabecalhos['idempotency-key'], chaveDeIdempotencia(ID, 4))
  assert.deepEqual(resumo(c.rankings), ['4:oficial:aceito'])
  assert.equal(registros(c.rankings)[0].para, 'contato@exemplo.test')
  assert.equal(planejar(c.rankings, c.fontes, ID).gabinetes.find((g) => g.deputadoId === 4)?.situacao, 'enviado')
  await assert.rejects(enviarAvulso(ctx, 4, 'contato@exemplo.test'), /"enviado"/)
  assert.equal(p.pedidos.length, 1)
})

test('envio avulso: resultado incerto fica registrado e não se repete', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const { ctx } = contexto(c, p.url)
  p.roteiro.push({ status: 500 })
  assert.equal((await enviarAvulso(ctx, 4, 'contato@exemplo.test')).tipo, 'incerto')
  await assert.rejects(enviarAvulso(ctx, 4, 'contato@exemplo.test'), /"incerto"/)
  assert.equal(p.pedidos.length, 1)
})

test('envio avulso: edição não divulgada não envia', async (t) => {
  const c = await cenario({ divulgar: false })
  const p = await provedorFalso(t)
  await assert.rejects(enviarAvulso(contexto(c, p.url).ctx, 4, 'contato@exemplo.test'), /só sai depois de divulgada/)
  assert.equal(p.pedidos.length, 0)
})

test('certificado revogado não vai em anexo nem no texto, e quem só tinha revogado sai da lista', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const todos = certificadosDaEdicao(c.rankings, ID)
  const daAna = todos.find((x) => x.dados.premiado.deputadoId === 1 && x.dados.categoria.id === 'dimensao-cota')!
  const doTres = todos.find((x) => x.dados.premiado.deputadoId === 3)!
  revogar(c.rankings, daAna.codigo, 'erro de teste', DEPOIS)
  revogar(c.rankings, doTres.codigo, 'erro de teste', DEPOIS)
  const plano = planejar(c.rankings, c.fontes, ID)
  assert.deepEqual(plano.gabinetes.map((g) => [g.deputadoId, g.certificados.length]), [[1, 7], [2, 2], [4, 2], [6, 2], [5, 2]])
  await assert.rejects(enviarOficiais(contexto(c, p.url).ctx, { confirmar: 4 }), /há 3 gabinetes na fila/)
  assert.equal((await enviarOficiais(contexto(c, p.url).ctx, { confirmar: 3 })).aceitos, 3)
  assert.deepEqual(destinos(p.pedidos), ENDERECOS.slice(0, 3))
  const [ana] = p.pedidos
  assert.equal(ana.corpo.attachments.length, 7)
  assert.ok(ana.corpo.attachments.every((a) => !a.filename.includes('uso-da-cota')))
  assert.ok(!ana.corpo.attachments.some((a) => Buffer.from(a.content, 'base64').toString('latin1').includes(daAna.codigo)))
  assert.ok(!ana.corpo.html.includes(daAna.codigo) && !ana.corpo.text.includes(daAna.codigo) && !ana.corpo.text.includes('Menor uso da cota'))
  assert.match(ana.corpo.text, /em sete categorias do Prêmio Observatório da Câmara, 57ª Legislatura,/)
  assert.ok(!JSON.stringify(p.pedidos.map((x) => x.corpo.text)).includes(doTres.codigo))
})

test('anexo: PDF que não bate com o hash da emissão interrompe antes de registrar e de pedir', async (t) => {
  const c = await cenario()
  const p = await provedorFalso(t)
  const [primeiro] = certificadosDaEdicao(c.rankings, ID)
  c.rankings.prepare(`UPDATE premio_certificados SET pdf = ? WHERE codigo = ?`).run(Buffer.from('%PDF-1.7 trocado'), primeiro.codigo)
  await assert.rejects(enviarOficiais(contexto(c, p.url).ctx, { confirmar: 4 }), /não bate com o SHA-256 da emissão/)
  assert.deepEqual([p.pedidos.length, registros(c.rankings).length], [0, 0])
})

const API = fileURLToPath(new URL('..', import.meta.url))
const COMANDO = fileURLToPath(new URL('../src/runtime/node/premio-envio.ts', import.meta.url))

/** Roda a linha de comando em outro processo, com ambiente montado do zero: nada do ambiente de quem testa chega lá. */
function rodar(args: string[], env: Record<string, string>): Promise<{ codigo: number | null; saida: string }> {
  return new Promise((ok, falha) => {
    const filho = spawn(process.execPath, ['--import', 'tsx', COMANDO, ...args], {
      cwd: API, stdio: ['ignore', 'pipe', 'pipe'],
      env: { PATH: process.env.PATH ?? '', TMPDIR: tmpdir(), ENVIRONMENT: 'development', RELOGIO_SIMULADO: DEPOIS.RELOGIO_SIMULADO, ...env },
    })
    let saida = ''
    filho.stdout.on('data', (b) => { saida += String(b) })
    filho.stderr.on('data', (b) => { saida += String(b) })
    filho.on('error', falha)
    filho.on('close', (codigo) => ok({ codigo, saida }))
  })
}

test('linha de comando: lista por padrão, envia com a chave do arquivo e não a mostra; permissão aberta e confirmação errada não enviam', async (t) => {
  const p = await provedorFalso(t)
  const raiz = mkdtempSync(join(tmpdir(), 'envio-cli-'))
  try {
    mkdirSync(join(raiz, 'dados'))
    writeFileSync(caminhoFontes(raiz, 57), fontesFicticias().serialize())
    const rankings = abrirRankings(caminhoRankings(raiz))
    await edicaoFicticia(rankings)
    rankings.close()
    const arquivo = join(raiz, 'chave')
    writeFileSync(arquivo, `${CHAVE}\n`, { mode: 0o600 })
    chmodSync(arquivo, 0o600)
    const env = { DADOS_DIR: raiz, RESEND_URL: p.url, RESEND_CHAVE_ARQUIVO: arquivo }
    const gravados = () => {
      const db = abrirRankings(caminhoRankings(raiz), { somenteLeitura: true })
      try { return resumo(db) } finally { db.close() }
    }

    // Sem ação, lista. Não precisa da chave nem da rede.
    const lista = await rodar(['--legislatura=57'], { DADOS_DIR: raiz })
    assert.equal(lista.codigo, 0, lista.saida)
    assert.match(lista.saida, /A enviar \(4\)[\s\S]*Sem endereço oficial \(2\)[\s\S]*premio-envio enviar --confirmar=4/)

    const errada = await rodar(['enviar', '--confirmar=5', '--legislatura=57'], env)
    assert.equal(errada.codigo, 1)
    assert.match(errada.saida, /\[prêmio-envio\] ERRO: a confirmação não bate: há 4 gabinetes na fila e veio 5/)
    const semNumero = await rodar(['enviar', '--legislatura=57'], env)
    assert.match(semNumero.saida, /ERRO: informe --confirmar=N/)

    chmodSync(arquivo, 0o644)
    const aberta = await rodar(['enviar', '--confirmar=4', '--legislatura=57'], env)
    assert.equal(aberta.codigo, 1)
    assert.match(aberta.saida, /ERRO: o arquivo da chave tem permissão 644: o máximo aceito é 600/)
    assert.deepEqual([p.pedidos.length, gravados()], [0, []], 'até aqui nada saiu nem foi registrado')

    chmodSync(arquivo, 0o600)
    const envio = await rodar(['enviar', '--confirmar=4', '--limite=2', '--legislatura=57'], env)
    assert.equal(envio.codigo, 0, envio.saida)
    assert.match(envio.saida, /fila de 4: 2 aceitos, 0 com falha, 0 incertos, 0 pulados[\s\S]*enviados: 2; pendentes: 2;/)
    assert.deepEqual(p.pedidos.map((x) => x.cabecalhos.authorization), [`Bearer ${CHAVE}`, `Bearer ${CHAVE}`])
    assert.deepEqual(destinos(p.pedidos), ENDERECOS.slice(0, 2))
    assert.deepEqual(gravados(), ['1:oficial:aceito', '2:oficial:aceito'])

    const prova = await rodar(['prova', '--deputado=1', '--para=conferencia@exemplo.test', '--legislatura=57'], env)
    assert.equal(prova.codigo, 0, prova.saida)
    assert.match(prova.saida, /prova aceita pelo provedor \(falso-3\)/)
    assert.deepEqual(p.pedidos[2].corpo.to, ['conferencia@exemplo.test'])

    const pasta = join(raiz, 'previa')
    const previa = await rodar(['previa', '--deputado=3', `--pasta=${pasta}`, '--legislatura=57'], { DADOS_DIR: raiz })
    assert.equal(previa.codigo, 0, previa.saida)
    assert.ok(existsSync(join(pasta, 'mensagem.html')) && existsSync(join(pasta, 'mensagem.txt')))
    const estado = await rodar(['estado', '--legislatura=57'], { DADOS_DIR: raiz })
    assert.match(estado.saida, /enviados: 2; pendentes: 2; incertos: 0; sem endereço oficial: 2\n.*provas: 1 aceitas de 1/)
    assert.equal(p.pedidos.length, 3, 'prévia e estado não usam a rede')

    for (const r of [lista, errada, semNumero, aberta, envio, prova, previa, estado]) assert.ok(!r.saida.includes(CHAVE), 'a chave não aparece na saída')
    for (const nome of readdirSync(join(raiz, 'dados'))) assert.ok(!readFileSync(join(raiz, 'dados', nome)).includes(CHAVE), `a chave não está em ${nome}`)
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})
