import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { PESOS } from '../src/calculo/indice'
import { COLUNAS } from '../src/rankings/csv'

const WEB = '../../web/src/lib'
const temSite = existsSync('../web/src/lib/types.ts')

test('contrato: a cópia do site é igual à da API', { skip: !temSite }, () => {
  const corpo = (caminho: string) => {
    const t = readFileSync(caminho, 'utf8')
    const i = t.indexOf('export type Fase')
    assert.ok(i >= 0, `${caminho} sem o contrato`)
    const fim = t.indexOf('// fim do contrato')
    return t.slice(i, fim < 0 ? undefined : fim).trim()
  }
  assert.equal(corpo('../web/src/lib/types.ts'), corpo('src/contrato.ts'))
})

// Importação por variável: o tsc da API não precisa entender os arquivos do site.
const doSite = async (arquivo: string) => await import(`${WEB}/${arquivo}`) as Record<string, unknown>

test('planilha: o dicionário da página de dados tem as mesmas colunas, na mesma ordem', { skip: !temSite }, async () => {
  const { COLUNAS_DADOS } = await doSite('dados.ts') as { COLUNAS_DADOS: { chave: string }[] }
  assert.deepEqual(COLUNAS_DADOS.map((c) => c.chave), COLUNAS.map((c) => c.chave))
})

test('pesos: o que o site anuncia é o que o cálculo usa', { skip: !temSite }, async () => {
  const { DIMENSOES } = await doSite('dimensoes.ts') as { DIMENSOES: { chave: keyof typeof PESOS; peso: number }[] }
  assert.deepEqual(Object.fromEntries(DIMENSOES.map((d) => [d.chave, d.peso])), Object.fromEntries(Object.entries(PESOS).map(([k, v]) => [k, Math.round(v * 100)])))
  assert.equal(Object.values(PESOS).reduce((a, v) => a + v, 0).toFixed(6), '1.000000')
})
