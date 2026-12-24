import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { deflateRawSync } from 'node:zlib'
import { abrirFontes, ultimaColeta } from '../src/fontes/banco'
import { coletarDespesas, coletarDiscursos, encolheu, nomeSemCpf, semCpf, soCnpj, statusNoFim, type RegistroHistorico } from '../src/fontes/api-camara'
import { cpfValido, jsonSemCpf, textoSemCpf } from '../src/fontes/cpf'
import { idDaUri, lerCsv } from '../src/fontes/csv'
import { Cliente, FonteIndisponivel, RespostaDefinitiva } from '../src/fontes/http'
import { baixarSeMudou, gravarCarteiras, importarArquivo, IMPORTACOES, lerPrimeiroDoZip } from '../src/fontes/lote'
import { coletarPresencaDoDia, lerPresencaDoDia, ligarCarteiras, PresencaIncompleta } from '../src/fontes/presenca'

const pasta = mkdtempSync(join(tmpdir(), 'fontes-'))
after(() => rmSync(pasta, { recursive: true, force: true }))
const semEspera = async () => {}

async function linhas(partes: (string | Buffer)[]) {
  const saida: Record<string, string>[] = []
  for await (const l of lerCsv((async function* () { yield* partes })())) saida.push(l)
  return saida
}

test('CSV: BOM, aspas dobradas, separador e quebra de linha dentro do campo', async () => {
  const csv = '\uFEFF"id";"ementa";"n"\r\n"1";"Altera a ""Lei""; e outras\nprovidências";2\r\n"3";"";\n'
  assert.deepEqual(await linhas([csv]), [
    { id: '1', ementa: 'Altera a "Lei"; e outras\nprovidências', n: '2' },
    { id: '3', ementa: '', n: '' },
  ])
})

test('CSV: o resultado não depende de onde o arquivo é cortado', async () => {
  const csv = Buffer.from('"a";"b"\n"é ""x""";"ç;\nã"\n"2";"fim"\n', 'utf8')
  const inteiro = await linhas([csv])
  for (let i = 1; i < csv.length; i++) assert.deepEqual(await linhas([csv.subarray(0, i), csv.subarray(i)]), inteiro, `corte em ${i}`)
})

test('CSV: linha com número errado de campos ou aspas abertas interrompe a leitura', async () => {
  await assert.rejects(linhas(['"a";"b"\n"1"\n']), /1 campos/)
  await assert.rejects(linhas(['"a"\n"sem fim\n']), /entre aspas/)
})

test('id no fim do endereço da API', () => {
  assert.equal(idDaUri('https://dadosabertos.camara.leg.br/api/v2/proposicoes/2355879'), 2355879)
  assert.equal(idDaUri(''), null)
})

const resposta = (status: number, corpo = '', cabecalhos: Record<string, string> = {}) => new Response(corpo, { status, headers: cabecalhos })

test('cliente: repete em 503, não repete em 404 e guarda em disco', async () => {
  let n = 0
  const c = new Cliente({ pastaCache: join(pasta, 'cache'), esperar: semEspera, buscar: (async () => (++n === 1 ? resposta(503) : resposta(200, '{"ok":1}', { 'x-total-count': '7' }))) as typeof fetch })
  assert.deepEqual(await c.obter('http://f/1', { maxIdadeMs: 60_000 }), { corpo: '{"ok":1}', total: 7 })
  assert.equal(n, 2)
  assert.deepEqual(await c.obter('http://f/1', { maxIdadeMs: 60_000 }), { corpo: '{"ok":1}', total: 7 })
  assert.equal(n, 2, 'a segunda leitura sai do disco')
  let m = 0
  const d = new Cliente({ esperar: semEspera, buscar: (async () => { m++; return resposta(404) }) as typeof fetch })
  await assert.rejects(d.texto('http://f/2'), RespostaDefinitiva)
  assert.equal(m, 1)
})

test('cliente: para de insistir quando a fonte recusa em sequência', async () => {
  let n = 0
  const c = new Cliente({ tentativas: 2, falhasSeguidas: 3, esperar: semEspera, buscar: (async () => { n++; return resposta(429) }) as typeof fetch })
  for (let i = 0; i < 3; i++) await assert.rejects(c.texto(`http://f/${i}`), /429/)
  await assert.rejects(c.texto('http://f/9'), FonteIndisponivel)
  assert.equal(n, 6, 'o quarto pedido nem sai')
})

test('cliente: respeita o teto de pedidos simultâneos', async () => {
  let abertos = 0
  let pico = 0
  const c = new Cliente({ simultaneos: 2, intervaloMs: 0, buscar: (async () => {
    pico = Math.max(pico, ++abertos)
    await new Promise((r) => setTimeout(r, 3))
    abertos--
    return resposta(200, 'x')
  }) as typeof fetch })
  await Promise.all(Array.from({ length: 12 }, (_, i) => c.texto(`http://f/${i}`)))
  assert.equal(pico, 2)
})

test('importação: troca só o ano do arquivo e recusa arquivo que encolheu ou mudou de colunas', async () => {
  const db = abrirFontes(':memory:')
  const imp = IMPORTACOES.find((i) => i.nome === 'votacoesVotos')!
  const gravar = (nome: string, corpo: string) => { const p = join(pasta, nome); writeFileSync(p, corpo); return p }
  const cab = '"idVotacao";"voto";"deputado_id";"deputado_siglaPartido"\n'
  const cheio = gravar('v.csv', cab + Array.from({ length: 10 }, (_, i) => `"a-${i}";"Sim";"${100 + i}";"XX"`).join('\n'))
  await importarArquivo(db, imp, cheio, '2025', 2025, new Date(0), 'u')
  await importarArquivo(db, imp, cheio, '2026', 2026, new Date(0), 'u')
  await importarArquivo(db, imp, cheio, '2026', 2026, new Date(0), 'u')
  const total = () => (db.prepare('SELECT COUNT(*) AS n FROM votos').get() as { n: number }).n
  assert.equal(total(), 20)
  await assert.rejects(importarArquivo(db, imp, gravar('p.csv', cab + '"a";"Sim";"1";"XX"\n'), '2026', 2026, new Date(1), 'u'), /caiu de 10 para 1/)
  await assert.rejects(importarArquivo(db, imp, gravar('c.csv', '"idVotacao";"deputado_id"\n"a";"1"\n'), '2026', 2026, new Date(1), 'u'), /faltam as colunas voto/)
  assert.equal(total(), 20, 'a falha não apaga o que havia')
  assert.equal(ultimaColeta(db, 'votacoesVotos', '2026')?.linhas, 10)
})

const api = (paginas: Record<string, { dados: unknown[]; next?: string; total?: number }>) => new Cliente({ intervaloMs: 0, esperar: semEspera, tentativas: 1, buscar: (async (u: string) => {
  const p = paginas[Object.keys(paginas).find((k) => String(u).includes(k))!]
  return resposta(200, JSON.stringify({ dados: p.dados, links: p.next ? [{ rel: 'next', href: p.next }] : [] }), p.total === undefined ? {} : { 'x-total-count': String(p.total) })
}) as unknown as typeof fetch })

test('despesas: segue as páginas, confere o total e não guarda CPF', async () => {
  const db = abrirFontes(':memory:')
  const d = (v: number, doc: string) => ({ ano: 2025, mes: 3, tipoDespesa: 'T', dataDocumento: '2025-03-01T00:00', valorDocumento: v, valorGlosa: 0, valorLiquido: -v, nomeFornecedor: 'F', cnpjCpfFornecedor: doc, urlDocumento: null })
  const c = api({ 'ordenarPor=mes': { dados: [d(10, '12345678000190')], next: 'https://dadosabertos.camara.leg.br/pagina2', total: 2 }, pagina2: { dados: [d(5, '12345678901')], total: 2 } })
  assert.equal(await coletarDespesas(db, c, 1, 57, 2025, 0), 2)
  assert.deepEqual(db.prepare('SELECT documento, cnpj FROM despesas ORDER BY documento').all(), [{ documento: 5, cnpj: null }, { documento: 10, cnpj: '12345678000190' }])
  await assert.rejects(coletarDespesas(db, api({ 'ordenarPor=mes': { dados: [d(1, '')], total: 3 } }), 1, 57, 2025, 0), /vieram 1 de 3/)
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM despesas').get() as { n: number }).n, 2, 'resposta incompleta não troca o que havia')
  assert.equal(soCnpj('123.456.789-01'), null)
})

test('despesas: a consulta diz a legislatura, senão a do reeleito viria vazia depois da virada', async () => {
  const urls: string[] = []
  const c = new Cliente({ intervaloMs: 0, buscar: (async (u: string) => { urls.push(u); return resposta(200, '{"dados":[]}') }) as unknown as typeof fetch })
  await coletarDespesas(abrirFontes(':memory:'), c, 1, 57, 2026, 0)
  assert.match(urls[0], /idLegislatura=57&ano=2026/)
})

test('resposta 200 vazia ou de manutenção não apaga o que havia nem fica no cache', async () => {
  const db = abrirFontes(':memory:')
  const d = (v: number) => ({ ano: 2025, mes: 3, tipoDespesa: 'T', dataDocumento: null, valorDocumento: v, valorGlosa: 0, valorLiquido: v, nomeFornecedor: 'F', cnpjCpfFornecedor: '', urlDocumento: null })
  const f = { dataHoraInicio: '2025-03-01T10:00', tipoDiscurso: 'X', faseEvento: null, sumario: null, urlTexto: null }
  let corpo = JSON.stringify({ dados: [d(1), d(2)] })
  let pedidos = 0
  const c = new Cliente({ pastaCache: join(pasta, 'cache-vazio'), intervaloMs: 0, tentativas: 1, esperar: semEspera, buscar: (async () => { pedidos++; return resposta(200, corpo) }) as unknown as typeof fetch })
  const HORA = 3_600_000
  assert.equal(await coletarDespesas(db, c, 1, 57, 2025, 0), 2)
  corpo = '{"dados":[]}'
  await assert.rejects(coletarDespesas(db, c, 1, 57, 2025, 0), /vieram 0 itens onde havia 2/)
  corpo = '<html>em manutenção</html>'
  await assert.rejects(coletarDespesas(db, c, 1, 57, 2025, HORA))
  corpo = JSON.stringify({ dados: [d(1), d(2), d(3)] })
  assert.equal(await coletarDespesas(db, c, 1, 57, 2025, HORA), 3, 'a resposta recusada não ficou em disco')
  assert.equal(pedidos, 4)
  corpo = JSON.stringify({ dados: [f] })
  await coletarDiscursos(db, c, 1, '2023-02-01', '2027-01-31', 0)
  corpo = '{"dados":[]}'
  await assert.rejects(coletarDiscursos(db, c, 1, '2023-02-01', '2027-01-31', 0), /vieram 0/)
  corpo = '<html>em manutenção</html>'
  await assert.rejects(coletarPresencaDoDia(db, c, '2025-09-09', 0), PresencaIncompleta)
  assert.deepEqual(db.prepare('SELECT (SELECT COUNT(*) FROM despesas) AS d, (SELECT COUNT(*) FROM discursos) AS f').get(), { d: 3, f: 1 })
})

test('queda: some tudo ou mais da metade de lista que não era pequena', () => {
  assert.deepEqual([[0, 0], [3, 0], [3, 1], [19, 5], [20, 9], [20, 10], [20, 40]].map(([a, b]) => encolheu(a, b)), [false, true, false, false, true, false, false])
})

test('cliente: total que não bate manda buscar de novo em vez de repetir a cópia em disco', async () => {
  let total = '3'
  const c = new Cliente({ pastaCache: join(pasta, 'cache-total'), intervaloMs: 0, buscar: (async () => resposta(200, JSON.stringify({ dados: [{ dataHoraInicio: '2025-01-01T10:00' }] }), { 'x-total-count': total })) as unknown as typeof fetch })
  const db = abrirFontes(':memory:')
  await assert.rejects(coletarDiscursos(db, c, 1, '2023-02-01', '2027-01-31', 60_000), /vieram 1 de 3/)
  total = '1'
  assert.equal(await coletarDiscursos(db, c, 1, '2023-02-01', '2027-01-31', 60_000), 1)
})

test('cadastro no fim da legislatura: partido, estado e condição do último registro dentro dela', () => {
  const r = (dataHora: string, situacao: string | null, siglaPartido: string, extra: Partial<RegistroHistorico> = {}): RegistroHistorico => ({ dataHora, situacao, siglaPartido, siglaUf: 'SP', condicaoEleitoral: 'Titular', descricaoStatus: null, ...extra })
  const h = [r('2023-02-01T12:05', 'Exercício', 'PA'), r('2026-04-01T10:00', 'Exercício', 'PB', { urlFoto: '' }), r('2027-01-31T23:59', 'FIM_MANDATO', 'PB'), r('2027-02-01T00:00', null, 'PC'), r('2027-02-01T12:05', 'Exercício', 'PC', { condicaoEleitoral: 'Suplente', siglaUf: 'RJ' })]
  assert.deepEqual(statusNoFim(h, '2027-01-31'), { siglaPartido: 'PB', siglaUf: 'SP', situacao: 'FIM_MANDATO', condicaoEleitoral: 'Titular' })
  assert.equal(statusNoFim(h, '2031-01-31').siglaPartido, 'PC')
  assert.deepEqual(statusNoFim([], '2027-01-31'), {})
})

test('discursos: repetir a coleta não duplica', async () => {
  const db = abrirFontes(':memory:')
  const c = api({ discursos: { dados: [{ dataHoraInicio: '2025-03-01T10:00', tipoDiscurso: 'PELA ORDEM', faseEvento: { titulo: 'Ordem do Dia' }, sumario: 's', urlTexto: null }], total: 1 } })
  for (let i = 0; i < 2; i++) await coletarDiscursos(db, c, 7, '2023-02-01', '2027-01-31', 0)
  assert.equal((db.prepare('SELECT COUNT(*) AS n FROM discursos').get() as { n: number }).n, 1)
})

const parlamentar = (carteira: number, nome: string, uf: string, f: string, motivo = '') =>
  `<parlamentar><carteiraParlamentar>${carteira}</carteiraParlamentar><nomeParlamentar>${nome}</nomeParlamentar><siglaPartido>PX</siglaPartido><siglaUF>${uf}</siglaUF><descricaoFrequenciaDia>${f}</descricaoFrequenciaDia><justificativa>${motivo}</justificativa></parlamentar>`

test('presença: lê as situações, inclusive a atribuída pela sessão do Congresso, não guarda o motivo e estranha o que não conhece', async () => {
  const plenario = Array.from({ length: 500 }, (_, i) => parlamentar(1000 + i, `N${i}-PX/SP`, 'SP', 'Presença')).join('')
  const xml = `<dia><parlamentares>${parlamentar(10, 'Ana &amp; Lia-PX/AP', 'AP', 'Presença')}${parlamentar(11, 'Beto-PX/SP', 'SP', 'Ausência justificada', 'Licença para Tratamento de Saúde')}${parlamentar(12, 'Caio-PX/SP', 'SP', 'Ausência')}${parlamentar(13, 'Duda-PX/RJ', 'RJ', 'Presença (~)')}</parlamentares></dia>`
  assert.deepEqual(lerPresencaDoDia(xml).map((p) => [p.carteira, p.nome, p.frequencia]), [[10, 'Ana & Lia', 'presenca'], [11, 'Beto', 'justificada'], [12, 'Caio', 'ausencia'], [13, 'Duda', 'presenca']])
  assert.throws(() => lerPresencaDoDia(parlamentar(1, 'X-P/SP', 'SP', 'Outra coisa')), /não reconhecida na carteira 1/)
  const db = abrirFontes(':memory:')
  await coletarPresencaDoDia(db, new Cliente({ intervaloMs: 0, buscar: (async () => resposta(200, xml + plenario)) as typeof fetch }), '2025-09-09', 0)
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM presenca_plenario').all()).includes('Saúde'))
})

test('carteira: usa a ponte da cota, desempata pelo nome e não adivinha', async () => {
  const db = abrirFontes(':memory:')
  const dep = db.prepare('INSERT INTO deputados (id, nome, uf) VALUES (?, ?, ?)')
  for (const d of [[1, 'Ana', 'AP'], [2, 'Beto', 'SP'], [3, 'Caio', 'SP'], [4, 'Duda', 'RJ']] as const) dep.run(...d)
  const pres = db.prepare(`INSERT INTO presenca_plenario (data, carteira, nome, uf, frequencia) VALUES ('2025-01-01', ?, ?, ?, 'presenca')`)
  for (const p of [[10, 'Ana', 'AP'], [20, 'Beto', 'SP'], [30, 'Dúda', 'RJ'], [40, 'Ninguém', 'MG']] as const) pres.run(...p)
  const csv = Buffer.from('"ideCadastro";"txtFornecedor";"txtCNPJCPF";"nuCarteiraParlamentar";"codLegislatura"\n"1";"F";"11122233344";"10";"57"\n"1";"G";"";"10";"57"\n"2";"F";"";"20";"57"\n"3";"F";"";"20";"57"\n"9";"F";"";"10";"56"\n')
  const corpo = deflateRawSync(csv)
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt16LE(1, 26)
  const central = Buffer.alloc(47); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(8, 10); central.writeUInt32LE(corpo.length, 20); central.writeUInt16LE(1, 28)
  const eocd = Buffer.alloc(22); eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt32LE(31 + corpo.length, 16)
  const zip = Buffer.concat([local, Buffer.from('a'), corpo, central, eocd])
  const lido: Buffer[] = []; for await (const p of lerPrimeiroDoZip(zip)) lido.push(p)
  assert.deepEqual(Buffer.concat(lido), csv)
  const ponte = join(pasta, 'carteiras.csv')
  assert.equal(await gravarCarteiras(new Response(zip), ponte), zip.length)
  assert.equal(readFileSync(ponte, 'utf8'), '"ideCadastro";"nuCarteiraParlamentar";"codLegislatura"\n"1";"10";"57"\n"2";"20";"57"\n"3";"20";"57"\n"9";"10";"56"\n', 'só a ligação vai para o disco')
  const r = await ligarCarteiras(db, [ponte], 57)
  assert.equal(r.ligadas, 3)
  assert.deepEqual(r.semLigacao, ['Ninguém (MG, carteira 40)'])
  assert.deepEqual(db.prepare('SELECT deputado_id FROM presenca_plenario ORDER BY carteira').all(), [{ deputado_id: 1 }, { deputado_id: 2 }, { deputado_id: 4 }, { deputado_id: null }])
})

test('CPF no fim da razão social de microempreendedor sai; o resto do nome fica', () => {
  assert.deepEqual(['FULANA DE TAL 11122233344', 'FULANO - 111.222.333-44', 'BELTRANO 111 222 333 44 ME', '12.345.678 SICRANO DA SILVA', 'POSTO 2000 LTDA', 'EMPRESA 12345678000190', '11122233344', null].map(nomeSemCpf),
    ['FULANA DE TAL', 'FULANO', 'BELTRANO ME', '12.345.678 SICRANO DA SILVA', 'POSTO 2000 LTDA', 'EMPRESA 12345678000190', '', null])
  assert.equal(semCpf('{"nomeFornecedor": "JOSÉ 11122233344", "x": "11122233344"}'), '{"nomeFornecedor": "JOSÉ", "x": "11122233344"}')
})

test('paginação para outro endereço é recusada', async () => {
  const c = api({ discursos: { dados: [{ dataHoraInicio: '2025-03-01T10:00' }], next: 'http://127.0.0.1:9/pagina2' } })
  await assert.rejects(coletarDiscursos(abrirFontes(':memory:'), c, 7, '2023-02-01', '2027-01-31', 0), /outro endereço/)
})

test('CPF sai da resposta antes do cache; CNPJ fica', () => {
  const limpo = semCpf('{"dados":{"cpf":"11122233344","nomeCivil":"X"},"l":[{"cnpjCpfFornecedor":"111.222.333-44"},{"cnpjCpfFornecedor":"00000000000191"}]}')
  assert.deepEqual(JSON.parse(limpo), { dados: { cpf: '', nomeCivil: 'X' }, l: [{ cnpjCpfFornecedor: '' }, { cnpjCpfFornecedor: '00000000000191' }] })
})

test('total múltiplo de 100: a última página vazia, com total 0, não derruba a coleta', async () => {
  const db = abrirFontes(':memory:')
  db.exec(`INSERT INTO deputados (id, nome) VALUES (1, 'Deputado Fictício')`)
  const d = (n: number) => ({ ano: 2024, mes: 1, tipoDespesa: 'X', codDocumento: n, valorDocumento: 1, valorGlosa: 0, valorLiquido: 1, nomeFornecedor: 'Loja', cnpjCpfFornecedor: '', urlDocumento: null, dataDocumento: null })
  const cheia = { dados: Array.from({ length: 100 }, (_, n) => d(n)), next: 'https://dadosabertos.camara.leg.br/vazia', total: 100 }
  assert.equal(await coletarDespesas(db, api({ 'ordenarPor=mes': cheia, vazia: { dados: [], total: 0 } }), 1, 57, 2024, 0), 100)
  // Página vazia no meio continua sendo recusada: o total anunciado antes não foi alcançado.
  await assert.rejects(coletarDespesas(db, api({ 'ordenarPor=mes': { ...cheia, total: 250 }, vazia: { dados: [], total: 0 } }), 1, 57, 2024, 0), /vieram 100 de 250/)
})

// Números fictícios com dígito verificador certo.
const CPF = '52998224725'
const CPF_ZERO = '01234567890'

test('CPF solto no texto sai; processo, código e CNPJ ficam', () => {
  assert.equal(cpfValido(CPF), true)
  assert.equal(cpfValido('52998224726'), false)
  assert.equal(cpfValido('11111111111'), false)
  const m = '[CPF retirado]'
  assert.equal(textoSemCpf(`FULANO (CPF no 529.982.247-25), e ${CPF}; ok`), `FULANO (CPF no ${m}), e ${m}; ok`)
  assert.equal(textoSemCpf(`2. BELTRANO, ${CPF_ZERO.slice(1)};`), `2. BELTRANO, ${m};`, 'sem o zero à esquerda')
  for (const t of [`CD${CPF}0`, `nº ${CPF}202269`, '52998224726', '12345678000190', '12.345.678/0001-90', 'nº 00264.000083/2023-31']) assert.equal(textoSemCpf(t), t)
  assert.equal(jsonSemCpf(`{"n":${CPF},"t":"diz \\"${CPF}\\""}`), `{"n":${CPF},"t":"diz \\"${m}\\""}`)
})

test('arquivo em lote: o CPF da ementa não vai para o disco, mesmo cortado entre dois pedaços', async () => {
  const texto = `"id";"ementa"\n"1";"Quebra de sigilo de JOÃO, CPF ${CPF}"\n"2";"Última linha ${CPF}"`
  const bytes = Buffer.from(texto)
  const meio = bytes.indexOf(CPF) + 4
  const corpo = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(bytes.subarray(0, meio)); c.enqueue(bytes.subarray(meio)); c.close() } })
  const destino = join(pasta, 'ementas.csv')
  await baixarSeMudou('http://f/ementas.csv', destino, (async () => new Response(corpo, { headers: { 'content-length': String(bytes.length) } })) as typeof fetch)
  assert.equal(readFileSync(destino, 'utf8'), texto.replaceAll(CPF, '[CPF retirado]'))
})
