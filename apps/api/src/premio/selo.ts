/**
 * Selo de integridade do certificado: HMAC-SHA256, com um segredo que fica fora do banco, sobre o código, o SHA-256
 * do PDF e os dados gravados na emissão. Quem altera o registro no banco sem o segredo não consegue refazer o selo,
 * e a consulta passa a responder que o registro foi adulterado.
 *
 * O segredo vem de um arquivo indicado por CERT_SEGREDO_ARQUIVO, nunca de valor posto em variável, e o arquivo tem
 * de ser só do dono (permissão 600). Sem ele, emissão e consulta funcionam sem selo.
 */
import { createHmac, timingSafeEqual } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'

export const VARIAVEL_DO_SEGREDO = 'CERT_SEGREDO_ARQUIVO'
const MINIMO = 32

/** `segredo` nulo quer dizer sem selo; `aviso` diz por quê, sem repetir caminho nem conteúdo do arquivo. */
export interface SegredoDoSelo { segredo: string | null; aviso: string | null }

export function lerSegredoDoSelo(env: Record<string, string | undefined> = process.env): SegredoDoSelo {
  const sem = (motivo: string): SegredoDoSelo => ({ segredo: null, aviso: `${motivo}: certificados emitidos e consultados sem selo` })
  const arquivo = env[VARIAVEL_DO_SEGREDO]?.trim()
  if (!arquivo) return sem(`sem ${VARIAVEL_DO_SEGREDO}`)
  let conteudo: string
  try {
    if (statSync(arquivo).mode & 0o077) return sem(`o arquivo de ${VARIAVEL_DO_SEGREDO} está aberto a outros usuários (use a permissão 600) e foi ignorado`)
    conteudo = readFileSync(arquivo, 'utf8').trim()
  } catch {
    return sem(`o arquivo de ${VARIAVEL_DO_SEGREDO} não existe ou não pode ser lido`)
  }
  if (conteudo.length < MINIMO) return sem(`o segredo de ${VARIAVEL_DO_SEGREDO} tem menos de ${MINIMO} caracteres e foi ignorado`)
  return { segredo: conteudo, aviso: null }
}

/** O que o selo cobre de um certificado, como está gravado, letra por letra. */
export interface Selado { codigo: string; pdfSha256: string; dados: string }

/** O selo de um certificado: amarra o código ao SHA-256 do PDF e aos dados. Código e SHA-256 não contêm ":". */
export const selar = (segredo: string, c: Selado): string =>
  createHmac('sha256', segredo).update(`certificado:${c.codigo}:${c.pdfSha256}:${c.dados}`, 'utf8').digest('hex')

/** Selo ausente não confere. A comparação leva o mesmo tempo qualquer que seja a diferença. */
export function conferirSelo(segredo: string, c: Selado, selo: string | null): boolean {
  if (!selo) return false
  const esperado = Buffer.from(selar(segredo, c), 'utf8')
  const gravado = Buffer.from(selo, 'utf8')
  return esperado.length === gravado.length && timingSafeEqual(esperado, gravado)
}
