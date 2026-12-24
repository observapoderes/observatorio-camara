/**
 * Cliente HTTP educado para as fontes da Câmara.
 *
 * Um cliente por job: no máximo `simultaneos` pedidos abertos, `intervaloMs` entre
 * dois inícios, novas tentativas com espera crescente e parada total depois de
 * falhas seguidas. A Câmara não publica limite de uso; o ritmo é nosso.
 */
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { gunzipSync, gzipSync } from 'node:zlib'

export class FonteIndisponivel extends Error {}
export class RespostaDefinitiva extends Error {
  constructor(readonly status: number, url: string) {
    super(`HTTP ${status} em ${url}`)
  }
}

export interface OpcoesCliente {
  /** Pasta do cache em disco das respostas. Sem ela, nada é guardado. */
  pastaCache?: string
  simultaneos?: number
  intervaloMs?: number
  tentativas?: number
  prazoMs?: number
  /** Pedidos seguidos que podem falhar por completo antes de o cliente desistir da fonte. */
  falhasSeguidas?: number
  buscar?: typeof fetch
  esperar?: (ms: number) => Promise<void>
}

export interface Resposta {
  corpo: string
  total: number | null
}

export interface OpcoesPedido {
  /** Aceita a cópia em disco com até esta idade. Zero: sempre busca. */
  maxIdadeMs?: number
  /** Limpa o corpo antes de guardar e de devolver (dado sensível que a fonte manda e o projeto não usa). */
  limpar?: (corpo: string) => string
  /** Lança erro se o corpo não for o esperado (página de manutenção com HTTP 200, por exemplo). Roda antes de guardar em disco. */
  validar?: (corpo: string) => void
}

/** Nenhuma resposta da Câmara passa de poucos megabytes; acima disto algo está errado e não vale encher a memória. */
const MAXIMO_BYTES = 40 * 1024 * 1024

async function lerTexto(r: Response, url: string): Promise<string> {
  if (!r.body) return r.text()
  const partes: Uint8Array[] = []
  let total = 0
  const leitor = r.body.getReader()
  for (;;) {
    const { done, value } = await leitor.read()
    if (done) return new TextDecoder().decode(Buffer.concat(partes))
    total += value.byteLength
    if (total > MAXIMO_BYTES) {
      await leitor.cancel()
      throw new Error(`resposta grande demais em ${url}`)
    }
    partes.push(value)
  }
}

const dormir = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export class Cliente {
  private abertos = 0
  private readonly fila: (() => void)[] = []
  private proximoInicio = 0
  private falhas = 0
  private readonly o: Required<Omit<OpcoesCliente, 'pastaCache'>> & { pastaCache?: string }
  readonly contagem = { rede: 0, cache: 0, repetidos: 0 }

  constructor(opcoes: OpcoesCliente = {}) {
    this.o = {
      simultaneos: 2, intervaloMs: 350, tentativas: 5, prazoMs: 60_000, falhasSeguidas: 5,
      buscar: fetch, esperar: dormir, ...opcoes,
    }
  }

  async json<T>(url: string, opcoes: OpcoesPedido = {}): Promise<T> {
    return JSON.parse((await this.obter(url, opcoes)).corpo) as T
  }

  async texto(url: string, opcoes: OpcoesPedido = {}): Promise<string> {
    return (await this.obter(url, opcoes)).corpo
  }

  /** Corpo e, quando a fonte informa, o total de itens da consulta (`X-Total-Count`). */
  async obter(url: string, { maxIdadeMs = 0, limpar, validar }: OpcoesPedido = {}): Promise<Resposta> {
    const arquivo = this.arquivoDe(url)
    if (arquivo && maxIdadeMs > 0) {
      const guardado = await this.lerCache(arquivo, maxIdadeMs)
      if (guardado !== null) {
        this.contagem.cache++
        return guardado
      }
    }
    const crua = await this.comVaga(() => this.pedir(url))
    validar?.(crua.corpo)
    const resposta = limpar ? { ...crua, corpo: limpar(crua.corpo) } : crua
    if (arquivo) await this.gravarCache(arquivo, resposta)
    return resposta
  }

  /** Apaga a cópia em disco de respostas que se mostraram erradas depois de lidas, para a próxima tentativa ir à fonte. */
  async esquecer(urls: Iterable<string>): Promise<void> {
    for (const url of urls) {
      const arquivo = this.arquivoDe(url)
      if (arquivo) await rm(arquivo, { force: true })
    }
  }

  private arquivoDe(url: string): string | null {
    if (!this.o.pastaCache) return null
    const h = createHash('sha1').update(url).digest('hex')
    return join(this.o.pastaCache, h.slice(0, 2), `${h}.gz`)
  }

  private async lerCache(arquivo: string, maxIdadeMs: number): Promise<Resposta | null> {
    try {
      const { mtimeMs } = await stat(arquivo)
      if (Date.now() - mtimeMs > maxIdadeMs) return null
      return JSON.parse(gunzipSync(await readFile(arquivo)).toString('utf8')) as Resposta
    } catch {
      return null
    }
  }

  private async gravarCache(arquivo: string, resposta: Resposta): Promise<void> {
    await mkdir(dirname(arquivo), { recursive: true })
    const temporario = `${arquivo}.${randomUUID()}.tmp`
    await writeFile(temporario, gzipSync(JSON.stringify(resposta)))
    await rename(temporario, arquivo)
  }

  private async comVaga<T>(f: () => Promise<T>): Promise<T> {
    if (this.abertos >= this.o.simultaneos) await new Promise<void>((r) => this.fila.push(r))
    else this.abertos++
    try {
      return await f()
    } finally {
      const proximo = this.fila.shift()
      if (proximo) proximo()
      else this.abertos--
    }
  }

  private async ritmo(): Promise<void> {
    const agora = Date.now()
    const inicio = Math.max(agora, this.proximoInicio)
    this.proximoInicio = inicio + this.o.intervaloMs
    if (inicio > agora) await this.o.esperar(inicio - agora)
  }

  private async pedir(url: string): Promise<Resposta> {
    let ultimo = ''
    for (let tentativa = 1; tentativa <= this.o.tentativas; tentativa++) {
      if (this.falhas >= this.o.falhasSeguidas) {
        throw new FonteIndisponivel(`fonte recusou ${this.falhas} pedidos seguidos; coleta interrompida antes de ${url}`)
      }
      await this.ritmo()
      let espera = Math.min(2 ** tentativa * 1000, 60_000)
      try {
        const r = await this.o.buscar(url, { signal: AbortSignal.timeout(this.o.prazoMs), headers: { Accept: '*/*' }, redirect: 'error' })
        this.contagem.rede++
        if (r.ok) {
          const corpo = await lerTexto(r, url)
          this.falhas = 0
          const total = r.headers.get('x-total-count')
          return { corpo, total: total && /^\d+$/.test(total) ? Number(total) : null }
        }
        await r.body?.cancel()
        // 4xx (fora 408 e 429) não melhora repetindo.
        if (r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408) {
          this.falhas = 0
          throw new RespostaDefinitiva(r.status, url)
        }
        ultimo = `HTTP ${r.status}`
        // O cabeçalho vem até em resposta 200 na Câmara; só vale quando houve recusa.
        const pedida = Number(r.headers.get('retry-after'))
        if (pedida > 0) espera = Math.max(espera, Math.min(pedida, 300) * 1000)
      } catch (err) {
        if (err instanceof RespostaDefinitiva) throw err
        ultimo = err instanceof Error ? err.message : String(err)
      }
      this.contagem.repetidos++
      if (tentativa < this.o.tentativas) await this.o.esperar(espera)
    }
    this.falhas++
    throw new Error(`${url}: ${ultimo} depois de ${this.o.tentativas} tentativas`)
  }
}
