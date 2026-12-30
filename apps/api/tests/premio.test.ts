import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, lutimesSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { criarApp } from '../src/api/app'
import type { Avaliacao, RespostaCertificado, RespostaPremio, RespostaRanking } from '../src/contrato'
import { abrirFontes, caminhoFontes, registrarColeta } from '../src/fontes/banco'
import {
  apurarEGravar, aprovar, certificadoDivulgado, certificadosDaEdicao, codigoDeMinuta, dadosDeMinuta, divulgar, emitirPodio, estadoDoSelo, hashDaApuracao, idDaEdicao, lerCertificado, lerEdicao, normalizarCodigo, novoCodigo, pdfDoCertificado, premioDivulgado, recolher, revogar, selarCertificados,
} from '../src/premio/edicoes'
import { apurar } from '../src/premio/regras'
import { conferirSelo, lerSegredoDoSelo, selar } from '../src/premio/selo'
import type { DadosCertificado } from '../src/premio/tipos'
import { abrirRankings, linhasDoRanking } from '../src/rankings/banco'
import { calcularEGravar, montarRanking } from '../src/rankings/calcular'
import { caminhoRankings } from '../src/runtime/node/ambiente'
import { apurarPremio, limparSobrasDeApuracao, linhaDoSelo, planilhaDoPremio, relatorio } from '../src/runtime/node/premio'
import { dataOficialDoPremio, legislatura } from '../src/services/legislatura'
import { bancoFicticio } from './apoio'

const L57 = legislatura(57)
const ID = idDaEdicao(L57)
const relogio = (dia: string) => ({ ENVIRONMENT: 'development', RELOGIO_SIMULADO: `${dia}T12:00:00-03:00` })
const DEPOIS = relogio('2026-12-10')
const falso = async (d: DadosCertificado) => Buffer.from(`%PDF-1.7 ${d.codigo} ${d.categoria.id}`)
const digerir = (b: Buffer) => createHash('sha256').update(b).digest('hex')

/** Linha de ranking inventada; a dimensão vale a nota, salvo o que o teste mudar. */
function linha(deputadoId: number, uf: string, posicao: number | null, o: Partial<Avaliacao> = {}): Avaliacao {
  const nota = 90 - (posicao ?? 50)
  return {
    deputadoId, nome: `Deputado ${deputadoId}`, partido: 'P1', uf, fotoUrl: null, condicao: 'Titular', emExercicio: true, primeiroDia: '2023-02-01', ultimoDia: null, meses: 46,
    nota, posicao, faixa: posicao === null ? null : [posicao, posicao + 1],
    dimensoes: { produtividade: nota, efetividade: nota, participacao: nota, fiscalizacao: nota, cota: nota },
    proposicoes: 0, aprovadas: 0, normas: 0, relatorias: 0, presenca: null, votacoes: null, comissoes: null, fiscalizacao: 0, cotaUso: null, cotaGasto: 0, discursos: 0, ...o,
  }
}

function cenario() {
  const fontes = bancoFicticio()
  const rankings = abrirRankings(':memory:')
  calcularEGravar(fontes, rankings, L57, DEPOIS, { simulacoes: 20 })
  const app = criarApp({ rankings, fontes: () => fontes, relogio: DEPOIS, limitePorMinuto: 10_000 })
  const pedir = async <T>(caminho: string, status = 200): Promise<T> => {
    const r = await app.request(caminho)
    assert.equal(r.status, status, caminho)
    return await r.json() as T
  }
  return { fontes, rankings, app, pedir, apurar: () => apurarEGravar(fontes, rankings, L57, DEPOIS, { simulacoes: 20 }) }
}

test('regras: 38 categorias, na ordem, com id, título e recorte', () => {
  const c = apurar([linha(1, 'SP', 1)])
  assert.equal(c.length, 38)
  assert.equal(new Set(c.map((x) => x.id)).size, 38)
  assert.deepEqual(c.slice(0, 7).map((x) => x.id), ['geral', 'regiao-n', 'regiao-ne', 'regiao-co', 'regiao-se', 'regiao-s', 'estado-ac'])
  assert.deepEqual(c.slice(-5).map((x) => x.id), ['dimensao-produtividade', 'dimensao-efetividade', 'dimensao-participacao', 'dimensao-fiscalizacao', 'dimensao-cota'])
  assert.deepEqual(c.slice(-5).map((x) => x.titulo), ['Produtividade', 'Efetividade', 'Participação', 'Fiscalização', 'Menor uso da cota'])
  assert.deepEqual(['geral', 'regiao', 'estado', 'dimensao'].map((e) => c.filter((x) => x.eixo === e).length), [1, 5, 27, 5])
  const por = new Map(c.map((x) => [x.id, x]))
  assert.deepEqual([por.get('geral')!.titulo, por.get('geral')!.recorte], ['Grande Prêmio', null])
  assert.deepEqual([por.get('regiao-co')!.titulo, por.get('regiao-co')!.recorte], ['Destaque Centro-Oeste', 'CO'])
  assert.deepEqual([por.get('estado-ac')!.titulo, por.get('estado-ac')!.recorte], ['Destaque Acre', 'AC'])
  assert.match(por.get('estado-ba')!.descricao, /concorrentes da Bahia\.$/)
  assert.equal(por.get('dimensao-cota')!.recorte, 'cota')
})

test('regras: vale a posição do índice, concorre só quem a tem, e o pódio tem até três', () => {
  // A entrada vem fora de ordem, e o 9, sem posição, tem a maior nota de todas.
  const c = new Map(apurar([
    linha(4, 'SP', 4), linha(9, 'SP', null, { nota: 99 }), linha(2, 'RJ', 2), linha(1, 'SP', 1, { nota: 80 }), linha(3, 'AC', 3, { nota: 88.5, emExercicio: false }), linha(5, 'SP', 5),
  ]).map((x) => [x.id, x]))
  const ids = (id: string) => c.get(id)!.podio.map((p) => p.deputadoId)
  assert.deepEqual(ids('geral'), [1, 2, 3], 'a ordem é a da posição, não a da nota desta linha')
  assert.equal(c.get('geral')!.concorrentes, 5)
  assert.deepEqual(ids('regiao-se'), [1, 2, 4])
  assert.deepEqual(ids('estado-sp'), [1, 4, 5])
  assert.deepEqual([ids('estado-ac'), c.get('estado-ac')!.concorrentes], [[3], 1])
  assert.deepEqual([ids('estado-to'), c.get('estado-to')!.concorrentes], [[], 0])
  const terceiro = c.get('geral')!.podio[2]
  assert.deepEqual([terceiro.lugar, terceiro.posicaoGeral, terceiro.nota, terceiro.valor, terceiro.emExercicio], [3, 3, 88.5, 88.5, false])
})

test('regras: na dimensão vale a nota dela e, no empate, a posição geral', () => {
  const d = (cota: number, efetividade: number) => ({ dimensoes: { produtividade: 1, efetividade, participacao: 1, fiscalizacao: 1, cota } })
  const c = new Map(apurar([linha(3, 'AC', 3, d(70, 10)), linha(2, 'SP', 2, d(70, 20)), linha(1, 'SP', 1, d(5, 20)), linha(9, 'SP', null, d(100, 100))]).map((x) => [x.id, x]))
  assert.deepEqual(c.get('dimensao-cota')!.podio.map((p) => [p.deputadoId, p.valor]), [[2, 70], [3, 70], [1, 5]])
  assert.deepEqual(c.get('dimensao-efetividade')!.podio.map((p) => [p.deputadoId, p.valor]), [[1, 20], [2, 20], [3, 10]])
  assert.equal(c.get('dimensao-cota')!.podio[0].nota, 88, 'a nota do índice continua ao lado do valor')
})

test('regras: linha incoerente derruba a apuração', () => {
  assert.throws(() => apurar([linha(1, 'XX', 1)]), /UF desconhecida/)
  assert.throws(() => apurar([linha(1, 'SP', 1, { dimensoes: null })]), /posição sem nota/)
  assert.doesNotThrow(() => apurar([linha(1, '', null)]), 'quem não concorre não atrapalha')
})

test('corte: a data oficial é 30 de novembro do último ano, e o cálculo com ela é o que se faria naquele dia', () => {
  assert.equal(dataOficialDoPremio(L57), '2026-11-30')
  assert.equal(dataOficialDoPremio(legislatura(58)), '2030-11-30')
  const naquele = montarRanking(bancoFicticio(), L57, relogio('2026-11-30'), { simulacoes: 20 })
  assert.deepEqual(montarRanking(bancoFicticio(), L57, DEPOIS, { simulacoes: 20, corte: '2026-11-30' }), naquele)
  assert.equal(naquele.dadosAte, '2026-11-30')
  assert.throws(() => montarRanking(bancoFicticio(), L57, relogio('2026-11-29'), { corte: '2026-11-30' }), /ainda não chegou/)
})

test('corte: em produção vale o corte pedido, e RELOGIO_SIMULADO continua ignorado', () => {
  const producao = { ENVIRONMENT: 'production', RELOGIO_SIMULADO: '2024-06-10T12:00:00-03:00' }
  assert.equal(montarRanking(bancoFicticio(), L57, producao, { simulacoes: 20, corte: '2026-11-30' }).dadosAte, '2026-11-30')
  assert.notEqual(montarRanking(bancoFicticio(), L57, producao, { simulacoes: 20 }).dadosAte, '2024-06-10')
})

test('apuração: grava a edição com período, régua, população e hash que se refaz', () => {
  const c = cenario()
  const e = c.apurar()
  assert.deepEqual([e.id, e.status, e.periodo.inicio, e.periodo.fim], ['L57', 'apurada', '2023-02-01', '2026-11-30'])
  assert.deepEqual([e.mesesMinReferencia, e.mesesMinPremio], [12, 24])
  assert.deepEqual(e.populacao, { avaliados: 12, referencia: 12, concorrentes: 12 })
  assert.equal(e.sha256, hashDaApuracao(e))
  assert.equal(c.apurar().sha256, e.sha256, 'mesmo dado, mesmo hash')
  assert.equal((c.rankings.prepare(`SELECT count(*) AS n FROM premio_edicoes`).get() as { n: number }).n, 1)
})

test('apuração: só depois da data oficial e com coleta posterior a ela', () => {
  const { fontes, rankings } = cenario()
  assert.throws(() => apurarEGravar(fontes, rankings, L57, relogio('2026-11-30'), { simulacoes: 20 }), /apure depois dela/)
  fontes.prepare(`UPDATE coletas SET coletado_em = '2026-11-30T15:00:00.000Z' WHERE fonte = 'votacoes'`).run()
  assert.throws(() => apurarEGravar(fontes, rankings, L57, DEPOIS, { simulacoes: 20 }), /sem coleta depois de 2026-11-30 em votacoes$/)
  assert.equal(lerEdicao(rankings, ID), null)
})

test('apuração em produção: roda sobre cópia, não toca o banco das fontes nem o ranking do site e não deixa sobra', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'premio-'))
  try {
    mkdirSync(join(raiz, 'dados'))
    const arquivo = caminhoFontes(raiz, 57)
    writeFileSync(arquivo, bancoFicticio().serialize())
    const antes = digerir(readFileSync(arquivo))
    const rankings = abrirRankings(caminhoRankings(raiz))
    const site = calcularEGravar(bancoFicticio(), rankings, L57, DEPOIS, { simulacoes: 20 })
    const doSite = linhasDoRanking(rankings, site.id)

    // Cópia que uma apuração interrompida deixou há dois dias: some na partida da seguinte.
    const sobra = join(raiz, 'tmp', 'apuracao-antiga')
    const haDoisDias = new Date(Date.now() - 2 * 86_400_000)
    mkdirSync(sobra, { recursive: true })
    writeFileSync(join(sobra, 'fontes.db'), 'cópia interrompida')
    for (const c of [join(sobra, 'fontes.db'), sobra]) utimesSync(c, haDoisDias, haDoisDias)
    const ditas: string[] = []

    const e = await apurarPremio(raiz, rankings, L57, DEPOIS, { simulacoes: 20, log: (m) => ditas.push(m) })
    assert.equal(e.status, 'apurada')
    assert.ok(ditas.some((m) => /apagada de tmp: apuracao-antiga$/.test(m)), 'a limpeza da partida é dita')
    assert.equal(digerir(readFileSync(arquivo)), antes, 'o banco das fontes ficou igual, byte a byte')
    assert.deepEqual(linhasDoRanking(rankings, site.id), doSite)
    assert.equal((rankings.prepare(`SELECT count(*) AS n FROM rankings`).get() as { n: number }).n, 1)
    assert.deepEqual(readdirSync(join(raiz, 'tmp')), [])

    writeFileSync(arquivo, 'isto não é um banco')
    await assert.rejects(apurarPremio(raiz, rankings, L57, DEPOIS))
    assert.deepEqual(readdirSync(join(raiz, 'tmp')), [], 'a pasta temporária some também quando falha')
    rankings.close()
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

test('apuração: a limpeza da partida apaga só pasta apuracao-* de tmp parada há mais de um dia, sem seguir link', () => {
  const raiz = mkdtempSync(join(tmpdir(), 'premio-'))
  const fora = mkdtempSync(join(tmpdir(), 'premio-fora-'))
  const haHoras = (n: number) => new Date(Date.now() - n * 3_600_000)
  /** Pasta com um arquivo dentro; as idades, em horas, são a da pasta e a do arquivo. */
  const criar = (caminho: string, pasta: number, arquivo = pasta) => {
    mkdirSync(caminho, { recursive: true })
    writeFileSync(join(caminho, 'fontes.db'), 'cópia')
    utimesSync(join(caminho, 'fontes.db'), haHoras(arquivo), haHoras(arquivo))
    utimesSync(caminho, haHoras(pasta), haHoras(pasta))
  }
  try {
    assert.deepEqual(limparSobrasDeApuracao(raiz), [], 'sem a pasta tmp, nada a fazer')
    const tmp = join(raiz, 'tmp')
    criar(join(tmp, 'apuracao-velha1'), 25)
    criar(join(tmp, 'apuracao-velha2'), 24 * 30)
    criar(join(tmp, 'apuracao-nova'), 23)
    // Pasta antiga com o banco mexido há uma hora: apuração em curso.
    criar(join(tmp, 'apuracao-em-uso'), 48, 1)
    criar(join(tmp, 'outra-coisa'), 48)
    criar(join(tmp, 'copia-apuracao-x'), 48)
    criar(join(raiz, 'apuracao-fora-de-tmp'), 48)
    criar(join(raiz, 'dados', 'apuracao-em-dados'), 48)
    writeFileSync(join(tmp, 'apuracao-arquivo'), 'não é pasta')
    utimesSync(join(tmp, 'apuracao-arquivo'), haHoras(48), haHoras(48))
    // Link com nome de sobra, apontando para fora: nem ele nem o destino somem.
    criar(join(fora, 'apuracao-alvo'), 48)
    symlinkSync(join(fora, 'apuracao-alvo'), join(tmp, 'apuracao-link'))
    // Link dentro de uma sobra: a sobra some, o destino do link fica.
    symlinkSync(join(fora, 'apuracao-alvo'), join(tmp, 'apuracao-velha1', 'atalho'))
    lutimesSync(join(tmp, 'apuracao-velha1', 'atalho'), haHoras(25), haHoras(25))
    utimesSync(join(tmp, 'apuracao-velha1'), haHoras(25), haHoras(25))

    assert.deepEqual(limparSobrasDeApuracao(raiz).sort(), ['apuracao-velha1', 'apuracao-velha2'])
    assert.deepEqual(readdirSync(tmp).sort(), ['apuracao-arquivo', 'apuracao-em-uso', 'apuracao-link', 'apuracao-nova', 'copia-apuracao-x', 'outra-coisa'])
    assert.ok(existsSync(join(fora, 'apuracao-alvo', 'fontes.db')), 'o destino dos links fica inteiro')
    assert.ok(existsSync(join(raiz, 'apuracao-fora-de-tmp', 'fontes.db')) && existsSync(join(raiz, 'dados', 'apuracao-em-dados', 'fontes.db')), 'fora de tmp nada é apagado')
    // O dia conta do instante da partida: a pasta de 23 horas some duas horas depois, e a que está em uso continua.
    assert.deepEqual(limparSobrasDeApuracao(raiz, Date.now() + 2 * 3_600_000), ['apuracao-nova'])
    assert.ok(existsSync(join(tmp, 'apuracao-em-uso', 'fontes.db')))

    // `tmp` trocada por link para outra pasta: a limpeza não sai da pasta de dados.
    rmSync(tmp, { recursive: true })
    symlinkSync(fora, tmp)
    assert.deepEqual(limparSobrasDeApuracao(raiz), [])
    assert.ok(existsSync(join(fora, 'apuracao-alvo', 'fontes.db')))
  } finally {
    rmSync(raiz, { recursive: true, force: true })
    rmSync(fora, { recursive: true, force: true })
  }
})

test('apuração com --fontes: vale o arquivo indicado e não o banco corrente, ele sai com os mesmos bytes e arquivo errado é recusado', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'premio-'))
  const guarda = mkdtempSync(join(tmpdir(), 'premio-guarda-'))
  /** Banco das fontes fictício com a coleta de deputados da legislatura, como o coletor registra. */
  const fontesDa = (n: number, numero: number, o: { semTramitacoes?: boolean } = {}) => {
    const db = bancoFicticio(n)
    registrarColeta(db, { fonte: 'deputados', chave: `L${numero}`, linhas: n })
    // Coleta guardada por versão anterior não traz a tabela que a apuração preenche na cópia.
    if (o.semTramitacoes) db.exec('DROP TABLE tramitacoes')
    return db.serialize()
  }
  try {
    mkdirSync(join(raiz, 'dados'))
    const corrente = caminhoFontes(raiz, 57)
    writeFileSync(corrente, fontesDa(12, 57))
    const indicado = join(guarda, 'fontes-L57-coleta-ficticia.db')
    writeFileSync(indicado, fontesDa(14, 57, { semTramitacoes: true }))
    const bytes = readFileSync(indicado)
    const doCorrente = digerir(readFileSync(corrente))
    const rankings = abrirRankings(caminhoRankings(raiz))

    const semArquivo = await apurarPremio(raiz, rankings, L57, DEPOIS, { simulacoes: 20 })
    assert.equal(semArquivo.populacao.avaliados, 12)
    assert.equal(semArquivo.fontes, undefined)
    assert.match(relatorio(semArquivo), /^banco das fontes: o corrente de DADOS_DIR/m)

    const ditas: string[] = []
    const e = await apurarPremio(raiz, rankings, L57, DEPOIS, { simulacoes: 20, fontes: indicado, log: (m) => ditas.push(m) })
    assert.equal(e.populacao.avaliados, 14, 'valeu o arquivo indicado, não o corrente')
    assert.deepEqual(e.fontes, { arquivo: 'fontes-L57-coleta-ficticia.db', sha256: digerir(bytes) }, 'só o nome, sem a pasta')
    assert.deepEqual(lerEdicao(rankings, ID)?.fontes, e.fontes, 'fica na edição gravada')
    assert.equal(hashDaApuracao(e), e.sha256, 'o arquivo indicado não entra no SHA da apuração')
    assert.notEqual(e.sha256, semArquivo.sha256)
    assert.match(relatorio(e), new RegExp(`^banco das fontes: fontes-L57-coleta-ficticia\\.db, sha256 ${digerir(bytes)}$`, 'm'))
    assert.ok(ditas.some((m) => m.includes(digerir(bytes))))
    assert.ok(readFileSync(indicado).equals(bytes), 'o arquivo indicado saiu com os mesmos bytes')
    assert.deepEqual(readdirSync(guarda), ['fontes-L57-coleta-ficticia.db'], 'nada foi criado ao lado dele')
    assert.equal(digerir(readFileSync(corrente)), doCorrente)
    assert.deepEqual(readdirSync(join(raiz, 'tmp')), [])

    const errado = (nome: string, conteudo: string | Uint8Array) => {
      writeFileSync(join(guarda, nome), conteudo)
      return apurarPremio(raiz, rankings, L57, DEPOIS, { simulacoes: 20, fontes: join(guarda, nome) })
    }
    await assert.rejects(apurarPremio(raiz, rankings, L57, DEPOIS, { fontes: join(guarda, 'nao-existe.db') }), /--fontes: arquivo não encontrado/)
    await assert.rejects(apurarPremio(raiz, rankings, L57, DEPOIS, { fontes: guarda }), /--fontes não aponta para um arquivo/)
    await assert.rejects(errado('texto.db', 'isto não é um banco'), /não é um banco SQLite/)
    await assert.rejects(errado('rankings.db', abrirRankings(':memory:').serialize()), /não é um banco das fontes: faltam as tabelas deputados, /)
    await assert.rejects(errado('fontes-L56.db', fontesDa(12, 56)), /não traz a coleta de deputados da 57ª legislatura/)
    // Banco com WAL pendente ao lado não é cópia fechada.
    writeFileSync(`${indicado}-wal`, 'pendente')
    await assert.rejects(apurarPremio(raiz, rankings, L57, DEPOIS, { fontes: indicado }), /-wal ao lado/)
    rmSync(`${indicado}-wal`)
    assert.deepEqual(lerEdicao(rankings, ID), e, 'a recusa não mexe na edição gravada')
    assert.deepEqual(readdirSync(join(raiz, 'tmp')), [], 'nem deixa cópia para trás')
    assert.ok(readFileSync(indicado).equals(bytes))

    const leitura = abrirFontes(indicado, { somenteLeitura: true })
    await aprovar(rankings, leitura, ID, DEPOIS, falso)
    leitura.close()
    divulgar(rankings, ID, DEPOIS)
    const publico = JSON.stringify(premioDivulgado(rankings, 57))
    assert.ok(publico.includes(e.sha256) && !publico.includes('fontes-L57-coleta-ficticia') && !publico.includes(digerir(bytes)), 'a resposta pública não traz o arquivo nem o SHA dele')
    rankings.close()
  } finally {
    rmSync(raiz, { recursive: true, force: true })
    rmSync(guarda, { recursive: true, force: true })
  }
})

test('aprovação: quem não estava em exercício na data oficial sai com o tratamento lido do histórico oficial', async () => {
  const fontes = bancoFicticio()
  fontes.prepare(`UPDATE deputados SET sexo = CASE uf WHEN 'SP' THEN 'F' ELSE 'M' END`).run()
  // Na data oficial, as de São Paulo estão licenciadas e os do Acre já tinham voltado à suplência.
  const registrar = fontes.prepare(`INSERT INTO historico (deputado_id, data_hora, situacao, condicao, partido, descricao) SELECT id, ?, ?, ?, partido, 'Saída' FROM deputados WHERE uf = ?`)
  registrar.run('2026-11-20T10:00', 'Licença', 'Titular', 'SP')
  registrar.run('2025-07-30T19:43', 'SUPLENCIA', 'Suplente', 'AC')
  const rankings = abrirRankings(':memory:')
  calcularEGravar(fontes, rankings, L57, DEPOIS, { simulacoes: 20 })
  const apurada = apurarEGravar(fontes, rankings, L57, DEPOIS, { simulacoes: 20 })
  const e = await aprovar(rankings, fontes, ID, DEPOIS, falso)
  assert.equal(e.sha256, apurada.sha256, 'o tratamento é da emissão: a apuração é a mesma')
  const certificados = certificadosDaEdicao(rankings, ID)
  for (const x of certificados) {
    const licenciada = x.dados.premiado.uf === 'SP'
    assert.equal(x.dados.tratamento, licenciada ? 'Deputada licenciada' : 'Deputado entre 2023 e 2025')
    // Quem segue com o mandato não sai, na linha de cargo, como quem o exerceu, no passado.
    assert.match(x.dados.cargo, licenciada ? /^Deputada Federal licenciada por São Paulo, P\d$/ : /^Exerceu o mandato pelo Acre na 57ª Legislatura, P\d$/)
  }
  assert.deepEqual([...new Set(certificados.map((x) => x.dados.premiado.uf))].sort(), ['AC', 'SP'])
  // Sem o campo de sexo na fonte não há tratamento, e o certificado fica com a linha de cargo.
  const outro = abrirRankings(':memory:')
  fontes.prepare(`UPDATE deputados SET sexo = NULL`).run()
  calcularEGravar(fontes, outro, L57, DEPOIS, { simulacoes: 20 })
  apurarEGravar(fontes, outro, L57, DEPOIS, { simulacoes: 20 })
  await aprovar(outro, fontes, ID, DEPOIS, falso)
  assert.ok(certificadosDaEdicao(outro, ID).every((x) => !('tratamento' in x.dados) && x.dados.cargo.startsWith('Exerceu o mandato ')))
})

const SEGREDO = 'segredo-de-teste-com-mais-de-32-caracteres-0123456789'

test('selo: o segredo vem de arquivo só do dono; sem ele, ou com ele mal guardado, tudo segue sem selo e com aviso', () => {
  const pasta = mkdtempSync(join(tmpdir(), 'selo-'))
  try {
    const arquivo = join(pasta, 'segredo')
    const ler = () => lerSegredoDoSelo({ CERT_SEGREDO_ARQUIVO: arquivo })
    assert.deepEqual(lerSegredoDoSelo({}), { segredo: null, aviso: 'sem CERT_SEGREDO_ARQUIVO: certificados emitidos e consultados sem selo' })
    assert.match(ler().aviso!, /não existe ou não pode ser lido/)
    writeFileSync(arquivo, `${SEGREDO}\n`, { mode: 0o600 })
    assert.deepEqual(ler(), { segredo: SEGREDO, aviso: null })
    chmodSync(arquivo, 0o640)
    assert.equal(ler().segredo, null)
    assert.match(ler().aviso!, /aberto a outros usuários \(use a permissão 600\)/)
    chmodSync(arquivo, 0o600)
    writeFileSync(arquivo, 'curto')
    assert.match(ler().aviso!, /menos de 32 caracteres/)
    for (const aviso of [ler().aviso!, lerSegredoDoSelo({ CERT_SEGREDO_ARQUIVO: join(pasta, 'nao-existe') }).aviso!]) {
      assert.ok(!aviso.includes(pasta) && !aviso.includes('curto'), 'o aviso não repete caminho nem conteúdo')
    }
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
  const base = { codigo: 'OC57-AAAAAAAA', pdfSha256: 'ab'.repeat(32), dados: '{}' }
  assert.equal(selar(SEGREDO, base).length, 64)
  assert.ok(conferirSelo(SEGREDO, base, selar(SEGREDO, base)))
  // Código, SHA-256 do PDF e dados entram no selo: mudar qualquer um deles deixa de conferir.
  for (const outro of [{ ...base, codigo: 'OC57-AAAAAAAB' }, { ...base, pdfSha256: 'cd'.repeat(32) }, { ...base, dados: '{ }' }]) {
    assert.ok(!conferirSelo(SEGREDO, outro, selar(SEGREDO, base)))
  }
  for (const selo of [null, '', 'abc']) assert.ok(!conferirSelo(SEGREDO, base, selo))
})

test('selo: gravado na emissão, e a consulta distingue o registro adulterado', async () => {
  const c = cenario()
  c.apurar()
  c.fontes.prepare(`UPDATE deputados SET sexo = 'M'`).run()
  assert.equal(linhaDoSelo(c.rankings, ID, { segredo: SEGREDO, aviso: null }), 'selo de integridade: ligado; os certificados saem selados na emissão')
  await aprovar(c.rankings, c.fontes, ID, DEPOIS, falso, { segredo: SEGREDO })
  const e = divulgar(c.rankings, ID, DEPOIS)
  const [a, b, terceiro] = certificadosDaEdicao(c.rankings, ID)
  assert.deepEqual(estadoDoSelo(c.rankings, ID, SEGREDO), { total: 10, semSelo: 0, divergem: [] })
  assert.equal(linhaDoSelo(c.rankings, ID, { segredo: SEGREDO, aviso: null }), 'selo de integridade: 10 de 10 conferem')
  assert.equal(linhaDoSelo(c.rankings, ID, { segredo: null, aviso: 'sem a variável' }), 'selo de integridade: desligado (sem a variável)')
  const consulta = (codigo: string, segredo: string | null = SEGREDO) => certificadoDivulgado(c.rankings, codigo, segredo)!
  assert.equal(consulta(a.codigo).situacao, 'valido')
  assert.equal(consulta(a.codigo).edicao.sha256, e.sha256)
  // Quem muda o registro sem o segredo não refaz o selo.
  c.rankings.prepare(`UPDATE premio_certificados SET dados = replace(dados, ?, 'Outro Nome') WHERE codigo = ?`).run(a.dados.premiado.nome, a.codigo)
  assert.equal(consulta(a.codigo).situacao, 'adulterado')
  assert.equal(consulta(a.codigo).premiado.nome, 'Outro Nome')
  assert.equal(consulta(b.codigo).situacao, 'valido', 'os outros certificados continuam válidos')
  assert.deepEqual(estadoDoSelo(c.rankings, ID, SEGREDO), { total: 10, semSelo: 0, divergem: [a.codigo] })
  assert.equal(linhaDoSelo(c.rankings, ID, { segredo: SEGREDO, aviso: null }), `selo de integridade: 9 de 10 conferem; NÃO CONFEREM: ${a.codigo}`)
  // O SHA-256 do PDF também está no selo: trocar o arquivo e o número não passa.
  const quarto = certificadosDaEdicao(c.rankings, ID)[3]
  c.rankings.prepare(`UPDATE premio_certificados SET pdf_sha256 = ? WHERE codigo = ?`).run('0'.repeat(64), quarto.codigo)
  assert.equal(consulta(quarto.codigo).situacao, 'adulterado')
  c.rankings.prepare(`UPDATE premio_certificados SET pdf_sha256 = ? WHERE codigo = ?`).run(quarto.pdfSha256, quarto.codigo)
  assert.equal(consulta(quarto.codigo).situacao, 'valido')
  // Selo apagado ou outro segredo também não conferem. Sem segredo, a consulta é a de antes do selo.
  c.rankings.prepare(`UPDATE premio_certificados SET selo = NULL WHERE codigo = ?`).run(b.codigo)
  assert.equal(consulta(b.codigo).situacao, 'adulterado')
  assert.equal(consulta(terceiro.codigo, 'x'.repeat(40)).situacao, 'adulterado')
  assert.equal(consulta(a.codigo, null).situacao, 'valido')
  assert.equal(certificadoDivulgado(c.rankings, a.codigo)!.situacao, 'valido')
  // Revogado e íntegro continua revogado: a revogação não toca o que o selo cobre.
  revogar(c.rankings, terceiro.codigo, 'Motivo de teste', DEPOIS)
  assert.equal(consulta(terceiro.codigo).situacao, 'revogado')
  // Na API, o segredo vem no contexto; sem ele, a resposta é a de antes do selo.
  const comSelo = criarApp({ rankings: c.rankings, fontes: () => c.fontes, relogio: DEPOIS, limitePorMinuto: 10_000, segredoDoSelo: SEGREDO })
  const resposta = await (await comSelo.request(`/api/premio/certificado/${a.codigo}`)).json() as RespostaCertificado
  assert.deepEqual([resposta.situacao, resposta.edicao.sha256], ['adulterado', e.sha256])
  assert.equal((await c.pedir<RespostaCertificado>(`/api/premio/certificado/${a.codigo}`)).situacao, 'valido')
})

test('selar: certificado emitido sem selo ganha o selo sem mudar PDF, código, dados nem apuração, e rodar de novo não muda nada', async () => {
  const c = cenario()
  c.apurar()
  c.fontes.prepare(`UPDATE deputados SET sexo = 'M'`).run()
  await aprovar(c.rankings, c.fontes, ID, DEPOIS, falso)
  divulgar(c.rankings, ID, DEPOIS)
  const retrato = () => JSON.stringify([
    c.rankings.prepare(`SELECT codigo, edicao_id, categoria_id, deputado_id, dados, hex(pdf) AS pdf, pdf_sha256, emitido_em, revogado_em, motivo FROM premio_certificados ORDER BY rowid`).all(),
    lerEdicao(c.rankings, ID),
  ])
  const antes = retrato()
  const [{ codigo }] = certificadosDaEdicao(c.rankings, ID)
  assert.deepEqual(estadoDoSelo(c.rankings, ID, SEGREDO), { total: 10, semSelo: 10, divergem: [] })
  assert.equal(linhaDoSelo(c.rankings, ID, { segredo: SEGREDO, aviso: null }), 'selo de integridade: 0 de 10 conferem; 10 sem selo (rode premio selar)')
  assert.equal(certificadoDivulgado(c.rankings, codigo, SEGREDO)!.situacao, 'adulterado', 'com o selo ligado, certificado sem selo não passa por válido')
  assert.deepEqual(selarCertificados(c.rankings, ID, SEGREDO), { selados: 10, conferem: 0, divergem: [] })
  assert.equal(retrato(), antes)
  assert.equal(certificadoDivulgado(c.rankings, codigo, SEGREDO)!.situacao, 'valido')
  assert.deepEqual(selarCertificados(c.rankings, ID, SEGREDO), { selados: 0, conferem: 10, divergem: [] })
  assert.equal(retrato(), antes)
  // Registro mudado depois de selado não é selado de novo.
  c.rankings.prepare(`UPDATE premio_certificados SET dados = dados || ' ' WHERE codigo = ?`).run(codigo)
  assert.deepEqual(selarCertificados(c.rankings, ID, SEGREDO), { selados: 0, conferem: 9, divergem: [codigo] })
  assert.equal(certificadoDivulgado(c.rankings, codigo, SEGREDO)!.situacao, 'adulterado')
})

test('selo: banco gravado antes do selo ganha a coluna ao ser aberto, e a consulta sem segredo não depende dela', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'selo-'))
  try {
    const arquivo = join(pasta, 'rankings.db')
    const temColuna = (db: ReturnType<typeof abrirRankings>) => db.prepare(`SELECT 1 FROM pragma_table_info('premio_certificados') WHERE name = 'selo'`).get() !== undefined
    const antigo = abrirRankings(arquivo)
    antigo.exec(`ALTER TABLE premio_certificados DROP COLUMN selo`)
    assert.ok(!temColuna(antigo))
    assert.deepEqual(estadoDoSelo(antigo, ID, SEGREDO), { total: 0, semSelo: 0, divergem: [] })
    antigo.close()
    const novo = abrirRankings(arquivo)
    assert.ok(temColuna(novo))
    novo.close()
  } finally {
    rmSync(pasta, { recursive: true, force: true })
  }
})

test('minuta: os dados que a aprovação gravaria, com o código de zeros, sem gravar nada', async () => {
  const c = cenario()
  assert.throws(() => dadosDeMinuta(c.rankings, c.fontes, ID, DEPOIS), /não foi apurada/)
  const apurada = c.apurar()
  c.fontes.prepare(`UPDATE deputados SET sexo = CASE id % 2 WHEN 1 THEN 'F' ELSE 'M' END`).run()
  const minutas = dadosDeMinuta(c.rankings, c.fontes, ID, DEPOIS)
  assert.deepEqual(minutas.map((d) => d.categoria.id), apurada.categorias.filter((x) => x.podio.length > 0).map((x) => x.id))
  assert.equal(codigoDeMinuta(57), 'OC57-00000000')
  assert.ok(minutas.every((d) => d.codigo === 'OC57-00000000' && d.apuracao === apurada.sha256.slice(0, 12)))
  assert.deepEqual(lerEdicao(c.rankings, ID), apurada, 'a edição continua apurada, como estava')
  assert.equal(certificadosDaEdicao(c.rankings, ID).length, 0)
  assert.equal(lerCertificado(c.rankings, 'OC57-00000000'), null)
  // Depois de aprovada, o que vale são os certificados: a minuta é recusada, e os dados emitidos são os da minuta.
  await aprovar(c.rankings, c.fontes, ID, DEPOIS, falso)
  const emitidos = certificadosDaEdicao(c.rankings, ID).map((x) => x.dados)
  assert.deepEqual(emitidos.map((d) => ({ ...d, codigo: '', emitidoEm: '' })), minutas.map((d) => ({ ...d, codigo: '', emitidoEm: '' })))
  assert.ok(emitidos.every((d) => d.codigo !== 'OC57-00000000'))
  assert.throws(() => dadosDeMinuta(c.rankings, c.fontes, ID, DEPOIS), /está aprovada: só dá para gerar minuta para a que está apurada/)
})

test('aprovação: um certificado por categoria com vencedor, e a edição não é mais apurada', async () => {
  const c = cenario()
  await assert.rejects(aprovar(c.rankings, c.fontes, ID, DEPOIS, falso), /não foi apurada/)
  const apurada = c.apurar()
  // O sexo é o da fonte: aqui, as de São Paulo (ids ímpares) com 'F' e os do Acre com 'M'.
  c.fontes.prepare(`UPDATE deputados SET sexo = CASE id % 2 WHEN 1 THEN 'F' ELSE 'M' END`).run()
  const e = await aprovar(c.rankings, c.fontes, ID, DEPOIS, falso)
  assert.equal(e.status, 'aprovada')
  const certificados = certificadosDaEdicao(c.rankings, ID)
  // No banco fictício há deputados de SP e do AC: geral, duas regiões, dois estados e cinco dimensões.
  assert.deepEqual(certificados.map((x) => x.dados.categoria.id), e.categorias.filter((x) => x.podio.length > 0).map((x) => x.id))
  assert.equal(certificados.length, 10)
  assert.equal(new Set(certificados.map((x) => x.codigo)).size, 10)
  for (const x of certificados) {
    const vencedor = e.categorias.find((y) => y.id === x.dados.categoria.id)!.podio[0]
    assert.deepEqual([x.dados.premiado.deputadoId, x.dados.premiado.valor], [vencedor.deputadoId, vencedor.valor])
    assert.ok(e.sha256.startsWith(x.dados.apuracao) && x.dados.apuracao.length > 0)
    const esperado = !vencedor.emExercicio ? 'Exerceu o mandato' : vencedor.deputadoId % 2 ? 'Deputada Federal' : 'Deputado Federal'
    assert.equal(x.dados.cargo, `${esperado} ${vencedor.uf === 'SP' ? 'por São Paulo' : 'pelo Acre'}${vencedor.emExercicio ? '' : ' na 57ª Legislatura'}, ${vencedor.partido}`)
    if (vencedor.emExercicio) assert.ok(!('tratamento' in x.dados), 'quem estava em exercício não ganha tratamento à parte')
    const pdf = pdfDoCertificado(c.rankings, x.codigo.toLowerCase())!
    assert.deepEqual(pdf, await falso(x.dados))
    assert.equal(x.pdfSha256, digerir(pdf))
  }
  assert.ok(certificados.some((x) => x.dados.cargo.startsWith('Deputada ')) && certificados.some((x) => x.dados.cargo.startsWith('Deputado ')))
  assert.ok(!JSON.stringify(certificados.map((x) => x.dados)).includes('sexo'), 'o campo da fonte não é gravado: só a linha pronta')
  assert.equal(pdfDoCertificado(c.rankings, 'OC57-00000000'), null)
  assert.throws(() => c.apurar(), /está aprovada e não é apurada de novo/)
  await assert.rejects(aprovar(c.rankings, c.fontes, ID, DEPOIS, falso), /está aprovada/)
  assert.deepEqual(lerEdicao(c.rankings, ID)!.categorias, apurada.categorias)
})

test('aprovação: PDF que falha ou apuração trocada no meio não grava nada', async () => {
  const c = cenario()
  c.apurar()
  await assert.rejects(aprovar(c.rankings, abrirFontes(':memory:'), ID, DEPOIS, falso), /o banco das fontes não traz o deputado \d+, 1º lugar em Grande Prêmio/)
  await assert.rejects(aprovar(c.rankings, c.fontes, ID, DEPOIS, async (d) => (d.categoria.id === 'dimensao-cota' ? Buffer.from('erro') : falso(d))), /Menor uso da cota não saiu em PDF/)
  await assert.rejects(aprovar(c.rankings, c.fontes, ID, DEPOIS, async (d) => {
    c.rankings.prepare(`UPDATE premio_edicoes SET sha256 = 'outro' WHERE id = ?`).run(ID)
    return falso(d)
  }), /mudou durante a emissão/)
  await assert.rejects(aprovar(c.rankings, c.fontes, ID, DEPOIS, falso), /não bate com o SHA-256/)
  assert.equal(lerEdicao(c.rankings, ID)!.status, 'apurada')
  assert.deepEqual(certificadosDaEdicao(c.rankings, ID), [])
})

test('código: formato, sorteio e a forma como a pessoa digita', () => {
  const codigos = Array.from({ length: 2000 }, () => novoCodigo(57))
  assert.equal(new Set(codigos).size, 2000)
  for (const c of codigos) {
    assert.match(c, /^OC57-[0-9A-HJKMNP-TV-Z]{8}$/)
    assert.equal(normalizarCodigo(c), c)
  }
  assert.equal(normalizarCodigo(' oc57 7k3m-q9xa '), 'OC57-7K3MQ9XA')
  assert.equal(normalizarCodigo('0c57–oil0OIL1'), 'OC57-01100111')
  for (const ruim of ['', 'OC57', 'OC57-7K3MQ9X', 'OC57-7K3MQ9XAA', 'XX57-7K3MQ9XA', 'OC57-7K3MQ9XU']) assert.equal(normalizarCodigo(ruim), null, ruim)
})

test('API: 404 até divulgar; divulgar, recolher e revogar aparecem sem reiniciar', async () => {
  const c = cenario()
  const vigente = () => c.pedir<RespostaRanking>('/api/ranking')
  const antes = await vigente()
  await c.pedir('/api/premio', 404)
  c.apurar()
  await c.pedir('/api/premio', 404)
  await aprovar(c.rankings, c.fontes, ID, DEPOIS, falso)
  await c.pedir('/api/premio', 404)
  const { codigo } = certificadosDaEdicao(c.rankings, ID)[0]
  const consulta = `/api/premio/certificado/${codigo}`
  await c.pedir(consulta, 404)
  await c.pedir(`${consulta}/pdf`, 404)
  assert.throws(() => recolher(c.rankings, ID), /está aprovada/)

  divulgar(c.rankings, ID, DEPOIS)
  const premio = await c.pedir<RespostaPremio>('/api/premio?legislatura=57')
  assert.equal(premio.edicao, 'L57')
  assert.equal(premio.categorias.length, 38)
  assert.equal(premio.divulgadoEm, '2026-12-10T15:00:00.000Z')
  assert.equal(createHash('sha256').update(JSON.stringify({ categorias: premio.categorias, populacao: premio.populacao })).digest('hex'), premio.sha256, 'quem lê a API refaz o hash')
  assert.ok(!JSON.stringify(premio).includes('OC57-'), 'a lista pública não entrega os códigos')
  assert.deepEqual(premio.revogados, [], 'sem revogação, lista vazia')
  const valido = await c.pedir<RespostaCertificado>(consulta)
  assert.deepEqual([valido.codigo, valido.situacao, valido.revogadoEm, valido.motivo, valido.categoria.id], [codigo, 'valido', null, null, 'geral'])
  assert.equal((await c.pedir<RespostaCertificado>(`/api/premio/certificado/${codigo.toLowerCase().replace('-', '%20')}`)).codigo, codigo)

  const arquivo = await c.app.request(`${consulta}/pdf`)
  assert.equal(arquivo.status, 200)
  assert.equal(arquivo.headers.get('content-type'), 'application/pdf')
  assert.match(arquivo.headers.get('content-disposition')!, /^inline; filename="certificado-premio-camara-57-[a-z0-9-]+\.pdf"$/)
  assert.equal(createHash('sha256').update(Buffer.from(await arquivo.arrayBuffer())).digest('hex'), valido.pdfSha256, 'o arquivo baixado é o emitido, byte a byte')
  await c.pedir('/api/premio/certificado/abc/pdf', 400)
  await c.pedir('/api/premio/certificado/OC57-00000000/pdf', 404)

  assert.throws(() => revogar(c.rankings, codigo, '  ', DEPOIS), /precisa de motivo/)
  revogar(c.rankings, codigo, ' Nome trocado ', DEPOIS)
  await c.pedir(`${consulta}/pdf`, 404)
  const revogado = await c.pedir<RespostaCertificado>(consulta)
  assert.deepEqual([revogado.situacao, revogado.revogadoEm, revogado.motivo, revogado.pdfSha256], ['revogado', '2026-12-10T15:00:00.000Z', 'Nome trocado', valido.pdfSha256])
  assert.throws(() => revogar(c.rankings, codigo, 'outro', DEPOIS), /já foi revogado/)
  assert.equal(lerCertificado(c.rankings, codigo)!.motivo, 'Nome trocado')
  // O resultado passa a dizer qual categoria teve o certificado revogado, sem refazer a apuração.
  const comRevogacao = await c.pedir<RespostaPremio>('/api/premio')
  assert.deepEqual(comRevogacao.revogados, [{ categoria: 'geral', lugar: 1, codigo, revogadoEm: '2026-12-10T15:00:00.000Z', motivo: 'Nome trocado' }])
  assert.deepEqual([comRevogacao.sha256, comRevogacao.categorias, comRevogacao.populacao], [premio.sha256, premio.categorias, premio.populacao], 'a revogação fica fora do SHA-256')
  const outro = certificadosDaEdicao(c.rankings, ID).at(-1)!
  revogar(c.rankings, outro.codigo, 'Dado da fonte corrigido', relogio('2026-12-11'))
  assert.deepEqual((await c.pedir<RespostaPremio>('/api/premio')).revogados.map((r) => [r.categoria, r.motivo]),
    [['geral', 'Nome trocado'], [outro.dados.categoria.id, 'Dado da fonte corrigido']], 'na ordem das categorias')

  recolher(c.rankings, ID)
  await c.pedir('/api/premio', 404)
  await c.pedir(consulta, 404)
  divulgar(c.rankings, ID, relogio('2026-12-11'))
  const deVolta = await c.pedir<RespostaPremio>('/api/premio')
  assert.equal(deVolta.divulgadoEm, '2026-12-11T15:00:00.000Z')
  assert.equal(deVolta.revogados.length, 2, 'recolher e divulgar de novo não apagam a revogação')
  assert.equal((await c.pedir<RespostaCertificado>(consulta)).situacao, 'revogado')
  assert.deepEqual(await vigente(), antes, 'o ranking do site não mudou em nenhum passo')
})

test('planilha: refeita das mesmas fontes, só entra se der o SHA da apuração, e a API a entrega só com a edição divulgada', async () => {
  const c = cenario()
  const raiz = mkdtempSync(join(tmpdir(), 'premio-'))
  try {
    mkdirSync(join(raiz, 'dados'))
    const arquivo = caminhoFontes(raiz, 57)
    writeFileSync(arquivo, bancoFicticio().serialize())
    const gravar = (o = {}) => planilhaDoPremio(raiz, c.rankings, L57, DEPOIS, { simulacoes: 20, ...o })
    await assert.rejects(gravar(), /não foi apurada/)
    const e = c.apurar()
    await assert.rejects(gravar(), /ainda pode mudar/)
    await aprovar(c.rankings, c.fontes, ID, DEPOIS, falso)

    // Outra coleta dá outra conta: nada é gravado.
    writeFileSync(arquivo, bancoFicticio(14).serialize())
    await assert.rejects(gravar(), /a planilha não foi gravada/)
    assert.equal((c.rankings.prepare(`SELECT count(*) AS n FROM arquivos`).get() as { n: number }).n, 0)
    writeFileSync(arquivo, bancoFicticio().serialize())

    await c.pedir('/api/premio.csv', 404)
    divulgar(c.rankings, ID, DEPOIS)
    assert.equal((await c.pedir<RespostaPremio>('/api/premio')).planilha, undefined)
    await c.pedir('/api/premio.csv', 404)

    const p = await gravar()
    assert.deepEqual(await gravar(), p, 'rodar de novo não troca a planilha')
    assert.deepEqual(lerEdicao(c.rankings, ID)!.sha256, e.sha256)
    const premio = await c.pedir<RespostaPremio>('/api/premio')
    assert.deepEqual(premio.planilha, { sha256: p.sha256 }, 'aparece sem reiniciar')
    const r = await c.app.request('/api/premio.csv?legislatura=57')
    assert.equal(r.status, 200)
    assert.equal(r.headers.get('content-type'), 'text/csv; charset=utf-8')
    assert.equal(r.headers.get('content-disposition'), 'attachment; filename="premio-observatorio-da-camara-L57.csv"')
    const bytes = Buffer.from(await r.arrayBuffer())
    assert.equal(digerir(bytes), p.sha256)
    const linhas = bytes.toString('utf8').trimEnd().split('\r\n').map((l) => l.split(';'))
    assert.equal(linhas.length - 1, premio.populacao.avaliados)
    const coluna = (nome: string) => linhas[0].findIndex((x) => x.replace('\uFEFF', '') === nome)
    assert.equal(linhas[1][coluna('codigo')], String(premio.categorias[0].podio[0].deputadoId), 'a primeira linha é a do Grande Prêmio')
    assert.equal(linhas[1][coluna('dados_ate')], '2026-11-30')
    assert.equal(linhas[1][coluna('calculado_em')], premio.apuradoEm)

    recolher(c.rankings, ID)
    await c.pedir('/api/premio.csv', 404)
    c.rankings.prepare(`UPDATE arquivos SET sha256 = 'outro'`).run()
    await assert.rejects(gravar(), /já tem planilha, com outro conteúdo/)
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

test('API: código malformado dá 400, desconhecido dá 404, e o prêmio continua só de leitura', async () => {
  const { app, pedir } = cenario()
  assert.match((await pedir<{ erro: string }>('/api/premio/certificado/abc', 400)).erro, /inválido/)
  assert.match((await pedir<{ erro: string }>('/api/premio/certificado/OC57-00000000', 404)).erro, /Nenhum certificado/)
  await pedir('/api/premio?legislatura=56', 404)
  for (const caminho of ['/api/premio', '/api/premio/certificado/OC57-00000000']) {
    for (const method of ['POST', 'PUT', 'DELETE']) assert.equal((await app.request(caminho, { method })).status, 405, `${method} ${caminho}`)
  }
})

test('API em conexão só de leitura, como no serviço: o que o comando grava por outra conexão aparece sem reiniciar', async () => {
  const raiz = mkdtempSync(join(tmpdir(), 'premio-'))
  try {
    const fontes = bancoFicticio()
    const escrita = abrirRankings(caminhoRankings(raiz))
    calcularEGravar(fontes, escrita, L57, DEPOIS, { simulacoes: 20 })
    const leitura = abrirRankings(caminhoRankings(raiz), { somenteLeitura: true })
    const app = criarApp({ rankings: leitura, fontes: () => fontes, relogio: DEPOIS, limitePorMinuto: 10_000 })
    apurarEGravar(fontes, escrita, L57, DEPOIS, { simulacoes: 20 })
    await aprovar(escrita, fontes, ID, DEPOIS, falso)
    const { codigo } = certificadosDaEdicao(escrita, ID)[0]
    const consulta = `/api/premio/certificado/${codigo}`
    const status = async () => [(await app.request('/api/premio')).status, (await app.request(consulta)).status]
    const situacao = async () => (await (await app.request(consulta)).json() as RespostaCertificado).situacao
    assert.deepEqual(await status(), [404, 404])
    divulgar(escrita, ID, DEPOIS)
    assert.deepEqual(await status(), [200, 200])
    assert.equal(await situacao(), 'valido')
    revogar(escrita, codigo, 'Nome trocado', DEPOIS)
    assert.equal(await situacao(), 'revogado')
    recolher(escrita, ID)
    assert.deepEqual(await status(), [404, 404])
    divulgar(escrita, ID, relogio('2026-12-11'))
    assert.deepEqual(await status(), [200, 200])
    assert.throws(() => leitura.prepare(`UPDATE premio_edicoes SET status = 'aprovada', divulgada_em = NULL`).run(), /readonly/)
    leitura.close()
    escrita.close()
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})

test('API: um ranking novo continua a aparecer sem reiniciar, com ou sem prêmio no ar', async () => {
  const c = cenario()
  const id = async () => (await c.pedir<RespostaRanking>('/api/ranking')).calculadoEm
  assert.equal(await id(), '2026-12-10T15:00:00.000Z')
  calcularEGravar(c.fontes, c.rankings, L57, relogio('2026-12-11'), { simulacoes: 20 })
  assert.equal(await id(), '2026-12-11T15:00:00.000Z')
})

test('envios: um oficial por edição e deputado; prova e tentativa que falhou não ocupam a vaga', () => {
  const c = cenario()
  c.apurar()
  const enviar = (tipo: string, status: string, deputado = 1) => c.rankings.prepare(
    `INSERT INTO premio_envios (edicao_id, deputado_id, destinatario, tipo, status, iniciado_em) VALUES (?, ?, 'gabinete@exemplo.test', ?, ?, '2026-12-10T15:00:00.000Z')`,
  ).run(ID, deputado, tipo, status)
  enviar('prova', 'aceito')
  enviar('prova', 'aceito')
  enviar('oficial', 'falhou')
  enviar('oficial', 'aceito')
  assert.throws(() => enviar('oficial', 'aceito'), /UNIQUE/)
  assert.throws(() => enviar('oficial', 'enviando'), /UNIQUE/)
  enviar('oficial', 'enviando', 2)
  assert.throws(() => enviar('oficial', 'aceito', 2), /UNIQUE/)
})

test('estado: mostra vencedor, margem, empate e quem está fora do exercício', () => {
  const c = cenario()
  const e = c.apurar()
  const categorias = apurar([linha(1, 'SP', 1, { nota: 80, emExercicio: false }), linha(2, 'SP', 2, { nota: 80 }), linha(3, 'AC', 3, { nota: 75.5 })])
  const texto = relatorio({ ...e, categorias })
  assert.match(texto, /Grande Prêmio: Deputado 1 \(P1-SP\) 80,0; margem 0,0, decidida no desempate sobre Deputado 2; FORA DO EXERCÍCIO/)
  assert.match(texto, /Destaque Acre: Deputado 3 \(P1-AC\) 75,5; único concorrente/)
  assert.match(texto, /Destaque Tocantins: sem concorrente/)
  assert.match(texto, /fora do exercício na data oficial: Deputado 1 \(P1-SP\)$/)
})
