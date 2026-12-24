/**
 * Coleta das fontes da Câmara para o banco local.
 *
 *   tsx src/runtime/node/coletar.ts [--etapas=lote,principais,deputados,presenca,discursos,despesas] [--sem-cache] [--lote-sem-rede]
 *
 * Pode ser interrompida e repetida: o que já veio dentro do prazo sai do disco.
 */
import { join } from 'node:path'
import { abrirFontes, caminhoFontes } from '../../fontes/banco'
import { API_URL, coletarDeputados, coletarDespesas, coletarDiscursos, coletarPrincipais, IDADE } from '../../fontes/api-camara'
import { Cliente } from '../../fontes/http'
import { ArquivoAusente, baixarSeMudou, coletarLote, COTA_URL, gravarCarteiras } from '../../fontes/lote'
import { coletarPresencaDoDia, diasDeSessaoDeliberativa, ligarCarteiras, PRAZO_PRESENCA_DIAS, PresencaIncompleta } from '../../fontes/presenca'
import { DIAS_FECHAMENTO_MINIMO, hojeBrasilia, legislatura, legislaturaCorrente, type Legislatura, type Relogio } from '../../services/legislatura'
import { ambiente, argumento, chamadoDireto, executar, tem } from './ambiente'

const ETAPAS = ['lote', 'principais', 'deputados', 'presenca', 'discursos', 'despesas'] as const
type Etapa = (typeof ETAPAS)[number]

export interface OpcoesColeta { etapas?: Etapa[]; semCache?: boolean; loteSemRede?: boolean }

const DIA_MS = 86_400_000
const diasEntre = (de: string, ate: string): number => (Date.parse(`${ate}T12:00:00Z`) - Date.parse(`${de}T12:00:00Z`)) / DIA_MS

/** Coleta uma legislatura até hoje (ou até o último dia dela). Falha na primeira etapa incompleta. */
export async function coletar(raiz: string, leg: Legislatura, relogio: Relogio, o: OpcoesColeta = {}): Promise<void> {
  const hoje = hojeBrasilia(relogio)
  const db = abrirFontes(caminhoFontes(raiz, leg.numero))
  const cliente = new Cliente({ pastaCache: join(raiz, 'cache', 'api') })
  const idade = (ms: number) => (o.semCache ? 0 : ms)
  // No fechamento, duas coletas iguais só provam que a fonte parou se cada uma for à fonte.
  const fechando = diasEntre(leg.fim, hoje) >= DIAS_FECHAMENTO_MINIMO - 1
  const recente = (ms: number) => (fechando ? 0 : idade(ms))
  const fim = hoje < leg.fim ? hoje : leg.fim
  const anoAtual = Number(fim.slice(0, 4))
  const anos = leg.anos.filter((a) => a <= anoAtual)
  const lote = join(raiz, 'cache', 'lote')
  // Arquivo do ano novo ou da legislatura nova demora alguns dias para aparecer; depois disso, ausência é defeito.
  const podeFaltar = (ano: number) => (ano === 0 ? diasEntre(leg.inicio, hoje) <= 60 : ano === anoAtual && diasEntre(`${ano}-01-01`, hoje) <= 60)
  const log = (m: string) => console.log(`[coleta] ${new Date().toISOString().slice(11, 19)} ${m}`)

  /** Roda `f` para cada item, conta o andamento e junta as falhas em vez de parar na primeira. */
  const paraCada = async <T>(rotulo: string, itens: T[], f: (i: T) => Promise<number>): Promise<void> => {
    let feitos = 0
    let linhas = 0
    const falhas: string[] = []
    await Promise.all(itens.map(async (i) => {
      try {
        const n = await f(i) // fora da soma: `linhas += await` perderia o que as chamadas paralelas somaram
        linhas += n
      } catch (err) {
        falhas.push(err instanceof Error ? err.message : String(err))
      }
      if (++feitos % 200 === 0 || feitos === itens.length) log(`${rotulo}: ${feitos}/${itens.length}, ${linhas} linhas (${cliente.contagem.rede} da rede, ${cliente.contagem.cache} do disco)`)
    }))
    if (falhas.length > 0) throw new Error(`${rotulo}: ${falhas.length} falha(s): ${falhas.slice(0, 5).join(' | ')}`)
  }

  const passos: Record<Etapa, () => Promise<void>> = {
    async lote() {
      const r = await coletarLote(db, anos, leg.numero, { pasta: lote, semRede: o.loteSemRede, podeFaltar })
      log(`lote: ${r.filter((x) => x.acao === 'importado').length} importados, ${r.filter((x) => x.acao === 'sem-mudanca').length} sem mudança, ${r.filter((x) => x.acao === 'ausente').length} ainda não publicados, ${r.reduce((a, x) => a + x.linhas, 0)} linhas`)
    },
    async principais() {
      const r = await coletarPrincipais(db, cliente, idade(IDADE.encerrado))
      log(`matérias relatadas de anos anteriores: ${r.novas} novas, ${r.semResposta} sem resposta da fonte`)
    },
    async deputados() {
      log(`deputados: ${await coletarDeputados(db, cliente, leg, hoje, idade(IDADE.dia / 2))} na ${leg.rotulo}`)
    },
    async presenca() {
      const dias = diasDeSessaoDeliberativa(db, leg.inicio, fim)
      const desde = new Date(Date.parse(`${fim}T12:00:00Z`) - 45 * IDADE.dia).toISOString().slice(0, 10)
      // Justificativa pode chegar semanas depois: os dias recentes são pedidos de novo.
      await paraCada('presença', dias, async (d) => {
        try {
          return await coletarPresencaDoDia(db, cliente, d, d >= desde ? recente(IDADE.dia / 2) : idade(180 * IDADE.dia))
        } catch (err) {
          if (!(err instanceof PresencaIncompleta) || diasEntre(d, hoje) > PRAZO_PRESENCA_DIAS) throw err
          log(`${err.message}; lista ainda não publicada, o dia entra na próxima coleta`)
          return 0
        }
      })
      const cotas: string[] = []
      for (const a of anos) {
        const destino = join(lote, `cota-carteiras-${a}.csv`)
        try {
          if (!o.loteSemRede) await baixarSeMudou(`${COTA_URL}/Ano-${a}.csv.zip`, destino, fetch, gravarCarteiras)
          cotas.push(destino)
        } catch (err) {
          if (!(err instanceof ArquivoAusente) || !podeFaltar(a)) throw err
        }
      }
      const { ligadas, semLigacao } = await ligarCarteiras(db, cotas, leg.numero)
      log(`carteiras: ${ligadas} ligadas; sem ligação: ${semLigacao.length}${semLigacao.length ? ` (${semLigacao.slice(0, 10).join('; ')})` : ''}`)
    },
    async discursos() {
      const ids = (db.prepare(`SELECT id FROM deputados ORDER BY id`).all() as { id: number }[]).map((r) => r.id)
      await paraCada('discursos', ids, (id) => coletarDiscursos(db, cliente, id, leg.inicio, leg.fim, recente(IDADE.dia * 3)))
    },
    async despesas() {
      const ids = (db.prepare(`SELECT id FROM deputados ORDER BY id`).all() as { id: number }[]).map((r) => r.id)
      const alvos = anos.flatMap((ano) => ids.map((id) => ({ id, ano })))
      await paraCada('despesas', alvos, ({ id, ano }) => {
        const encerrado = Date.parse(`${fim}T12:00:00Z`) - Date.parse(`${ano}-12-31T12:00:00Z`) > 120 * IDADE.dia
        return coletarDespesas(db, cliente, id, leg.numero, ano, encerrado ? idade(IDADE.encerrado) : recente(IDADE.dia * 3))
      })
    },
  }

  const etapas = o.etapas ?? [...ETAPAS]
  log(`${leg.rotulo}, até ${fim}; etapas: ${etapas.join(', ')}; API ${API_URL}`)
  try {
    for (const e of etapas) {
      const t = Date.now()
      await passos[e]()
      log(`${e} concluída em ${Math.round((Date.now() - t) / 1000)} s`)
    }
  } finally {
    db.close()
  }
}

async function main() {
  const { raiz, relogio } = ambiente()
  const leg = argumento('legislatura') ? legislatura(Number(argumento('legislatura'))) : legislaturaCorrente(relogio)
  const etapas = argumento('etapas')?.split(',') as Etapa[] | undefined
  for (const e of etapas ?? []) if (!ETAPAS.includes(e)) throw new Error(`etapa desconhecida: ${e}`)
  await coletar(raiz, leg, relogio, { etapas, semCache: tem('sem-cache'), loteSemRede: tem('lote-sem-rede') })
}

if (chamadoDireto(import.meta.url)) executar('coleta', main)
