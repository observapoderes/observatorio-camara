/**
 * Presença no Plenário, dia a dia, com ausência justificada. Só existe no serviço
 * antigo da Câmara (SitCamaraWS); os arquivos em lote dizem quem esteve, não quem justificou.
 * O motivo da justificativa pode ser licença de saúde e nunca é guardado.
 */
import { createReadStream } from 'node:fs'
import type { BancoFontes } from './banco'
import { registrarColeta } from './banco'
import type { Cliente } from './http'
import { lerCsv, inteiro } from './csv'

export const SITCAMARA_URL = 'https://www.camara.leg.br/SitCamaraWS/sessoesReunioes.asmx'

export type Frequencia = 'presenca' | 'ausencia' | 'justificada'
export interface PresencaDoDia { carteira: number; nome: string; uf: string; frequencia: Frequencia }

const ENTIDADES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const texto = (v: string) => v.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(\w+));/gi, (t, d, h, n) =>
  d ? String.fromCodePoint(Number(d)) : h ? String.fromCodePoint(parseInt(h, 16)) : ENTIDADES[n as string] ?? t).trim()

export function lerPresencaDoDia(xml: string): PresencaDoDia[] {
  const saida: PresencaDoDia[] = []
  for (const bloco of xml.split('<parlamentar>').slice(1)) {
    const campo = (n: string) => texto(bloco.match(new RegExp(`<${n}>([^<]*)</${n}>`))?.[1] ?? '')
    const descricao = campo('descricaoFrequenciaDia')
    // "(~)": faltou à sessão da Câmara, mas esteve na do Congresso no mesmo dia. A Câmara conta o dia como presença
    // ("Presença atribuída no dia em razão da frequência na sessão do Congresso Nacional"); aqui também. A falta à
    // votação aparece no componente de votações.
    const frequencia: Frequencia | null = descricao === 'Presença' || descricao === 'Presença (~)' ? 'presenca'
      : descricao === 'Ausência' ? 'ausencia'
        : /^Ausência justificada$/i.test(descricao) ? 'justificada' : null
    const carteira = Number(campo('carteiraParlamentar'))
    if (!frequencia || !carteira) throw new Error(`presença: situação não reconhecida na carteira ${carteira}`)
    // O nome vem como "Fulano de Tal-PARTIDO/UF".
    saida.push({ carteira, nome: campo('nomeParlamentar').replace(/-[^-]*$/, ''), uf: campo('siglaUF'), frequencia })
  }
  return saida
}

/** Dias com sessão deliberativa do Plenário (órgão 180) encerrada, pelos arquivos de eventos. */
export function diasDeSessaoDeliberativa(db: BancoFontes, inicio: string, fim: string): string[] {
  return (db.prepare(
    `SELECT DISTINCT substr(e.inicio, 1, 10) AS dia FROM eventos e JOIN evento_orgaos o ON o.evento_id = e.id AND o.orgao_id = 180
     WHERE e.tipo = 'Sessão Deliberativa' AND e.situacao LIKE 'Encerrada%' AND substr(e.inicio, 1, 10) BETWEEN ? AND ? ORDER BY dia`,
  ).all(inicio, fim) as { dia: string }[]).map((r) => r.dia)
}

/** Tira o motivo da ausência antes de o XML ir para o cache: pode ser licença de saúde. */
export const semJustificativa = (xml: string): string => xml.replace(/<justificativa\b[^>]*(?<!\/)>[\s\S]*?<\/justificativa>/gi, '<justificativa/>')

export class PresencaIncompleta extends Error {}
/** A lista de um dia pode demorar a aparecer. Passado este prazo, faltar é defeito. */
export const PRAZO_PRESENCA_DIAS = 7

/** São 513 cadeiras. Dia de sessão com muito menos que isso é resposta quebrada, não plenário vazio: quem faltou também vem na lista. */
const MINIMO_NO_DIA = 480

export async function coletarPresencaDoDia(db: BancoFontes, cliente: Cliente, dia: string, maxIdadeMs: number): Promise<number> {
  const listaCompleta = (xml: string): void => {
    const n = xml.split('<parlamentar>').length - 1
    if (n < MINIMO_NO_DIA) throw new PresencaIncompleta(`presença de ${dia}: vieram ${n} deputados`)
  }
  const [a, m, d] = dia.split('-')
  const url = `${SITCAMARA_URL}/ListarPresencasDia?data=${d}/${m}/${a}&numMatriculaParlamentar=&siglaPartido=&siglaUF=`
  const lista = lerPresencaDoDia(await cliente.texto(url, { maxIdadeMs, limpar: semJustificativa, validar: listaCompleta }))
  const inserir = db.prepare(`INSERT OR REPLACE INTO presenca_plenario (data, carteira, nome, uf, frequencia) VALUES (?, ?, ?, ?, ?)`)
  db.transaction(() => {
    db.prepare(`DELETE FROM presenca_plenario WHERE data = ?`).run(dia)
    for (const p of lista) inserir.run(dia, p.carteira, p.nome, p.uf, p.frequencia)
    registrarColeta(db, { fonte: 'presencaPlenario', chave: dia, url, linhas: lista.length })
  })()
  return lista.length
}

const semAcento = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()

/**
 * Liga o número da carteira ao id do deputado. A ponte oficial é o arquivo da cota, que traz
 * os dois (lote.ts guarda só essas colunas); quem não está nele casa por nome e UF, só quando o par é único. A carteira é
 * reaproveitada entre legislaturas, por isso só entram linhas da legislatura pedida.
 */
export async function ligarCarteiras(db: BancoFontes, pontes: string[], legislatura: number): Promise<{ ligadas: number; semLigacao: string[] }> {
  const ponte = new Map<number, Set<number>>()
  for (const caminho of pontes) {
    for await (const l of lerCsv(createReadStream(caminho))) {
      const id = inteiro(l.ideCadastro)
      const carteira = inteiro(l.nuCarteiraParlamentar)
      if (!id || !carteira || inteiro(l.codLegislatura) !== legislatura) continue
      const ids = ponte.get(carteira) ?? new Set<number>()
      ponte.set(carteira, ids.add(id))
    }
  }
  const porNome = new Map<string, number[]>()
  for (const d of db.prepare(`SELECT id, nome, uf FROM deputados`).all() as { id: number; nome: string; uf: string }[]) {
    const k = `${semAcento(d.nome)}|${d.uf}`
    porNome.set(k, [...(porNome.get(k) ?? []), d.id])
  }
  const pares = db.prepare(`SELECT DISTINCT carteira, nome, uf FROM presenca_plenario`).all() as { carteira: number; nome: string; uf: string }[]
  const gravar = db.prepare(`UPDATE presenca_plenario SET deputado_id = ? WHERE carteira = ? AND nome = ? AND uf = ?`)
  const semLigacao: string[] = []
  let ligadas = 0
  db.transaction(() => {
    for (const p of pares) {
      const nome = porNome.get(`${semAcento(p.nome)}|${p.uf}`) ?? []
      const cota = [...(ponte.get(p.carteira) ?? [])]
      // Carteira com mais de um dono: o nome desempata.
      const id = cota.length === 1 ? cota[0] : cota.length > 1 ? cota.find((c) => nome.includes(c)) : nome.length === 1 ? nome[0] : undefined
      if (id === undefined) semLigacao.push(`${p.nome} (${p.uf}, carteira ${p.carteira})`)
      else ligadas++
      gravar.run(id ?? null, p.carteira, p.nome, p.uf)
    }
  })()
  return { ligadas, semLigacao }
}
