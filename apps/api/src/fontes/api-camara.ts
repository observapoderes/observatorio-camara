/**
 * O que a Câmara só publica pela API, deputado por deputado: cadastro, histórico de
 * exercício, cota parlamentar e discursos. Documentação: https://dadosabertos.camara.leg.br/swagger/api.html
 */
import { LISTA, PARECERES } from '../calculo/brutos'
import type { BancoFontes } from './banco'
import { registrarColeta, ultimaColeta } from './banco'
import { jsonSemCpf } from './cpf'
import { Cliente, FonteIndisponivel, RespostaDefinitiva, type OpcoesCliente, type Resposta } from './http'

export const API_URL = 'https://dadosabertos.camara.leg.br/api/v2'

const DIA = 86_400_000

interface Pagina<T> { dados: T[]; links?: { rel: string; href: string }[] }

const temDados = (corpo: string): void => {
  if (!Array.isArray((JSON.parse(corpo) as Partial<Pagina<unknown>>).dados)) throw new Error('resposta sem "dados"')
}

/**
 * Todos os itens de uma consulta, página a página pelo link `next`. Recusa resposta incompleta: total diferente do
 * anunciado, ou bem menos itens do que a coleta anterior trouxe (`antes`). A cópia em disco da resposta recusada é apagada.
 */
async function todas<T>(cliente: Cliente, url: string, maxIdadeMs: number, o: { limpar?: (corpo: string) => string; antes?: number } = {}): Promise<T[]> {
  const vistas = new Set<string>()
  const itens: T[] = []
  let anunciados: number | null = null
  try {
    for (let proxima: string | undefined = url; proxima;) {
      if (new URL(proxima).origin !== new URL(API_URL).origin && proxima !== url) throw new Error(`a paginação apontou para outro endereço: ${new URL(proxima).origin}`)
      if (vistas.has(proxima)) throw new Error(`paginação em círculo: ${proxima}`)
      vistas.add(proxima)
      const r: Resposta = await cliente.obter(proxima, { maxIdadeMs, limpar: o.limpar, validar: temDados })
      const p = JSON.parse(r.corpo) as Pagina<T>
      // Total múltiplo de 100: a fonte ainda aponta uma página seguinte, que vem vazia e com total 0.
      if (p.dados.length > 0 || itens.length === 0) anunciados = r.total ?? anunciados
      itens.push(...p.dados)
      proxima = p.dados.length > 0 ? p.links?.find((l) => l.rel === 'next')?.href : undefined
    }
    if (anunciados !== null && anunciados !== itens.length) throw new Error(`vieram ${itens.length} de ${anunciados} itens: ${url}`)
    if (encolheu(o.antes ?? 0, itens.length)) throw new Error(`vieram ${itens.length} itens onde havia ${o.antes}: ${url}`)
    return itens
  } catch (err) {
    await cliente.esquecer(vistas)
    throw err
  }
}

/** Sumiu tudo, ou mais da metade de uma lista que não era pequena. A fonte corrige linhas, não some com elas. */
export const encolheu = (antes: number, agora: number): boolean => antes > 0 && (agora === 0 || (antes >= 20 && agora < antes / 2))

const temCadastro = (corpo: string): void => {
  if (!(JSON.parse(corpo) as { dados?: { id?: number } }).dados?.id) throw new Error('cadastro de deputado sem "dados"')
}

interface DeputadoDaLista { id: number; nome: string; siglaPartido: string; siglaUf: string; urlFoto: string; email: string | null }
interface DetalheDeputado {
  dados: {
    id: number; nomeCivil: string; sexo: string; escolaridade: string | null; ufNascimento: string | null; municipioNascimento: string | null
    ultimoStatus: { nome: string; nomeEleitoral: string; siglaPartido: string; siglaUf: string; urlFoto: string; situacao: string | null; condicaoEleitoral: string | null; gabinete: { nome: string | null; email: string | null } | null }
  }
}
interface StatusNoHistorico { nome: string; nomeEleitoral: string; siglaPartido: string; siglaUf: string; urlFoto: string; situacao: string; condicaoEleitoral: string }
export interface RegistroHistorico extends Partial<Record<keyof StatusNoHistorico, string | null>> { dataHora: string; situacao: string | null; descricaoStatus: string | null }

/** O histórico oficial diz quando a licença foi para tratamento de saúde. É dado sensível e não muda o cálculo: não é guardado. */
export const semMotivoDeSaude = (descricao: string | null): string | null =>
  descricao && /sa[úu]de|m[ée]dic|tratamento|gestante|maternidade|paternidade|doen[çc]a|cirurgi|interna[çc][ãa]o|internad|hospital/i.test(descricao) ? 'Saída - Afastamento com prazo determinado' : descricao

/** A mesma limpeza no texto da resposta, antes de ela ir para o cache em disco. */
export const historicoSemSaude = (json: string): string =>
  json.replace(/("descricaoStatus"\s*:\s*")((?:[^"\\]|\\.)*)"/g, (_, chave: string, v: string) => `${chave}${semMotivoDeSaude(v)}"`)

/** A razão social de microempreendedor costuma terminar no CPF do titular. Onze dígitos seguidos, com ou sem pontuação, saem do nome. */
export const nomeSemCpf = (nome: string | null): string | null =>
  nome === null ? null : nome.replace(/(?<!\d)\d{3}[.\s]?\d{3}[.\s]?\d{3}[-.\s]?\d{2}(?!\d)/g, '').replace(/\s{2,}/g, ' ').replace(/[\s\-–.,]+$/, '').trim()

/** CPF de deputado e de fornecedor pessoa física sai da resposta antes de ela ir para o cache. CNPJ, de 14 dígitos, fica. */
export const semCpf = (json: string): string =>
  jsonSemCpf(json.replace(/("(cpf|cnpjCpfFornecedor|nomeFornecedor)"\s*:\s*")((?:[^"\\]|\\.)*)"/g, (_, chave: string, campo: string, v: string) =>
    `${chave}${campo === 'nomeFornecedor' ? nomeSemCpf(v) : soCnpj(v) ?? ''}"`))

/** O que o histórico dizia no último registro com situação até o dia dado. Campo vazio na fonte não apaga o do cadastro. */
export function statusNoFim(historico: RegistroHistorico[], fim: string): Partial<StatusNoHistorico> {
  let ultimo: RegistroHistorico | undefined
  for (const r of historico) if (r.situacao && r.dataHora.slice(0, 10) <= fim && (!ultimo || r.dataHora >= ultimo.dataHora)) ultimo = r
  if (!ultimo) return {}
  const { nome, nomeEleitoral, siglaPartido, siglaUf, urlFoto, situacao, condicaoEleitoral } = ultimo
  return Object.fromEntries(Object.entries({ nome, nomeEleitoral, siglaPartido, siglaUf, urlFoto, situacao, condicaoEleitoral }).filter(([, v]) => v))
}

/** Todos que exerceram ou exercem o mandato na legislatura, com cadastro e histórico. */
export async function coletarDeputados(db: BancoFontes, cliente: Cliente, leg: { numero: number; fim: string }, hoje: string, maxIdadeMs = 0): Promise<number> {
  const lista = async (filtro: string) => new Map((await todas<DeputadoDaLista>(cliente, `${API_URL}/deputados?${filtro}itens=1000&ordem=ASC&ordenarPor=nome`, maxIdadeMs)).map((d) => [d.id, d]))
  const legislatura = leg.numero
  const daLegislatura = await lista(`idLegislatura=${legislatura}&`)
  const emExercicio = await lista('')
  // São 513 cadeiras: muito abaixo disso é resposta incompleta, não vacância.
  if (emExercicio.size < 480 || daLegislatura.size < emExercicio.size) {
    throw new Error(`lista de deputados incompleta: ${emExercicio.size} em exercício, ${daLegislatura.size} na ${legislatura}ª`)
  }

  const ids = [...daLegislatura.keys()]
  const fichas = await Promise.all(ids.map(async (id) => {
    const [detalhe, historico] = await Promise.all([
      cliente.json<DetalheDeputado>(`${API_URL}/deputados/${id}`, { maxIdadeMs, limpar: semCpf, validar: temCadastro }),
      cliente.json<Pagina<RegistroHistorico>>(`${API_URL}/deputados/${id}/historico`, { maxIdadeMs, limpar: historicoSemSaude, validar: temDados }),
    ])
    return { id, d: detalhe.dados, h: historico.dados }
  }))

  const gravarDeputado = db.prepare(
    `INSERT INTO deputados (id, nome, nome_civil, sexo, partido, uf, url_foto, email, situacao, condicao, em_exercicio, escolaridade, municipio_nascimento, uf_nascimento, gabinete)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET nome = excluded.nome, nome_civil = excluded.nome_civil, sexo = excluded.sexo, partido = excluded.partido, uf = excluded.uf,
       url_foto = excluded.url_foto, email = excluded.email, situacao = excluded.situacao, condicao = excluded.condicao, em_exercicio = excluded.em_exercicio,
       escolaridade = excluded.escolaridade, municipio_nascimento = excluded.municipio_nascimento, uf_nascimento = excluded.uf_nascimento, gabinete = excluded.gabinete`,
  )
  const gravarHistorico = db.prepare(`INSERT INTO historico (deputado_id, data_hora, situacao, condicao, partido, descricao) VALUES (?, ?, ?, ?, ?, ?)`)
  db.transaction(() => {
    db.prepare(`UPDATE deputados SET em_exercicio = 0`).run()
    for (const { id, d, h } of fichas) {
      // Terminada a legislatura, o cadastro de hoje já é o da seguinte: partido, estado e condição saem do histórico.
      const s = hoje > leg.fim ? { ...d.ultimoStatus, ...statusNoFim(h, leg.fim) } : d.ultimoStatus
      const atual = hoje > leg.fim ? undefined : emExercicio.get(id)
      gravarDeputado.run(
        id, atual?.nome ?? s.nome ?? s.nomeEleitoral, d.nomeCivil, d.sexo, atual?.siglaPartido ?? s.siglaPartido, s.siglaUf, s.urlFoto,
        atual?.email ?? s.gabinete?.email ?? null, s.situacao, s.condicaoEleitoral, emExercicio.has(id) ? 1 : 0,
        d.escolaridade, d.municipioNascimento, d.ufNascimento, s.gabinete?.nome ?? null,
      )
      db.prepare(`DELETE FROM historico WHERE deputado_id = ?`).run(id)
      for (const r of h) gravarHistorico.run(id, r.dataHora, r.situacao, r.condicaoEleitoral, r.siglaPartido, semMotivoDeSaude(r.descricaoStatus))
    }
    registrarColeta(db, { fonte: 'deputados', chave: `L${legislatura}`, url: `${API_URL}/deputados?idLegislatura=${legislatura}`, linhas: fichas.length })
  })()
  return fichas.length
}

interface Despesa {
  ano: number; mes: number; tipoDespesa: string; dataDocumento: string | null; valorDocumento: number; valorGlosa: number; valorLiquido: number
  nomeFornecedor: string | null; cnpjCpfFornecedor: string | null; urlDocumento: string | null
}

/** Só CNPJ (14 dígitos). Onze dígitos é CPF de pessoa física e não é guardado. */
export function soCnpj(v: string | null | undefined): string | null {
  const d = (v ?? '').replace(/\D/g, '')
  return d.length === 14 ? d : null
}

/**
 * Cota parlamentar de um deputado num ano. Ano encerrado há mais de 120 dias quase não
 * muda (o prazo para apresentar a nota é de 90 dias): aceita cópia mais antiga.
 */
export async function coletarDespesas(db: BancoFontes, cliente: Cliente, deputado: number, legislatura: number, ano: number, maxIdadeMs: number): Promise<number> {
  // Sem a legislatura, a API responde só pela mais recente do deputado: depois da virada, a cota do reeleito viria vazia.
  const url = `${API_URL}/deputados/${deputado}/despesas?idLegislatura=${legislatura}&ano=${ano}&itens=100&ordem=ASC&ordenarPor=mes`
  const linhas = await todas<Despesa>(cliente, url, maxIdadeMs, { limpar: semCpf, antes: ultimaColeta(db, 'despesas', `${deputado}:${ano}`)?.linhas })
  const inserir = db.prepare(
    `INSERT INTO despesas (deputado_id, ano, mes, tipo, data, fornecedor, cnpj, documento, glosa, liquido_fonte, url) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
  db.transaction(() => {
    db.prepare(`DELETE FROM despesas WHERE deputado_id = ? AND ano = ?`).run(deputado, ano)
    for (const d of linhas) {
      if (d.ano !== ano) throw new Error(`despesa de ${d.ano} na consulta de ${ano} (deputado ${deputado})`)
      inserir.run(deputado, d.ano, d.mes, d.tipoDespesa, d.dataDocumento?.slice(0, 10) ?? null, nomeSemCpf(d.nomeFornecedor) || null, soCnpj(d.cnpjCpfFornecedor),
        d.valorDocumento ?? 0, d.valorGlosa ?? 0, d.valorLiquido ?? null, d.urlDocumento)
    }
    registrarColeta(db, { fonte: 'despesas', chave: `${deputado}:${ano}`, url, linhas: linhas.length })
  })()
  return linhas.length
}

interface Discurso { dataHoraInicio: string; tipoDiscurso: string | null; faseEvento: { titulo: string | null } | null; sumario: string | null; urlTexto: string | null }

export async function coletarDiscursos(db: BancoFontes, cliente: Cliente, deputado: number, inicio: string, fim: string, maxIdadeMs: number): Promise<number> {
  const url = `${API_URL}/deputados/${deputado}/discursos?dataInicio=${inicio}&dataFim=${fim}&itens=100&ordem=ASC&ordenarPor=dataHoraInicio`
  const linhas = await todas<Discurso>(cliente, url, maxIdadeMs, { limpar: jsonSemCpf, antes: ultimaColeta(db, 'discursos', String(deputado))?.linhas })
  const inserir = db.prepare(`INSERT INTO discursos (deputado_id, data_hora, tipo, fase, sumario, url_texto) VALUES (?, ?, ?, ?, ?, ?)`)
  db.transaction(() => {
    db.prepare(`DELETE FROM discursos WHERE deputado_id = ? AND data_hora >= ? AND data_hora <= ?`).run(deputado, inicio, `${fim}T23:59:59`)
    for (const d of linhas) inserir.run(deputado, d.dataHoraInicio, d.tipoDiscurso, d.faseEvento?.titulo ?? null, d.sumario, d.urlTexto)
    registrarColeta(db, { fonte: 'discursos', chave: String(deputado), url, linhas: linhas.length })
  })()
  return linhas.length
}

export const IDADE = { dia: DIA, semana: 6 * DIA, encerrado: 45 * DIA }

interface ProposicaoDaLista { id: number; siglaTipo: string; codTipo: number; numero: number; ano: number; ementa: string | null; dataApresentacao: string | null }

/** Tipo, número e ementa das matérias relatadas que são anteriores ao arquivo em lote. A consulta aceita cem ids por vez. */
export async function coletarPrincipais(db: BancoFontes, cliente: Cliente, maxIdadeMs: number): Promise<{ novas: number; semResposta: number }> {
  const ids = (db.prepare(
    `SELECT DISTINCT p.principal_id AS id FROM proposicoes p WHERE p.sigla IN (${LISTA(PARECERES)}) AND p.principal_id IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM proposicoes m WHERE m.id = p.principal_id) AND NOT EXISTS (SELECT 1 FROM principais q WHERE q.id = p.principal_id) ORDER BY id`,
  ).all() as { id: number }[]).map((r) => r.id)
  const inserir = db.prepare(`INSERT OR REPLACE INTO principais (id, sigla, cod_tipo, numero, ano, ementa, apresentacao) VALUES (?, ?, ?, ?, ?, ?, ?)`)
  let novas = 0
  for (let i = 0; i < ids.length; i += 100) {
    const p = await cliente.json<Pagina<ProposicaoDaLista>>(`${API_URL}/proposicoes?itens=100&id=${ids.slice(i, i + 100).join(',')}`, { maxIdadeMs, limpar: jsonSemCpf, validar: temDados })
    db.transaction(() => {
      for (const x of p.dados) inserir.run(x.id, x.siglaTipo, x.codTipo, x.numero, x.ano, x.ementa, x.dataApresentacao)
    })()
    novas += p.dados.length
  }
  registrarColeta(db, { fonte: 'principais', chave: 'todas', url: `${API_URL}/proposicoes`, linhas: (db.prepare(`SELECT COUNT(*) AS n FROM principais`).get() as { n: number }).n })
  return { novas, semResposta: ids.length - novas }
}

interface Tramitacao { dataHora: string; sequencia: number; siglaOrgao: string | null; codTipoTramitacao: string | number | null; descricaoTramitacao: string | null }

/**
 * Da lista de tramitações fica o que a apuração usa: data, ordem, órgão e tipo do evento. O despacho, que cita pessoas, e a
 * situação, que não é histórica (repete a atual em cada linha), não vão para o cache em disco.
 */
export const soEventos = (json: string): string => {
  const p = JSON.parse(json) as Pagina<Tramitacao>
  return JSON.stringify({
    dados: p.dados.map(({ dataHora, sequencia, siglaOrgao, codTipoTramitacao, descricaoTramitacao }) => ({ dataHora, sequencia, siglaOrgao, codTipoTramitacao, descricaoTramitacao })),
    links: p.links,
  })
}

/** Recusa da fonte. Insistir não resolve e pode bloquear o endereço. */
const RECUSAS = [403, 429]
/** Listas de tramitação por apuração. Em 24/12/2026 eram 84; muito acima disso, o erro está no corte ou na coleta. */
export const MAXIMO_DE_TRAMITACOES = 300
const PAUSA_MS = 1000

/** Cliente das consultas da apuração: um pedido por vez, um segundo entre dois, e a recusa da fonte (403 ou 429) não é repetida. */
export function clienteUmPorVez(o: OpcoesCliente = {}): Cliente {
  const buscar = o.buscar ?? fetch
  return new Cliente({
    tentativas: 3, ...o, simultaneos: 1, intervaloMs: Math.max(PAUSA_MS, o.intervaloMs ?? 0),
    buscar: async (url, init) => {
      const r = await buscar(url, init)
      if (!RECUSAS.includes(r.status)) return r
      await r.body?.cancel()
      throw new RespostaDefinitiva(r.status, String(url))
    },
  })
}

/**
 * Tramitação oficial das propostas pedidas, uma por vez e com pausa depois de cada ida à fonte. Para na primeira falha:
 * a apuração não segue com lista faltando. O que já veio fica no cache em disco, e a execução seguinte continua dali.
 */
export async function coletarTramitacoes(
  db: BancoFontes, cliente: Cliente, ids: number[], maxIdadeMs: number, o: { pausaMs?: number; esperar?: (ms: number) => Promise<void> } = {},
): Promise<{ propostas: number; daRede: number; doDisco: number }> {
  if (ids.length > MAXIMO_DE_TRAMITACOES) {
    throw new Error(`a apuração pede a tramitação de ${ids.length} propostas, acima do teto de ${MAXIMO_DE_TRAMITACOES}: confira o corte e a coleta antes de consultar a fonte`)
  }
  const esperar = o.esperar ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)))
  const antes = { ...cliente.contagem }
  const apagar = db.prepare(`DELETE FROM tramitacoes WHERE proposicao_id = ?`)
  const inserir = db.prepare(`INSERT INTO tramitacoes (proposicao_id, sequencia, data_hora, orgao, tipo_id, tipo) VALUES (?, ?, ?, ?, ?, ?)`)
  for (const id of ids) {
    const url = `${API_URL}/proposicoes/${id}/tramitacoes`
    const rede = cliente.contagem.rede
    let linhas: Tramitacao[]
    try {
      linhas = await todas<Tramitacao>(cliente, url, maxIdadeMs, { limpar: soEventos })
    } catch (err) {
      if (err instanceof RespostaDefinitiva && RECUSAS.includes(err.status)) {
        throw new FonteIndisponivel(`a Câmara recusou a consulta das tramitações (HTTP ${err.status}) na proposta ${id}: coleta interrompida, sem nova tentativa`)
      }
      throw new Error(`tramitação da proposta ${id}: ${err instanceof Error ? err.message : String(err)}`)
    }
    // Toda proposta tem ao menos a apresentação; lista vazia ou sem data é resposta quebrada.
    if (linhas.length === 0 || linhas.some((t) => !/^\d{4}-\d{2}-\d{2}T/.test(t.dataHora ?? '') || !Number.isInteger(t.sequencia))) {
      await cliente.esquecer([url])
      throw new Error(`tramitação da proposta ${id}: lista vazia ou com evento sem data`)
    }
    db.transaction(() => {
      apagar.run(id)
      for (const t of linhas) {
        const tipo = Number(t.codTipoTramitacao)
        inserir.run(id, t.sequencia, t.dataHora, t.siglaOrgao ?? null, t.codTipoTramitacao !== null && Number.isInteger(tipo) ? tipo : null, t.descricaoTramitacao ?? null)
      }
      registrarColeta(db, { fonte: 'tramitacoes', chave: String(id), url, linhas: linhas.length })
    })()
    if (cliente.contagem.rede > rede) await esperar(o.pausaMs ?? PAUSA_MS)
  }
  return { propostas: ids.length, daRede: cliente.contagem.rede - antes.rede, doDisco: cliente.contagem.cache - antes.cache }
}
