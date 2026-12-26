/**
 * Certificado do prêmio em PDF: A4 paisagem, uma página, impresso pelo Chrome da máquina.
 *
 * `htmlDoCertificado` é pura e cita as fontes e a assinatura por caminho relativo; `gerarCertificado` põe tudo numa
 * pasta temporária, imprime e apaga a pasta. O PDF muda a cada geração (o Chrome grava a hora): quem emite guarda o
 * arquivo e o hash dele, e não gera de novo.
 *
 * Os recursos ficam em assets/certificado, fora do pacote público de código, que só leva texto: a assinatura branca
 * da marca e três instâncias estáticas da Archivo (Omnibus-Type, SIL OFL 1.1): pesos 400 e 600, e 700 a 76% de
 * largura. São estáticas porque, com a fonte variável, o Chrome grava os glifos como Type 3, que imprimem pior.
 * A origem de cada arquivo e o modo de refazê-lo estão em assets/certificado/ORIGEM.txt.
 */
import { spawn } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SITE_OFICIAL } from '../config'
import { caber, escapar, legendaDoPlenario, plenario, qr } from './certificado-arte'
import type { DadosCertificado } from './tipos'

const RECURSOS = fileURLToPath(new URL('../../assets/certificado/', import.meta.url))
/** Nome de cada fonte dentro do arquivo: é o que o PDF tem de trazer embutido. */
const FONTES = ['Archivo-Regular', 'Archivo-SemiBold', 'ArchivoEstreita-Bold']
const ARQUIVOS = ['assinatura.svg', ...FONTES.map((f) => `fontes/${f}.woff2`)]
const PRAZO_MS = 60_000
const VERIFICAR = `${SITE_OFICIAL}/premiacao/verificar/`

/** Coluna de texto, em milímetros. */
const COLUNA = 145

export const enderecoDeVerificacao = (codigo: string) => `${VERIFICAR}?codigo=${encodeURIComponent(codigo)}`

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']

/** "1º de fevereiro de 2023". Data com hora vale pelo dia de Brasília. */
export function dataPorExtenso(iso: string): string {
  const dia = iso.length <= 10 ? iso
    : new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date(iso))
  const [a, m, d] = dia.split('-').map(Number)
  if (!a || !MESES[m - 1] || !d) throw new Error(`Data inválida no certificado: ${iso}`)
  return `${d === 1 ? '1º' : d} de ${MESES[m - 1]} de ${a}`
}

const umaCasa = (n: number) => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** "versão 1, preliminar, da metodologia". A versão 1 é preliminar; a que a suceder não herda o aviso. */
function metodologia(v: string): string {
  const n = /^v(\d+)$/.exec(v)?.[1]
  if (!n) return `metodologia ${v}`
  return n === '1' ? 'versão 1, preliminar, da metodologia' : `versão ${n} da metodologia`
}

/*
 * Tapete verde à esquerda, com a assinatura da marca e o plenário; à direita, uma coluna de 145 mm entre margens
 * de 15 mm. O QR vai sem moldura: a margem de silêncio (4 módulos, 2,4 mm) é o branco em volta dele, e nenhum
 * vizinho chega a menos de 5 mm. O endereço fica em duas linhas fixas, para não quebrar onde o navegador quiser.
 * Tudo se lê em uma cor só: o que distingue é peso, tamanho e fio, e o verde impresso em cinza continua escuro.
 * A ressalva de independência vem logo abaixo do título, em 10 pt e na cor do texto, e não se repete no rodapé,
 * que sai em 9 pt, uma frase por linha. A linha de cargo pode ocupar duas linhas: a de quem não estava em exercício
 * é mais comprida.
 */
const ESTILO = `
@font-face{font-family:Archivo;font-weight:400;src:url(fontes/Archivo-Regular.woff2)}
@font-face{font-family:Archivo;font-weight:600;src:url(fontes/Archivo-SemiBold.woff2)}
@font-face{font-family:Estreita;font-weight:700;src:url(fontes/ArchivoEstreita-Bold.woff2)}
@page{size:297mm 210mm;margin:0}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:297mm;height:210mm;overflow:hidden;background:#fff;color:#0b1220;print-color-adjust:exact;-webkit-print-color-adjust:exact}
body{position:relative;font:400 10pt/1.4 Archivo;font-variant-numeric:tabular-nums}
.estreita,h1,h2,.edicao,.categoria,.nota b{font-family:Estreita;font-weight:700}
b{font-weight:600}
a{color:inherit;text-decoration:none}
.tapete{position:absolute;inset:0 auto 0 0;width:118mm;background:#0b6b3a;color:#fff}
.tapete img{position:absolute;left:14mm;top:15mm;height:14mm}
.plenario{position:absolute;left:7mm;top:53mm;width:104mm}
.tapete p{position:absolute;left:14mm;bottom:15mm;width:90mm;font-size:8pt;line-height:1.4;text-wrap:balance}
main{position:absolute;left:136mm;top:15mm;bottom:15mm;width:${COLUNA}mm;display:flex;flex-direction:column}
header{display:flex;justify-content:space-between;align-items:baseline;border-top:.35mm solid #0b1220;padding-top:2.6mm}
h1,.edicao{font-size:19pt;line-height:1.15}
.ressalva{margin-top:1.5mm;font-size:10pt;line-height:1.3;text-wrap:balance}
.quem{margin:auto 0}
h2{line-height:.98;letter-spacing:-.01em;white-space:nowrap}
.cargo{font-size:12.5pt;line-height:1.3;margin-top:3mm;text-wrap:balance}
.premio{display:flex;justify-content:space-between;align-items:flex-end;border-top:.7mm solid #0b1220;padding:4mm 0}
.premio p{line-height:1.3}
.lugar{font-size:13pt}
.categoria{line-height:1.05!important;color:#0b6b3a;white-space:nowrap}
.nota{text-align:right;font-size:8.5pt;color:#445062;flex:none}
.nota b{display:block;font-size:34pt;line-height:1;color:#0b1220;margin-bottom:.8mm}
dl div{display:flex;border-top:.25mm solid #7d8a9c;padding:2.1mm 0}
dt{width:40mm;color:#445062}
dd{font-weight:600}
dl div:last-child{border-bottom:.25mm solid #7d8a9c}
.confere{display:flex;align-items:flex-end;margin-top:8mm}
.qr{width:27mm;height:27mm;margin-right:5mm;flex:none}
.onde{flex:1;min-width:0;font-size:8pt;line-height:1.45;white-space:nowrap}
.codigo{font-size:13pt;font-weight:600;line-height:1.3;letter-spacing:.02em}
.assina{width:44mm;flex:none;margin-left:6mm;border-top:.25mm solid #0b1220;padding-top:1.8mm;font-size:10.5pt;font-weight:600;line-height:1.2}
footer{margin-top:6mm;font-size:9pt;line-height:1.4;color:#445062;text-wrap:balance}
`

/** Página completa, com o texto escapado. As fontes e a assinatura são citadas por caminho relativo. */
export function htmlDoCertificado(d: DadosCertificado): string {
  const { premiado: p, categoria: c } = d
  const url = enderecoDeVerificacao(d.codigo)
  const nome = caber(p.nome, COLUNA, 21, 13)
  // Desconta a nota, à direita.
  const categoria = caber(c.titulo, COLUNA - 46, 10.6, 7)
  const linhas = (l: string[]) => l.map(escapar).join('<br>')
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Certificado ${escapar(d.codigo)}, Prêmio Observatório da Câmara</title><style>${ESTILO}</style></head><body>
<main>
<header><h1>Prêmio Observatório da Câmara</h1><p class="edicao">${escapar(String(d.edicao.legislatura))}ª Legislatura</p></header>
<p class="ressalva">Iniciativa independente, sem vínculo com a Câmara dos Deputados, partidos ou governo</p>
<section class="quem"><h2 style="font-size:${nome.corpo}mm">${linhas(nome.linhas)}</h2>
<p class="cargo">${escapar(d.cargo)}</p></section>
<section class="premio"><div><p class="lugar">Certificado de 1º lugar</p><p class="categoria" style="font-size:${categoria.corpo}mm">${linhas(categoria.linhas)}</p></div>
<p class="nota"><b>${umaCasa(p.valor)}</b>${c.eixo === 'dimensao' ? 'nota na dimensão' : 'nota no índice'}, de 0 a 100</p></section>
<dl><div><dt>Concorrentes</dt><dd>${escapar(Number(c.concorrentes).toLocaleString('pt-BR'))}</dd></div>
<div><dt>Período apurado</dt><dd>${dataPorExtenso(d.edicao.periodo.inicio)} a ${dataPorExtenso(d.edicao.periodo.fim)}</dd></div>
<div><dt>Emissão</dt><dd>${dataPorExtenso(d.emitidoEm)}</dd></div></dl>
<section class="confere">${qr(url)}<div class="onde"><p>Código de verificação</p><p class="codigo">${escapar(d.codigo)}</p>
<p><a href="${escapar(url)}">${escapar(VERIFICAR.replace('https://', ''))}<br>?codigo=${escapar(encodeURIComponent(d.codigo))}</a></p></div>
<p class="assina">Observatório da Câmara</p></section>
<footer>O prêmio mede atividade registrada nos dados abertos, não mérito.<br>Nota pela ${escapar(metodologia(d.metodologia))}; apuração\u00a0${escapar(d.apuracao)}.</footer>
</main>
<aside class="tapete"><img src="assinatura.svg" alt="Observatório da Câmara">${plenario(d)}<p>${escapar(legendaDoPlenario(d))}</p></aside>
</body></html>
`
}

/** Roda o Chrome e espera ele sair. No prazo, encerra o grupo inteiro: o navegador abre processos filhos. */
function imprimir(pasta: string, entrada: string, saida: string): Promise<void> {
  return new Promise((ok, falha) => {
    const filho = spawn(process.env.CHROME_PATH ?? '/usr/bin/google-chrome', [
      '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', '--disable-extensions',
      '--disable-background-networking', '--disable-sync', '--disable-breakpad',
      // Vai para o campo Creator do PDF; sem isto, o arquivo diz o sistema da máquina.
      '--user-agent=Observatorio da Camara',
      `--user-data-dir=${path.join(pasta, 'perfil')}`,
      '--allow-file-access-from-files', '--no-pdf-header-footer', `--print-to-pdf=${saida}`, `file://${entrada}`,
    ], {
      detached: true,
      stdio: ['ignore', 'ignore', 'pipe'],
      env: { PATH: process.env.PATH, HOME: pasta, TMPDIR: pasta, LANG: 'C.UTF-8' },
    })
    let erro = ''
    let venceu = false
    filho.stderr.on('data', (b) => { erro = (erro + b).slice(-600) })
    const relogio = setTimeout(() => {
      venceu = true
      try { process.kill(-(filho.pid as number), 'SIGKILL') } catch { filho.kill('SIGKILL') }
    }, PRAZO_MS)
    filho.on('error', (e) => { clearTimeout(relogio); falha(e) })
    filho.on('close', (codigo) => {
      clearTimeout(relogio)
      if (codigo === 0) ok()
      else falha(new Error(venceu ? `Certificado: o Chrome passou de ${PRAZO_MS / 1000} s` : `Certificado: o Chrome saiu com ${codigo}. ${erro}`))
    })
  })
}

/** Páginas do PDF. O Chrome grava os dicionários sem compressão. */
export const contarPaginas = (pdf: Buffer) => pdf.toString('latin1').match(/\/Type\s*\/Page\b/g)?.length ?? 0

/** Fontes do certificado que o PDF não trouxe. Sem elas o navegador troca a letra sem avisar. */
export function fontesAusentes(pdf: Buffer): string[] {
  const texto = pdf.toString('latin1')
  return FONTES.filter((f) => !texto.includes(`+${f}`))
}

async function gerar(d: DadosCertificado): Promise<Buffer> {
  const pasta = await mkdtemp(path.join(tmpdir(), 'certificado-'))
  try {
    await mkdir(path.join(pasta, 'fontes'))
    for (const a of ARQUIVOS) await copyFile(path.join(RECURSOS, a), path.join(pasta, a))
    const entrada = path.join(pasta, 'certificado.html')
    const saida = path.join(pasta, 'certificado.pdf')
    await writeFile(entrada, htmlDoCertificado(d), 'utf8')
    await imprimir(pasta, entrada, saida)
    const pdf = await readFile(saida)
    if (pdf.subarray(0, 5).toString('latin1') !== '%PDF-') throw new Error('Certificado: o Chrome não devolveu um PDF')
    const paginas = contarPaginas(pdf)
    if (paginas !== 1) throw new Error(`Certificado com ${paginas} páginas; o esperado é 1`)
    const faltam = fontesAusentes(pdf)
    if (faltam.length) throw new Error(`Certificado sem a fonte ${faltam.join(', ')}`)
    return pdf
  } finally {
    await rm(pasta, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}

/** Uma impressão por vez: dois navegadores juntos só disputam memória. */
let fila: Promise<unknown> = Promise.resolve()

export function gerarCertificado(d: DadosCertificado): Promise<Buffer> {
  const vez = fila.then(() => gerar(d))
  fila = vez.catch(() => undefined)
  return vez
}

const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/** "certificado-premio-camara-57-destaque-acre-fulana-de-tal.pdf" */
export const nomeDoArquivo = (d: DadosCertificado) =>
  ['certificado-premio-camara', semAcento(String(d.edicao.legislatura)), semAcento(d.categoria.titulo), semAcento(d.premiado.nome)]
    .filter(Boolean).join('-') + '.pdf'
