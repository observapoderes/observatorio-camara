/**
 * Certificado do prêmio: o que a página diz, o que ela escapa e o PDF que o Chrome devolve.
 * Os testes do PDF pedem o Chrome e os recursos de assets/certificado; sem eles, são pulados.
 */
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { homedir, hostname, tmpdir, userInfo } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import {
  contarPaginas, dataPorExtenso, enderecoDeVerificacao, fontesAusentes, gerarCertificado, htmlDoCertificado, nomeDoArquivo,
} from '../src/premio/certificado'
import { CADEIRAS, caber, cadeirasDaBancada, largura, legendaDoPlenario, linhaDeCargo, peloEstado } from '../src/premio/certificado-arte'
import type { DadosCertificado } from '../src/premio/tipos'

// O site não é pacote de módulos ES: o gráfico dele entra por require, com os tipos do próprio arquivo.
const { CADEIRAS_POR_UF, ORDEM_UFS, caminhosDasCadeiras } =
  createRequire(import.meta.url)('../../web/src/lib/plenario') as typeof import('../../web/src/lib/plenario')

const RECURSOS = fileURLToPath(new URL('../assets/certificado/', import.meta.url))
const MARCA = fileURLToPath(new URL('../../web/public/marca/assinatura-horizontal-branca.svg', import.meta.url))
const semRecursos = !existsSync(path.join(RECURSOS, 'fontes/Archivo-Regular.woff2')) && 'sem os recursos do certificado'
const semChrome = !existsSync(process.env.CHROME_PATH ?? '/usr/bin/google-chrome') && 'sem Chrome nesta máquina'

/** Certificado fictício; `mudar` ajusta o caso. */
function dados(mudar: (d: DadosCertificado) => void = () => {}): DadosCertificado {
  const d: DadosCertificado = {
    codigo: 'CAM57-TEST-0001',
    edicao: { id: '57', legislatura: 57, titulo: 'Prêmio Observatório da Câmara, 57ª Legislatura', periodo: { inicio: '2023-02-01', fim: '2026-11-30' } },
    categoria: { id: 'estado-ac', eixo: 'estado', titulo: 'Destaque Acre', recorte: 'AC', concorrentes: 7 },
    premiado: { deputadoId: 1, nome: 'Fulana de Tal', partido: 'ABC', uf: 'AC', meses: 46, nota: 67.6, valor: 67.6 },
    cargo: 'Deputada Federal pelo Acre, ABC',
    metodologia: 'v1',
    apuracao: '3f9a1c7be204',
    emitidoEm: '2026-12-24T12:00:00-03:00',
  }
  mudar(d)
  return d
}

/** O pior caso de espaço: nome em duas linhas, a linha de cargo, o título e a legenda mais compridos, o partido mais largo. */
const apertado = () => dados((d) => {
  d.cargo = 'Exerceu o mandato pelo Rio Grande do Norte na 57ª Legislatura, SOLIDARIEDADE'
  d.premiado = { ...d.premiado, nome: 'Maria Aparecida Mascarenhas de Vasconcelos', partido: 'SOLIDARIEDADE', uf: 'RN' }
  d.categoria = { ...d.categoria, eixo: 'regiao', titulo: 'Destaque Rio Grande do Norte', recorte: 'NE', concorrentes: 150 }
})

/** O que se lê na página, sem estilo, desenho nem marcação. */
const visivel = (html: string) => html.replace(/<style>[\s\S]*?<\/style>/g, ' ').replace(/<svg[\s\S]*?<\/svg>/g, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ')

/** O que identifica a máquina e quem a usa. Trecho curto demais casaria com um byte qualquer do arquivo. */
const daMaquina = () => [...new Set([hostname(), hostname().split('.')[0], userInfo().username, homedir()])].filter((s) => s.length >= 4)

test('o certificado diz prêmio, edição, premiado, categoria, valor, concorrentes, período, emissão e verificação', () => {
  const texto = visivel(htmlDoCertificado(dados()))
  for (const trecho of [
    'Prêmio Observatório da Câmara', '57ª Legislatura', 'Iniciativa independente, sem vínculo com a Câmara dos Deputados, partidos ou governo',
    'Fulana de Tal', 'Deputada Federal pelo Acre, ABC',
    'Certificado de 1º lugar', 'Destaque Acre', '67,6 nota no índice, de 0 a 100', 'Concorrentes 7',
    'Período apurado 1º de fevereiro de 2023 a 30 de novembro de 2026', 'Emissão 24 de dezembro de 2026',
    'Código de verificação CAM57-TEST-0001', 'camara.observasenado.org/premiacao/verificar/ ?codigo=CAM57-TEST-0001',
    'O prêmio mede atividade registrada nos dados abertos, não mérito. Nota pela versão 1, preliminar, da metodologia; apuração 3f9a1c7be204.',
  ]) assert.ok(texto.includes(trecho), trecho)
  assert.equal(texto.match(/Iniciativa independente/g)?.length, 1, 'a ressalva aparece uma vez')
  assert.ok(texto.indexOf('Iniciativa independente') < texto.indexOf('Fulana de Tal'), 'e vem logo abaixo do título, antes do nome')
  assert.ok(texto.trim().endsWith('As 513 cadeiras da Câmara, por estado. Em branco, as 8 do Acre.'))

  const dimensao = visivel(htmlDoCertificado(dados((d) => {
    d.categoria = { id: 'dimensao-produtividade', eixo: 'dimensao', titulo: 'Produtividade', recorte: 'produtividade', concorrentes: 505 }
    d.premiado.valor = 91
    d.metodologia = 'v2'
  })))
  assert.ok(dimensao.includes('91,0 nota na dimensão, de 0 a 100'), 'uma casa, com vírgula')
  assert.ok(dimensao.includes('Concorrentes 505'))
  assert.ok(dimensao.includes('Nota pela versão 2 da metodologia;'), 'só a versão 1 é preliminar')
})

test('a ressalva de independência sai em 10 pt ou mais, na cor do texto, e o rodapé em 9 pt ou mais', () => {
  const html = htmlDoCertificado(dados())
  const regra = (seletor: string) => new RegExp(`^${seletor}\\{([^}]*)\\}`, 'm').exec(html)?.[1] ?? ''
  const corpo = (r: string) => Number(/font-size:([\d.]+)pt/.exec(r)?.[1])
  assert.ok(corpo(regra('\\.ressalva')) >= 10, regra('\\.ressalva'))
  assert.ok(!/color/.test(regra('\\.ressalva')), 'a ressalva herda a cor do texto')
  assert.ok(corpo(regra('footer')) >= 9, regra('footer'))
})

test('linha de cargo: deputada, deputado, fora do exercício e sem o campo de sexo na fonte', () => {
  const emExercicio = { legislatura: 57, emExercicio: true }
  const fora = { legislatura: 57, emExercicio: false }
  assert.equal(linhaDeCargo({ ...emExercicio, uf: 'RJ', partido: 'PSD', sexo: 'F' }), 'Deputada Federal pelo Rio de Janeiro, PSD')
  assert.equal(linhaDeCargo({ ...emExercicio, uf: 'AC', partido: 'REPUBLICANOS', sexo: 'M' }), 'Deputado Federal pelo Acre, REPUBLICANOS')
  for (const sexo of ['F', 'M', null]) {
    assert.equal(linhaDeCargo({ ...fora, uf: 'AP', partido: 'MDB', sexo }), 'Exerceu o mandato pelo Amapá na 57ª Legislatura, MDB')
  }
  for (const sexo of [null, undefined, '', 'X']) {
    assert.equal(linhaDeCargo({ ...emExercicio, uf: 'AP', partido: 'MDB', sexo }), 'Mandato pelo Amapá na 57ª Legislatura, MDB')
  }
  assert.equal(linhaDeCargo({ ...emExercicio, uf: 'AL', partido: 'P1', sexo: ' f ' }), 'Deputada Federal por Alagoas, P1')
  assert.equal(linhaDeCargo({ ...fora, uf: 'BA', partido: 'P1', sexo: 'M' }), 'Exerceu o mandato pela Bahia na 57ª Legislatura, P1')
})

test('o texto que vem de fora sai escapado', () => {
  const html = htmlDoCertificado(dados((d) => {
    d.codigo = 'X"><script>1</script>'
    d.premiado.nome = 'A<i>&"\''
    d.cargo = 'Deputada Federal <em>, <script>alert(1)</script>'
    d.premiado.uf = '<em>'
    d.categoria.titulo = 'Destaque <u>'
    d.metodologia = 'v9<i>'
    d.apuracao = '"><img src=x>'
    ;(d.edicao as { legislatura: unknown }).legislatura = '<i>57'
    ;(d.premiado as { valor: unknown }).valor = '<u>9'
  }))
  assert.ok(!/<script|<img src=x|<i>|<u>|<em>/.test(html))
  assert.ok(html.includes('A&lt;i&gt;&amp;&quot;&#39;'))
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.equal(html.match(/<img\b/g)?.length, 1)
  assert.deepEqual([...html.matchAll(/<a href="([^"]*)"/g)].map((m) => m[1]),
    ['https://camara.observasenado.org/premiacao/verificar/?codigo=X%22%3E%3Cscript%3E1%3C%2Fscript%3E'])
  assert.equal(enderecoDeVerificacao('A B&C'), 'https://camara.observasenado.org/premiacao/verificar/?codigo=A%20B%26C')
})

test('a página imprime a linha de cargo gravada, não puxa nada de fora e é a mesma para os mesmos dados', () => {
  const html = htmlDoCertificado(apertado())
  assert.ok(html.includes('<p class="cargo">Exerceu o mandato pelo Rio Grande do Norte na 57ª Legislatura, SOLIDARIEDADE</p>'))
  assert.ok(!/Deputad[oa](?:\(a\))? Federal/.test(html), 'a página não acrescenta cargo ao que foi gravado')
  assert.deepEqual([...html.matchAll(/(?:src="|url\()([^")]+)/g)].map((m) => m[1]).sort(),
    ['assinatura.svg', 'fontes/Archivo-Regular.woff2', 'fontes/Archivo-SemiBold.woff2', 'fontes/ArchivoEstreita-Bold.woff2'])
  assert.ok(!/<script|<link|@import|<iframe/.test(html))
  assert.equal(html, htmlDoCertificado(apertado()))
  for (const trecho of daMaquina()) assert.ok(!html.includes(trecho), 'a página traz dado da máquina')
})

test('datas por extenso valem pelo dia de Brasília', () => {
  assert.equal(dataPorExtenso('2023-02-01'), '1º de fevereiro de 2023')
  assert.equal(dataPorExtenso('2026-11-30'), '30 de novembro de 2026')
  assert.equal(dataPorExtenso('2027-01-01T01:00:00Z'), '31 de dezembro de 2026')
  assert.throws(() => dataPorExtenso('ontem'), /Data inválida/)
})

test('o nome do arquivo não tem acento, espaço nem maiúscula', () => {
  assert.equal(nomeDoArquivo(dados()), 'certificado-premio-camara-57-destaque-acre-fulana-de-tal.pdf')
  const dificil = nomeDoArquivo(dados((d) => { d.premiado.nome = ' José Antônio D’Ávila Ção/../x '; d.categoria.titulo = 'Destaque Rio Grande do Norte' }))
  assert.equal(dificil, 'certificado-premio-camara-57-destaque-rio-grande-do-norte-jose-antonio-d-avila-cao-x.pdf')
  assert.match(nomeDoArquivo(dados((d) => { d.premiado.nome = '···' })), /^[a-z0-9]+(?:-[a-z0-9]+)*\.pdf$/)
})

test('nome comprido diminui ou vai para duas linhas, sem corte e dentro da coluna', () => {
  assert.deepEqual(caber('Fulana', 145, 21, 13), { corpo: 21, linhas: ['Fulana'] })
  for (const nome of ['Defensora Sicrana de Tal', 'Dr. Beltrano de Tal', 'Maria Aparecida Mascarenhas de Vasconcelos', 'Luís  de   Moreira e Nogueira Cavalcanti de Mascarenhas']) {
    const { corpo, linhas } = caber(nome, 145, 21, 13)
    assert.equal(linhas.join(' '), nome.replace(/\s+/g, ' '), 'nada é cortado')
    assert.ok(linhas.length <= 2 && corpo <= 21)
    for (const l of linhas) assert.ok(largura(l) * corpo <= 145, `${l} passa da coluna`)
  }
  assert.equal(caber('Maria Aparecida Mascarenhas de Vasconcelos', 145, 21, 13).linhas.length, 2)
})

test('o plenário do certificado tem a geometria do gráfico do site', () => {
  assert.deepEqual(CADEIRAS, CADEIRAS_POR_UF)
  assert.equal(Object.values(CADEIRAS).reduce((s, n) => s + n, 0), 513)
  const numeros = (d: string) => (d.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number)
  for (const uf of ORDEM_UFS) assert.deepEqual(numeros(cadeirasDaBancada(uf)), numeros(caminhosDasCadeiras(uf).join('')), uf)
})

test('a legenda do plenário diz o estado e, na categoria de região, a região', () => {
  assert.deepEqual(['AC', 'AL', 'BA', 'XX'].map(peloEstado), ['pelo Acre', 'por Alagoas', 'pela Bahia', 'por XX'])
  assert.equal(legendaDoPlenario(dados()), 'As 513 cadeiras da Câmara, por estado. Em branco, as 8 do Acre.')
  assert.equal(legendaDoPlenario(apertado()),
    'As 513 cadeiras da Câmara, por estado. Em tom claro, as da Região Nordeste; em branco, as 8 do Rio Grande do Norte.')
})

test('a assinatura é a da marca do Observatório da Câmara', { skip: semRecursos }, () => {
  const svg = readFileSync(path.join(RECURSOS, 'assinatura.svg'), 'utf8')
  assert.match(svg, /aria-label="Observatório da Câmara"/)
  assert.ok(!/senado/i.test(svg))
  if (existsSync(MARCA)) assert.equal(svg, readFileSync(MARCA, 'utf8'), 'a assinatura se afastou da marca')
})

test('contagem de páginas e de fontes lê o PDF sem abrir programa', () => {
  assert.equal(contarPaginas(Buffer.from('<</Type /Pages /Count 2>> <</Type /Page>> <</Type/Page /Parent 1 0 R>>')), 2)
  assert.deepEqual(fontesAusentes(Buffer.from('/FontName /AAAAAA+Archivo-Regular')), ['Archivo-SemiBold', 'ArchivoEstreita-Bold'])
})

// ─── PDF ────────────────────────────────────────────────────────────────────

/** Roda com uma pasta temporária só deste teste e devolve o que sobrou nela. */
async function emPastaPropria<T>(f: () => Promise<T>): Promise<{ valor?: T; erro?: unknown; sobras: string[] }> {
  const antes = process.env.TMPDIR
  const pasta = mkdtempSync(path.join(tmpdir(), 'tc-'))
  process.env.TMPDIR = pasta
  try {
    try {
      const valor = await f()
      return { valor, sobras: readdirSync(pasta) }
    } catch (erro) {
      return { erro, sobras: readdirSync(pasta) }
    }
  } finally {
    if (antes === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = antes
    rmSync(pasta, { recursive: true, force: true })
  }
}

const utf16be = (s: string) => Buffer.from(s, 'utf16le').swap16()
const contem = (pdf: Buffer, s: string) => pdf.includes(Buffer.from(s, 'latin1')) || pdf.includes(utf16be(s))

/** Campos de texto do dicionário de informações do PDF, decodificados. */
function informacoes(pdf: Buffer): Record<string, string> {
  const saida: Record<string, string> = {}
  const campos = /\/(Title|Author|Subject|Keywords|Creator|Producer)\s*(?:\(((?:\\[\s\S]|[^\\)])*)\)|<([0-9A-Fa-f\s]*)>)/g
  const escapes: Record<string, string> = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f' }
  for (const m of pdf.toString('latin1').matchAll(campos)) {
    const bytes = m[3] !== undefined
      ? Buffer.from(m[3].replace(/\s/g, ''), 'hex')
      : Buffer.from(m[2].replace(/\\([0-7]{1,3})|\\([\s\S])/g, (_t, octal?: string, c?: string) =>
        octal ? String.fromCharCode(parseInt(octal, 8)) : escapes[c as string] ?? (c as string)), 'latin1')
    saida[m[1]] = bytes[0] === 0xfe && bytes[1] === 0xff
      ? Buffer.from(bytes.subarray(2, 2 + 2 * Math.floor((bytes.length - 2) / 2))).swap16().toString('utf16le')
      : bytes.toString('latin1')
  }
  return saida
}

test('se o navegador falha, o erro sobe e a pasta temporária some', { skip: semRecursos }, async () => {
  const antes = process.env.CHROME_PATH
  // O próprio Node recusa as opções do Chrome e sai com erro.
  process.env.CHROME_PATH = process.execPath
  try {
    const r = await emPastaPropria(() => gerarCertificado(dados()))
    assert.match(String(r.erro), /Certificado: o Chrome saiu com \d+/)
    assert.deepEqual(r.sobras, [])
  } finally {
    if (antes === undefined) delete process.env.CHROME_PATH
    else process.env.CHROME_PATH = antes
  }
})

test('o PDF sai em uma página A4 deitada, com as fontes embutidas e sem dado de pessoa ou de máquina nos metadados',
  { skip: semRecursos || semChrome, timeout: 120_000 }, async () => {
    const d = apertado()
    const r = await emPastaPropria(() => gerarCertificado(d))
    if (r.erro) throw r.erro
    const pdf = r.valor as Buffer
    const bruto = pdf.toString('latin1')
    assert.deepEqual(r.sobras, [], 'a pasta temporária ficou')

    assert.equal(contarPaginas(pdf), 1)
    const caixa = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(bruto)
    assert.ok(caixa, 'sem MediaBox')
    assert.ok(Math.abs(Number(caixa[1]) - 841.89) < 1 && Math.abs(Number(caixa[2]) - 595.28) < 1, `página de ${caixa[1]} × ${caixa[2]} pt`)

    assert.deepEqual(fontesAusentes(pdf), [])
    assert.ok((bruto.match(/\/FontFile2\b/g) ?? []).length >= 3, 'fonte fora do arquivo')
    assert.ok(!/\/Subtype\s*\/Type3\b/.test(bruto), 'glifo gravado como Type 3')

    const info = informacoes(pdf)
    assert.equal(info.Title, 'Certificado CAM57-TEST-0001, Prêmio Observatório da Câmara')
    assert.equal(info.Creator, 'Observatorio da Camara')
    assert.equal(info.Author, undefined)
    assert.ok(!/<x:xmpmeta/.test(bruto))
    const proibidos = [...d.premiado.nome.split(' ').filter((p) => p.length >= 4), ...daMaquina()].map((p) => p.toLowerCase())
    for (const [campo, valor] of Object.entries(info)) {
      assert.ok(!proibidos.some((p) => valor.toLowerCase().includes(p)), `${campo} traz dado de pessoa ou de máquina`)
    }
    for (const trecho of [...daMaquina(), tmpdir(), 'file://']) assert.ok(!contem(pdf, trecho), 'o arquivo traz dado da máquina')
  })
