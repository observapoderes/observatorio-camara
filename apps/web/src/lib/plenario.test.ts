import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ALTURA_FILEIRA,
  CADEIRAS_POR_UF,
  LARGURA_RAIO,
  LUGARES_POR_FILEIRA,
  ORDEM_UFS,
  RAIO_EXTERNO,
  RAIO_INTERNO,
  TOTAL_CADEIRAS,
  angulosDaUf,
  caminhoCadeira,
  caminhoRaio,
  caminhosDasCadeiras,
  distribuirCadeiras,
  fileiraDaCadeira,
  fileirasDaUf,
  fimDaBancada,
  posicaoSigla,
} from './plenario'

const soma = (n: readonly number[]) => n.reduce((s, v) => s + v, 0)
/** Cantos de uma cadeira ("M x yL x yL x yL x yZ"). */
const cantos = (d: string) => d.slice(1, -1).split('L').map((p) => p.split(' ').map(Number) as [number, number])
const polar = ([x, y]: [number, number]) => ({ r: Math.hypot(x - 120, y - 120), g: ((Math.atan2(y - 120, x - 120) * 180) / Math.PI + 450) % 360 })

test('513 cadeiras em 27 UFs, entre 8 e 70 cada uma', () => {
  assert.equal(TOTAL_CADEIRAS, 513)
  assert.equal(ORDEM_UFS.length, 27)
  assert.deepEqual(Object.keys(CADEIRAS_POR_UF).sort(), ORDEM_UFS.slice().sort())
  const n = Object.values(CADEIRAS_POR_UF)
  assert.equal(Math.min(...n), 8)
  assert.equal(Math.max(...n), 70)
  assert.equal(n.filter((v) => v === 8).length, 11)
  assert.equal(CADEIRAS_POR_UF.SP, 70)
  assert.equal(CADEIRAS_POR_UF.MG, 53)
})

test('ângulos: começa em 6,3°, cada raio tem 11° e o círculo fecha em 360°', () => {
  assert.equal(angulosDaUf('MA').ini, 6.3)
  for (const uf of ORDEM_UFS) assert.ok(Math.abs(angulosDaUf(uf).fim - angulosDaUf(uf).ini - LARGURA_RAIO) < 1e-9)
  assert.ok(Math.abs(angulosDaUf('ES').ini - angulosDaUf('BA').fim - 12.6) < 1e-9)
  assert.ok(Math.abs(angulosDaUf('TO').fim + 6.3 - 360) < 1e-9)
  for (let i = 1; i < ORDEM_UFS.length; i++) assert.ok(angulosDaUf(ORDEM_UFS[i]).ini >= angulosDaUf(ORDEM_UFS[i - 1]).fim - 1e-9)
  assert.throws(() => angulosDaUf('XX'))
})

test('fileiras: a menor bancada enche 4 e a maior enche as 19', () => {
  assert.equal(soma(LUGARES_POR_FILEIRA), 70)
  assert.equal(ALTURA_FILEIRA, 4)
  assert.deepEqual(fileirasDaUf('AC'), [2, 2, 2, 2])
  assert.deepEqual(fileirasDaUf('SP'), [...LUGARES_POR_FILEIRA])
  assert.deepEqual(fileirasDaUf('AL'), [2, 2, 2, 2, 1])
  for (const uf of ORDEM_UFS) {
    const f = fileirasDaUf(uf)
    assert.equal(soma(f), CADEIRAS_POR_UF[uf])
    f.slice(0, -1).forEach((n, i) => assert.equal(n, LUGARES_POR_FILEIRA[i]))
  }
})

test('o comprimento do raio segue a bancada', () => {
  assert.equal(fimDaBancada('SP'), RAIO_EXTERNO)
  assert.equal(fimDaBancada('DF'), RAIO_INTERNO + 16)
  const porTamanho = ORDEM_UFS.slice().sort((a, b) => CADEIRAS_POR_UF[a] - CADEIRAS_POR_UF[b])
  for (let i = 1; i < porTamanho.length; i++) {
    const [a, b] = [porTamanho[i - 1], porTamanho[i]]
    if (CADEIRAS_POR_UF[a] < CADEIRAS_POR_UF[b]) assert.ok(fimDaBancada(a) < fimDaBancada(b), `${a} e ${b}`)
    else assert.equal(fimDaBancada(a), fimDaBancada(b))
  }
})

test('cada cadeira fica dentro do raio da sua UF e nenhuma encosta na vizinha', () => {
  let total = 0
  for (const uf of ORDEM_UFS) {
    const { ini, fim } = angulosDaUf(uf)
    const caminhos = caminhosDasCadeiras(uf)
    assert.equal(caminhos.length, CADEIRAS_POR_UF[uf])
    total += caminhos.length
    let anterior = { fileira: -1, fim: 0 }
    caminhos.forEach((d, i) => {
      assert.ok(!/NaN|Infinity/.test(d))
      const pts = cantos(d).map(polar)
      assert.equal(pts.length, 4)
      for (const p of pts) {
        assert.ok(p.g > ini && p.g < fim, `${uf} ${i} fora do ângulo`)
        assert.ok(p.r > RAIO_INTERNO && p.r < RAIO_EXTERNO, `${uf} ${i} fora do raio`)
      }
      const fileira = fileiraDaCadeira(uf, i)
      const comeco = Math.min(...pts.map((p) => p.g))
      if (fileira === anterior.fileira) assert.ok(comeco > anterior.fim, `${uf} ${i} encosta na anterior`)
      anterior = { fileira, fim: Math.max(...pts.map((p) => p.g)) }
    })
  }
  assert.equal(total, 513)
  assert.equal(caminhoCadeira('SP', 69), caminhosDasCadeiras('SP')[69])
  assert.throws(() => caminhoCadeira('AC', 8))
})

test('alvo de toque: igual para 8 e 70 cadeiras, com 24 px ou mais em tela de 360 px', () => {
  // Gráfico de 328 px (360 menos as margens de 16) num quadro de 290. O alvo vai do raio 40 ao 140.
  const escala = 328 / 290
  const meio = Math.sin(((LARGURA_RAIO / 2) * Math.PI) / 180)
  const centroDoCirculo = 140 / (1 + meio)
  assert.ok(2 * centroDoCirculo * meio * escala >= 24)
  const comprimento = (uf: string) => (caminhoRaio(uf, 4, 20).match(/A(\S+) /g) ?? []).join()
  assert.equal(comprimento('AC'), comprimento('SP'))
})

test('siglas ficam dentro do quadro e fora do contorno do raio escolhido', () => {
  for (const uf of ORDEM_UFS) {
    // Sigla de 11 unidades de corpo em negrito: até 9 para cada lado e 4 para cima e para baixo.
    const { x, y } = posicaoSigla(uf)
    assert.ok(x - 9 >= -25 && x + 9 <= 265 && y - 4 >= -16 && y + 4 <= 256, uf)
    const perto = Math.hypot(Math.max(0, Math.abs(x - 120) - 9), Math.max(0, Math.abs(y - 120) - 4))
    assert.ok(perto > RAIO_EXTERNO + 2, `${uf} a ${perto.toFixed(1)}`)
  }
})

test('distribuição: por ordem, depois por nome; vaga vira null na ponta do raio', () => {
  const r = distribuirCadeiras('AC', [{ nome: 'Zélia' }, { nome: 'Ângela' }, { nome: 'Bruno' }])
  assert.deepEqual(r.map((c) => c?.nome ?? null), ['Ângela', 'Bruno', 'Zélia', null, null, null, null, null])
  const v = distribuirCadeiras('AC', [{ nome: 'A', ordem: 1 }, { nome: 'C', ordem: 0 }, { nome: 'B', ordem: 0 }])
  assert.deepEqual(v.slice(0, 3).map((c) => c?.nome), ['B', 'C', 'A'])
  assert.equal(distribuirCadeiras('SP', []).length, 70)
})

test('a marca usa as mesmas medidas do gráfico', async () => {
  const marca = await import(new URL('../../scripts/gerar-marca.mjs', import.meta.url).href)
  assert.deepEqual(marca.RAIOS.map((r: { uf: string }) => r.uf), ORDEM_UFS)
  for (const r of marca.RAIOS as { uf: string; inicio: number; fim: number; cadeiras: number; ate: number }[]) {
    const { ini, fim } = angulosDaUf(r.uf)
    assert.ok(Math.abs(r.inicio - ini) < 1e-9 && Math.abs(r.fim - fim) < 1e-9, r.uf)
    assert.equal(r.cadeiras, CADEIRAS_POR_UF[r.uf])
    assert.ok(Math.abs(r.ate - fimDaBancada(r.uf)) < 1e-9, r.uf)
  }
  assert.deepEqual(marca.LUGARES, [...LUGARES_POR_FILEIRA])
})
