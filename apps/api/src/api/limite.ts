/**
 * Limite de pedidos em memória: janela fixa por chave, que se esvazia sozinha.
 * Nenhum endereço de visitante vai para disco; reiniciar o processo zera tudo.
 */
export function criarLimitePorJanela(max: number, janelaMs: number, tetoChaves = 50_000) {
  const janelas = new Map<string, { inicio: number; n: number }>()
  let ultimaLimpeza = Date.now()
  return function permitir(chave: string, agora = Date.now()): boolean {
    if (agora - ultimaLimpeza >= janelaMs || janelas.size > tetoChaves) {
      for (const [k, j] of janelas) if (agora - j.inicio >= janelaMs) janelas.delete(k)
      if (janelas.size > tetoChaves) janelas.clear()
      ultimaLimpeza = agora
    }
    const j = janelas.get(chave)
    if (!j || agora - j.inicio >= janelaMs) {
      janelas.set(chave, { inicio: agora, n: 1 })
      return true
    }
    j.n += 1
    return j.n <= max
  }
}

/** Em IPv6 o assinante recebe um bloco inteiro, de /64 a /56: a chave é a rede /56, não o endereço. */
export function redeDoIp(ip: string): string {
  if (!ip.includes(':')) return ip
  if (ip.includes('.')) return ip.slice(ip.lastIndexOf(':') + 1)
  const [a = '', b = ''] = ip.toLowerCase().split('::')
  const A = a ? a.split(':') : []
  const B = b ? b.split(':') : []
  const grupos = ip.includes('::') ? [...A, ...Array<string>(Math.max(0, 8 - A.length - B.length)).fill('0'), ...B] : A
  const rede = [...grupos.slice(0, 3), (Number.parseInt(grupos[3] || '0', 16) & 0xff00).toString(16)]
  return `${rede.map((g) => g.replace(/^0+(?=.)/, '')).join(':')}::/56`
}

export interface RespostaGuardada { corpo: Uint8Array<ArrayBuffer>; cabecalhos: Record<string, string> }

/** Respostas prontas em memória, com prazo e teto de bytes: a pergunta repetida não volta ao banco. */
export function criarMemoria(prazoMs: number, tetoBytes: number) {
  const guardadas = new Map<string, RespostaGuardada & { ate: number }>()
  let bytes = 0
  const tirar = (chave: string) => {
    const g = guardadas.get(chave)
    if (g && guardadas.delete(chave)) bytes -= g.corpo.byteLength
  }
  return {
    ler(chave: string, agora = Date.now()): RespostaGuardada | null {
      const g = guardadas.get(chave)
      if (!g) return null
      if (g.ate <= agora) {
        tirar(chave)
        return null
      }
      // Volta para o fim da fila: sai primeiro a que ninguém pede.
      guardadas.delete(chave)
      guardadas.set(chave, g)
      return g
    },
    guardar(chave: string, r: RespostaGuardada, agora = Date.now()): void {
      if (r.corpo.byteLength > tetoBytes / 4) return
      tirar(chave)
      guardadas.set(chave, { ...r, ate: agora + prazoMs })
      bytes += r.corpo.byteLength
      while (bytes > tetoBytes) tirar(guardadas.keys().next().value!)
    },
  }
}
