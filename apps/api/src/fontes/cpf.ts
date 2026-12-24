/**
 * Retirada de CPF. A Câmara publica alguns em campos próprios, em razão social de microempreendedor e no meio de
 * ementas (pedido de quebra de sigilo, por exemplo). Nada disso vai para o disco nem para o banco.
 */

export const MARCA = '[CPF retirado]'

/** Onze dígitos isolados, com ou sem pontuação, ou dez (o zero à esquerda some em planilha). Código com mais dígitos não casa. */
const CANDIDATO = /(?<!\d|\d[./-])\d{3}[. ]?\d{3}[. ]?\d{3}[-. ]?\d{2}(?!\d|[./-]\d)|(?<![\w./-])\d{10}(?!\w|[./-]\d)/g

export function cpfValido(texto: string): boolean {
  const d = [...texto.replace(/\D/g, '').padStart(11, '0')].map(Number)
  if (d.length !== 11 || d.every((x) => x === d[0])) return false
  return [9, 10].every((k) => (d.slice(0, k).reduce((soma, x, i) => soma + x * (k + 1 - i), 0) * 10) % 11 % 10 === d[k])
}

/** Troca por uma marca o CPF com dígito verificador certo que estiver solto no texto. */
export const textoSemCpf = (texto: string): string => texto.replace(CANDIDATO, (n) => (cpfValido(n) ? MARCA : n))

/** O mesmo em cada texto de um JSON, sem tocar nos números. */
export const jsonSemCpf = (json: string): string => json.replace(/"(?:[^"\\]|\\.)*"/g, textoSemCpf)
