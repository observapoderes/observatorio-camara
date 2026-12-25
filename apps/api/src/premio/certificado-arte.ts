/**
 * Desenho do certificado: o plenário de 513 cadeiras sobre o tapete verde, com o lugar no centro.
 *
 * A geometria é a da marca e do gráfico do site (apps/web/src/lib/plenario.ts); certificado.test.ts reprova se as
 * duas se afastarem. Funções puras: só montam texto SVG.
 */
import QRCode from 'qrcode'
import type { DadosCertificado } from './tipos'

/** Cadeiras da 57ª legislatura. Bancada nova por lei entra aqui e em plenario.ts. */
export const CADEIRAS: Readonly<Record<string, number>> = {
  AC: 8, AL: 9, AM: 8, AP: 8, BA: 39, CE: 22, DF: 8, ES: 10, GO: 17,
  MA: 18, MG: 53, MS: 8, MT: 8, PA: 17, PB: 12, PE: 25, PI: 10, PR: 30,
  RJ: 46, RN: 8, RO: 8, RR: 8, RS: 31, SC: 16, SE: 8, SP: 70, TO: 8,
}

/** Regiões no sentido do relógio a partir do alto; dentro delas, os estados em ordem de vizinhança. */
const REGIOES = [
  { id: 'NE', nome: 'Nordeste', ufs: ['MA', 'PI', 'CE', 'RN', 'PB', 'PE', 'AL', 'SE', 'BA'] },
  { id: 'SE', nome: 'Sudeste', ufs: ['ES', 'RJ', 'MG', 'SP'] },
  { id: 'S', nome: 'Sul', ufs: ['PR', 'SC', 'RS'] },
  { id: 'CO', nome: 'Centro-Oeste', ufs: ['MS', 'GO', 'DF', 'MT'] },
  { id: 'N', nome: 'Norte', ufs: ['RO', 'AC', 'AM', 'RR', 'AP', 'PA', 'TO'] },
]

const ESTADOS: Readonly<Record<string, [nome: string, artigo: '' | 'o' | 'a']>> = {
  AC: ['Acre', 'o'], AL: ['Alagoas', ''], AM: ['Amazonas', 'o'], AP: ['Amapá', 'o'], BA: ['Bahia', 'a'],
  CE: ['Ceará', 'o'], DF: ['Distrito Federal', 'o'], ES: ['Espírito Santo', 'o'], GO: ['Goiás', ''],
  MA: ['Maranhão', 'o'], MG: ['Minas Gerais', ''], MS: ['Mato Grosso do Sul', ''], MT: ['Mato Grosso', ''],
  PA: ['Pará', 'o'], PB: ['Paraíba', 'a'], PE: ['Pernambuco', ''], PI: ['Piauí', 'o'], PR: ['Paraná', 'o'],
  RJ: ['Rio de Janeiro', 'o'], RN: ['Rio Grande do Norte', 'o'], RO: ['Rondônia', ''], RR: ['Roraima', ''],
  RS: ['Rio Grande do Sul', 'o'], SC: ['Santa Catarina', ''], SE: ['Sergipe', ''], SP: ['São Paulo', ''],
  TO: ['Tocantins', 'o'],
}

/** "pelo Acre", "por Alagoas", "pela Bahia". */
export function peloEstado(uf: string): string {
  const e = ESTADOS[uf]
  if (!e) return `por ${uf}`
  return `${e[1] ? `pel${e[1]}` : 'por'} ${e[0]}`
}
/** "do Acre", "de Alagoas", "da Bahia". */
export function doEstado(uf: string): string {
  const e = ESTADOS[uf]
  return e ? `d${e[1] || 'e'} ${e[0]}` : `de ${uf}`
}

/**
 * A linha abaixo do nome no certificado. `emExercicio` é o da data oficial do prêmio; `sexo` é o campo da fonte,
 * 'F' ou 'M'. Quem não estava em exercício na data não sai como deputado em exercício, e sem o campo da fonte a
 * linha não supõe gênero.
 */
export function linhaDeCargo(p: { uf: string; partido: string; legislatura: number; emExercicio: boolean; sexo: string | null | undefined }): string {
  const mandato = `${peloEstado(p.uf)} na ${p.legislatura}ª Legislatura, ${p.partido}`
  if (!p.emExercicio) return `Exerceu o mandato ${mandato}`
  const sexo = p.sexo?.trim().toUpperCase()
  if (sexo === 'F') return `Deputada Federal ${peloEstado(p.uf)}, ${p.partido}`
  if (sexo === 'M') return `Deputado Federal ${peloEstado(p.uf)}, ${p.partido}`
  return `Mandato ${mandato}`
}

export const escapar = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

// ─── Plenário ───────────────────────────────────────────────────────────────

const LARGURA_RAIO = 11
const CORREDOR = 12.6
const LUGARES = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5]
const INTERNO = 44
const EXTERNO = 120
const FILEIRA = 4
const FOLGA_CADEIRA = 0.9
const FOLGA_ESTADO = 3
const SIGLA = { x: 135, y: 130 }

const arred = (n: number) => Math.round(n * 100) / 100
const ponto = (r: number, g: number): string => {
  const t = ((g - 90) * Math.PI) / 180
  return `${arred(120 + r * Math.cos(t))} ${arred(120 + r * Math.sin(t))}`
}
const abertura = (d: number, r: number) => (Math.asin(d / r) * 180) / Math.PI

const INICIO = new Map<string, number>()
{
  let ang = CORREDOR / 2
  for (const r of REGIOES) {
    for (const uf of r.ufs) { INICIO.set(uf, ang); ang += LARGURA_RAIO }
    ang += CORREDOR
  }
}

/** As cadeiras de uma bancada num caminho só, de dentro para fora. */
export function cadeirasDaBancada(uf: string): string {
  const ini = INICIO.get(uf) as number
  const fim = ini + LARGURA_RAIO
  let resta = CADEIRAS[uf]
  let d = ''
  for (let f = 0; f < LUGARES.length && resta > 0; f++) {
    const ocupadas = Math.min(LUGARES[f], resta)
    resta -= ocupadas
    const r0 = INTERNO + f * FILEIRA + FOLGA_CADEIRA / 2
    const r1 = r0 + FILEIRA - FOLGA_CADEIRA
    const passo = (LARGURA_RAIO - 2 * abertura((FOLGA_ESTADO - FOLGA_CADEIRA) / 2, (r0 + r1) / 2)) / LUGARES[f]
    const d0 = abertura(FOLGA_CADEIRA / 2, r0)
    const d1 = abertura(FOLGA_CADEIRA / 2, r1)
    for (let i = 0; i < ocupadas; i++) {
      const a = (ini + fim - ocupadas * passo) / 2 + i * passo
      const b = a + passo
      d += `M${ponto(r0, a + d0)}L${ponto(r1, a + d1)}L${ponto(r1, b - d1)}L${ponto(r0, b - d0)}Z`
    }
  }
  return d
}

/** Raio inteiro, da primeira à 19ª fileira: igual para 8 ou 70 cadeiras. */
function trilho(uf: string): string {
  const ini = INICIO.get(uf) as number
  const fim = ini + LARGURA_RAIO
  const d = (r: number) => abertura(0.6, r)
  return `M${ponto(INTERNO, ini + d(INTERNO))}L${ponto(EXTERNO, ini + d(EXTERNO))}` +
    `A${EXTERNO} ${EXTERNO} 0 0 1 ${ponto(EXTERNO, fim - d(EXTERNO))}L${ponto(INTERNO, fim - d(INTERNO))}` +
    `A${INTERNO} ${INTERNO} 0 0 0 ${ponto(INTERNO, ini + d(INTERNO))}Z`
}

/** Estados que disputaram a categoria. */
function ambito(d: DadosCertificado): { ufs: string[]; regiao: string | null } {
  if (d.categoria.eixo === 'estado') return { ufs: [], regiao: null }
  if (d.categoria.eixo === 'regiao') {
    const r = REGIOES.find((x) => x.ufs.includes(d.premiado.uf))
    return { ufs: r?.ufs ?? [], regiao: r?.nome ?? null }
  }
  return { ufs: [...INICIO.keys()], regiao: null }
}

/** Verde da marca clareado até `p`% de branco, em cor chapada: impressora de escritório não achata transparência. */
const tapete = (p: number) =>
  '#' + [0x0b, 0x6b, 0x3a].map((c) => Math.round(c + ((255 - c) * p) / 100).toString(16).padStart(2, '0')).join('')

export function plenario(d: DadosCertificado): string {
  const dentro = new Set(ambito(d).ufs)
  const ufs = [...INICIO.keys()]
  const premiada = d.premiado.uf
  const claro = tapete(56)
  const fraco = tapete(24)
  const cor = (uf: string) => (uf === premiada ? '#fff' : dentro.has(uf) ? claro : fraco)
  const siglas = ufs.map((uf) => {
    const t = (((INICIO.get(uf) as number) + LARGURA_RAIO / 2 - 90) * Math.PI) / 180
    const eh = uf === premiada
    const corpo = eh ? 12 : 8.4
    return `<text x="${arred(120 + SIGLA.x * Math.cos(t))}" y="${arred(120 + SIGLA.y * Math.sin(t) + corpo * 0.343)}"` +
      ` font-size="${corpo}" fill="${eh ? '#fff' : dentro.has(uf) ? tapete(80) : tapete(62)}">${uf}</text>`
  }).join('')
  return `<svg class="plenario" xmlns="http://www.w3.org/2000/svg" viewBox="-25 -16 290 272" aria-hidden="true">` +
    `<path d="${ufs.map(trilho).join('')}" fill="#074f2a"/>` +
    ufs.map((uf) => `<path d="${cadeirasDaBancada(uf)}" fill="${cor(uf)}"/>`).join('') +
    (INICIO.has(premiada) ? `<path d="${trilho(premiada)}" fill="none" stroke="#fff" stroke-width="1.3"/>` : '') +
    `<g class="estreita" text-anchor="middle">${siglas}</g>` +
    `<text class="estreita" x="120" y="131" font-size="50" text-anchor="middle" fill="#fff">1º</text>` +
    `<text class="estreita" x="120" y="147" font-size="14" text-anchor="middle" fill="#fff">lugar</text></svg>`
}

export function legendaDoPlenario(d: DadosCertificado): string {
  const n = CADEIRAS[d.premiado.uf]
  const { regiao } = ambito(d)
  const base = 'As 513 cadeiras da Câmara, por estado.'
  if (!n) return base
  return regiao
    ? `${base} Em tom claro, as da Região ${regiao}; em branco, as ${n} ${doEstado(d.premiado.uf)}.`
    : `${base} Em branco, as ${n} ${doEstado(d.premiado.uf)}.`
}

// ─── QR ─────────────────────────────────────────────────────────────────────

/**
 * QR em curvas, sem moldura: os 4 módulos de silêncio são o branco que a página deixa em volta. Correção M: o
 * endereço cabe na versão 5 (37 módulos), e módulo maior lê melhor no papel do que correção mais alta.
 */
export function qr(url: string): string {
  const { size, data } = QRCode.create(url, { errorCorrectionLevel: 'M' }).modules
  let d = ''
  for (let l = 0; l < size; l++) {
    for (let c = 0; c < size; c++) {
      if (!data[l * size + c]) continue
      let f = c
      while (f + 1 < size && data[l * size + f + 1]) f++
      d += `M${c} ${l}h${f - c + 1}v1.01h-${f - c + 1}z`
      c = f
    }
  }
  return `<svg class="qr" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="QR code do endereço de verificação"><path d="${d}" fill="#0b1220"/></svg>`
}

// ─── Medida do texto ────────────────────────────────────────────────────────

/** Avanços da Archivo 700 a 76%, em milésimos do corpo, para caber sem abrir o navegador. */
const AVANCOS = new Map(('A569 B564 C585 D587 E533 F475 G627 H592 I256 J479 K580 L468 M736 N595 O630 P543 Q630 R578 S530 T518 U585 V546 W787 X562 Y560 Z528 ' +
  'a475 b483 c458 d483 e471 f276 g467 h478 i225 j223 k465 l224 m715 n478 o483 p483 q483 r303 s432 t280 u478 v427 w649 x458 y425 z417 ' +
  "0481 1443 2479 3481 4472 5484 6481 7452 8474 9480 .243 ,243 -274 '213 (354 )354 ª329 º319")
  .split(' ').map((x) => [x[0], Number(x.slice(1))] as const))

/** Largura do texto em corpos (em). */
export const largura = (s: string) => [...s].reduce((n, c) =>
  n + (c === ' ' ? 149 : AVANCOS.get(c) ?? AVANCOS.get(c.normalize('NFD')[0]) ?? 640), 0) / 1000

/**
 * Corpo e linhas para o texto caber em `mm`: uma linha até o corpo `minimo`; abaixo dele, duas, quebradas onde
 * a mais comprida fica menor. Nada é cortado: nome fora do comum diminui.
 */
export function caber(texto: string, mm: number, maximo: number, minimo: number): { corpo: number; linhas: string[] } {
  const limpo = texto.trim().replace(/\s+/g, ' ')
  const uma = (mm * 0.985) / largura(limpo)
  const palavras = limpo.split(' ')
  if (uma >= minimo || palavras.length < 2) return { corpo: arred(Math.min(maximo, uma)), linhas: [limpo] }
  let melhor = { maior: Infinity, linhas: [limpo] }
  for (let i = 1; i < palavras.length; i++) {
    const linhas = [palavras.slice(0, i).join(' '), palavras.slice(i).join(' ')]
    const maior = Math.max(...linhas.map(largura))
    if (maior < melhor.maior) melhor = { maior, linhas }
  }
  return { corpo: arred(Math.min(maximo * 0.8, (mm * 0.985) / melhor.maior)), linhas: melhor.linhas }
}
