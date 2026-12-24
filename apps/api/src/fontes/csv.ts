/**
 * Leitor de CSV em fluxo para os arquivos da Câmara: separador `;`, campos entre
 * aspas, aspas dobradas dentro do campo, quebra de linha dentro do campo e BOM.
 */
export async function* lerCsv(origem: AsyncIterable<Buffer | string>): AsyncGenerator<Record<string, string>> {
  const decodificador = new TextDecoder('utf-8')
  let cabecalho: string[] | null = null
  let campo = ''
  let linha: string[] = []
  let entreAspas = false
  let aspaPendente = false
  let primeiro = true

  const fecharLinha = (): Record<string, string> | null => {
    linha.push(campo)
    campo = ''
    const l = linha
    linha = []
    if (l.length === 1 && l[0] === '') return null
    if (!cabecalho) {
      cabecalho = l
      return null
    }
    if (l.length !== cabecalho.length) {
      throw new Error(`CSV: linha com ${l.length} campos, cabeçalho com ${cabecalho.length} (começa em "${l[0]?.slice(0, 40)}")`)
    }
    const r: Record<string, string> = {}
    for (let i = 0; i < l.length; i++) r[cabecalho[i]] = l[i]
    return r
  }

  for await (const pedaco of origem) {
    let texto = typeof pedaco === 'string' ? pedaco : decodificador.decode(pedaco, { stream: true })
    if (primeiro && texto.length > 0) {
      texto = texto.replace(/^\uFEFF/, '')
      primeiro = false
    }
    let inicio = 0
    for (let i = 0; i < texto.length; i++) {
      const c = texto.charCodeAt(i)
      if (aspaPendente) {
        // Aspa lida dentro do campo: outra aspa é literal; qualquer outra coisa fecha o campo.
        aspaPendente = false
        if (c === 34) {
          campo += '"'
          inicio = i + 1
          continue
        }
        entreAspas = false
        inicio = i
      }
      if (entreAspas) {
        if (c === 34) {
          campo += texto.slice(inicio, i)
          aspaPendente = true
          inicio = i + 1
        }
        continue
      }
      if (c === 34 && campo === '' && i === inicio) {
        entreAspas = true
        inicio = i + 1
      } else if (c === 59) {
        campo += texto.slice(inicio, i)
        linha.push(campo)
        campo = ''
        inicio = i + 1
      } else if (c === 10 || c === 13) {
        campo += texto.slice(inicio, i)
        inicio = i + 1
        if (c === 13) continue
        const r = fecharLinha()
        if (r) yield r
      }
    }
    if (!aspaPendente) campo += texto.slice(inicio)
  }
  if (entreAspas && !aspaPendente) throw new Error('CSV: arquivo terminou dentro de um campo entre aspas')
  if (campo !== '' || linha.length > 0) {
    const r = fecharLinha()
    if (r) yield r
  }
}

export const inteiro = (v: string | undefined): number | null => (v && /^-?\d+$/.test(v.trim()) ? Number(v) : null)
export const vazioNulo = (v: string | undefined): string | null => (v && v.trim() !== '' ? v.trim() : null)
/** Id no fim de um endereço da API (`.../proposicoes/2355879`). */
export const idDaUri = (v: string | undefined): number | null => {
  const m = v?.match(/\/(\d+)\/?$/)
  return m ? Number(m[1]) : null
}
