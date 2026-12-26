/** `operacao/backup.sh`: o prazo das cópias do banco da newsletter vale mesmo quando outra etapa da cópia falha. */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'operacao', 'backup.sh')
const DIA = 24 * 3_600_000

// O pacote público do código não leva a pasta de operação: sem o script, não há o que testar.
test('backup: cópia da newsletter com mais de 14 dias some antes de tudo, mesmo com a cópia de rankings falhando', { skip: !existsSync(SCRIPT) }, () => {
  const raiz = mkdtempSync(join(tmpdir(), 'backup-'))
  try {
    const dados = join(raiz, 'dados')
    const copias = join(dados, 'backups', 'newsletter')
    mkdirSync(copias, { recursive: true })
    mkdirSync(join(raiz, 'producao', 'apps', 'api'), { recursive: true })
    // No lugar do Node, um programa que falha: a primeira cópia (rankings) não sai, e o script para ali.
    const falso = join(raiz, 'node-falso')
    writeFileSync(falso, '#!/bin/sh\nexit 1\n')
    chmodSync(falso, 0o755)
    const copia = (nome: string, dias: number): string => {
      const arquivo = join(copias, nome)
      writeFileSync(arquivo, 'x')
      const quando = new Date(Date.now() - dias * DIA)
      utimesSync(arquivo, quando, quando)
      return arquivo
    }
    const vencida = copia('newsletter-20261101-054500.db.gz', 15)
    const valida = copia('newsletter-20261113-054500.db.gz', 13)

    const r = spawnSync('bash', [SCRIPT], { env: { PATH: process.env.PATH ?? '', PRODUCAO: join(raiz, 'producao'), DADOS_DIR: dados, NODE: falso }, encoding: 'utf8' })
    assert.notEqual(r.status, 0, 'a cópia de rankings falhou, e o script acusa')
    assert.equal(existsSync(join(dados, 'backups', 'rankings')), true, 'o script chegou a rodar')
    assert.equal(existsSync(vencida), false, 'a cópia vencida some mesmo com a falha')
    assert.equal(existsSync(valida), true, 'a cópia dentro do prazo fica')
  } finally {
    rmSync(raiz, { recursive: true, force: true })
  }
})
