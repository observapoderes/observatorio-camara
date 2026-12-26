/**
 * Newsletter: o que o servidor lê do ambiente e os comandos de manutenção.
 *
 *   pnpm --filter api newsletter estado    situação da inscrição e contagens, sem listar endereços
 *   pnpm --filter api newsletter limpar    apaga pendentes sem confirmação há mais de 30 dias e eventos de limite com mais de 24 horas
 *   pnpm --filter api newsletter reabrir edicao:AAAA-MM | boletim:<número> [--so-falhas]
 *                                          devolve à fila as falhas e, sem --so-falhas, os envios sem certeza da remessa
 *   pnpm --filter api newsletter resolver edicao:AAAA-MM | boletim:<número> <número do inscrito> enviado|falha
 *                                          registra o que foi conferido no provedor sobre um envio sem certeza
 *
 * Variáveis:
 *   NEWSLETTER_LIGADA            "1" abre a inscrição; sem ela, a inscrição responde 503 e nada é gravado
 *   NEWSLETTER_BANCO             caminho do banco; padrão: newsletter.db ao lado do banco de rankings
 *   NEWSLETTER_TETO_DIARIO       pedidos de inscrição por dia, de todos somados; padrão 40, e acima de 60 não tem efeito
 *   NEWSLETTER_REDE_DIARIO       inscrições por dia a partir da mesma rede; padrão 8
 *   NEWSLETTER_SEGREDO_ARQUIVO   arquivo de permissão 600 com o segredo (32 caracteres ou mais) dos pseudônimos e do veto
 *   RESEND_CHAVE_ARQUIVO         arquivo de permissão 600 com a chave do provedor de e-mail, o mesmo do prêmio
 *   NEWSLETTER_ENVIOS_POR_DIA    e-mails de edição e de boletim que podem sair por dia, no horário de Brasília; padrão 30
 *   ADMIN_SEGREDO_ARQUIVO        arquivo de permissão 600 com a senha do painel (32 caracteres ou mais); sem ele, o painel responde 503
 *   PASSKEY_ORIGENS              origens exatas do painel, separadas por vírgula; padrão: SITE_URL
 *   PASSKEY_RP_ID                domínio das passkeys; padrão: o domínio da primeira origem
 *   NEWSLETTER_ENVIO             "automatico" envia a edição agendada que não foi vetada; sem ela, vale "manual": só sai a aprovada no painel
 *   ADMIN_EMAIL                  endereço que recebe a prévia da edição e o aviso de passkey; sem ela, nada disso é enviado
 *
 * Nenhum comando envia e-mail. Segredo e chave não vão a argumento, saída, erro nem banco.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { configPasskey } from '../../admin/acesso'
import type { ContextoAdmin } from '../../admin/rotas'
import { abrirNewsletter, type BancoNewsletter } from '../../newsletter/banco'
import { transporteDoProvedor, type Transporte } from '../../newsletter/envio'
import { contagens, emailValido, limpar, REDE_DIARIO_PADRAO, TETO_DIARIO_PADRAO } from '../../newsletter/inscricao'
import type { ModoDeEnvio } from '../../newsletter/painel'
import { ENVIOS_POR_DIA_PADRAO, reabrir, resolver } from '../../newsletter/remessa'
import type { ContextoNewsletter } from '../../newsletter/rotas'
import { ambiente, caminhoRankings, chamadoDireto, executar } from './ambiente'
import { provedorDoAmbiente } from './premio-envio'

type Ambiente = Record<string, string | undefined>

export const caminhoNewsletter = (raiz: string, env: Ambiente = process.env): string =>
  env.NEWSLETTER_BANCO?.trim() || join(dirname(caminhoRankings(raiz)), 'newsletter.db')

const ligada = (env: Ambiente): boolean => /^(1|sim|true)$/i.test(env.NEWSLETTER_LIGADA?.trim() ?? '')

/** Inteiro de 1 a 99999. Sem a variável, ou com outro valor, vale o padrão. */
export function tetoDiario(env: Ambiente = process.env): number {
  const texto = env.NEWSLETTER_TETO_DIARIO?.trim() ?? ''
  return /^[1-9]\d{0,4}$/.test(texto) ? Number(texto) : TETO_DIARIO_PADRAO
}

/** Inteiro de 1 a 99999. Sem a variável, ou com outro valor, vale o padrão. */
export function redeDiario(env: Ambiente = process.env): number {
  const texto = env.NEWSLETTER_REDE_DIARIO?.trim() ?? ''
  return /^[1-9]\d{0,4}$/.test(texto) ? Number(texto) : REDE_DIARIO_PADRAO
}

/** Inteiro de 1 a 99999. Sem a variável, ou com outro valor, vale o padrão. */
export function enviosPorDia(env: Ambiente = process.env): number {
  const texto = env.NEWSLETTER_ENVIOS_POR_DIA?.trim() ?? ''
  return /^[1-9]\d{0,4}$/.test(texto) ? Number(texto) : ENVIOS_POR_DIA_PADRAO
}

/** Só "automatico" liga o envio sem aprovação. Sem a variável, ou com outro valor, vale o modo manual. */
export const modoDeEnvio = (env: Ambiente = process.env): ModoDeEnvio => (/^autom[aá]tico$/i.test(env.NEWSLETTER_ENVIO?.trim() ?? '') ? 'automatico' : 'manual')

/** Endereço do administrador. Não tem padrão no código: sem a variável, ou com valor que não é endereço, devolve nulo. */
export function adminEmail(env: Ambiente = process.env): string | null {
  const endereco = env.ADMIN_EMAIL?.trim().toLowerCase() ?? ''
  return endereco && emailValido(endereco) ? endereco : null
}

/**
 * Um segredo lido de arquivo que só o dono lê: o do HMAC da newsletter ou a senha do painel.
 * A mensagem de erro não mostra o conteúdo nem o caminho.
 */
export function lerSegredo(caminho: string | undefined, variavel = 'NEWSLETTER_SEGREDO_ARQUIVO', oQue = 'o segredo da newsletter'): string {
  if (!caminho) throw new Error(`${variavel} não definida: é o caminho do arquivo com ${oQue}`)
  let s
  try { s = statSync(caminho) } catch { throw new Error(`o arquivo de ${variavel} não existe ou não pode ser lido`) }
  if (!s.isFile()) throw new Error(`${variavel} não aponta para um arquivo`)
  const permissao = s.mode & 0o777
  if ((permissao & ~0o600) !== 0) throw new Error(`o arquivo do segredo tem permissão ${permissao.toString(8)}: o máximo aceito é 600 (chmod 600)`)
  const segredo = readFileSync(caminho, 'utf8').trim()
  if (!/^[\x21-\x7e]{32,}$/.test(segredo)) {
    throw new Error('o arquivo do segredo precisa trazer 32 caracteres ou mais e mais nada: só ASCII visível, sem espaço nem acento')
  }
  return segredo
}

const motivo = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Segredo e provedor, cada um com o motivo da falta. Nada aqui derruba quem chama. */
function segredos(env: Ambiente): { segredo: string | null; enviar: Transporte | null; faltas: string[] } {
  const faltas: string[] = []
  let segredo: string | null = null
  let enviar: Transporte | null = null
  try { segredo = lerSegredo(env.NEWSLETTER_SEGREDO_ARQUIVO?.trim()) } catch (e) { faltas.push(motivo(e)) }
  try { enviar = transporteDoProvedor(provedorDoAmbiente(env)) } catch (e) { faltas.push(motivo(e)) }
  return { segredo, enviar, faltas }
}

/**
 * O que a API precisa para a newsletter. Configuração errada não derruba a API, que continua servindo o ranking:
 * a inscrição responde 503, e o motivo vai para o registro do servidor.
 * O banco só nasce com a inscrição ligada. Depois de criado, continua aberto mesmo se ela for desligada, para que
 * confirmar e cancelar sigam funcionando.
 */
export function newsletterDoAmbiente(raiz: string, env: Ambiente = process.env): { contexto: ContextoNewsletter; situacao: string } {
  const aberta = ligada(env)
  const { segredo, enviar, faltas } = segredos(env)
  const arquivo = caminhoNewsletter(raiz, env)
  let db: BancoNewsletter | null = null
  // O painel guarda sessões e passkeys neste banco: com ele configurado, o banco nasce mesmo com a inscrição fechada.
  if (aberta || existsSync(arquivo) || Boolean(env.ADMIN_SEGREDO_ARQUIVO?.trim())) {
    try { db = abrirNewsletter(arquivo) } catch (e) { faltas.push(`o banco da newsletter não abriu (${(e as { code?: string }).code ?? 'erro'})`) }
  }
  const situacao = !aberta
    ? 'inscrição desligada (NEWSLETTER_LIGADA)'
    : faltas.length > 0 ? `inscrição ligada, mas responde 503: ${faltas.join('; ')}` : 'inscrição ligada'
  return { contexto: { db, segredo, enviar, ligada: aberta, tetoDiario: tetoDiario(env), redeDiario: redeDiario(env) }, situacao }
}

/** A senha do painel e a frase que vai ao registro do servidor. Sem a variável, o painel fica desligado. */
function senhaDoPainel(env: Ambiente): { senha: string | null; situacao: string } {
  const caminho = env.ADMIN_SEGREDO_ARQUIVO?.trim()
  if (!caminho) return { senha: null, situacao: 'painel desligado (ADMIN_SEGREDO_ARQUIVO)' }
  try {
    return { senha: lerSegredo(caminho, 'ADMIN_SEGREDO_ARQUIVO', 'a senha do painel'), situacao: 'painel ligado' }
  } catch (e) {
    return { senha: null, situacao: `painel responde 503: ${motivo(e)}` }
  }
}

/** O que a API precisa para o painel. Usa o banco e o envio da newsletter; configuração errada não derruba a API. */
export function painelDoAmbiente(n: ContextoNewsletter, env: Ambiente = process.env): { contexto: ContextoAdmin; situacao: string } {
  const { rpID, origens } = configPasskey(env)
  const { senha, situacao } = senhaDoPainel(env)
  return {
    contexto: { db: n.db, senha, segredo: n.segredo, rpID, origens, enviar: n.enviar, inscricaoLigada: n.ligada, tetoDiario: tetoDiario(env), enviosPorDia: enviosPorDia(env), envio: modoDeEnvio(env), adminEmail: adminEmail(env) },
    situacao: senha && !n.db ? 'painel responde 503: o banco da newsletter não abriu' : senha ? `${situacao} para ${origens.join(', ')}` : situacao,
  }
}

const REMESSA = /^(?:edicao:\d{4}-(?:0[1-9]|1[0-2])|boletim:[1-9]\d{0,9})$/

/** Roda um comando e devolve as linhas a mostrar. Só números: nenhum endereço de e-mail sai daqui. */
export function comando(acao: string | undefined, raiz: string, env: Ambiente = process.env, agora = Date.now(), ...args: (string | undefined)[]): string[] {
  const arquivo = caminhoNewsletter(raiz, env)
  if (acao === 'reabrir' || acao === 'resolver') {
    const [alvo, ...resto] = args.filter((x): x is string => typeof x === 'string')
    const uso = acao === 'reabrir'
      ? 'uso: newsletter reabrir edicao:AAAA-MM | boletim:<número> [--so-falhas]'
      : 'uso: newsletter resolver edicao:AAAA-MM | boletim:<número> <número do inscrito> enviado|falha'
    if (!alvo || !REMESSA.test(alvo)) throw new Error(uso)
    const soFalhas = acao === 'reabrir' && resto[0] === '--so-falhas'
    const [inscrito, resultado] = resto
    if (acao === 'reabrir' ? resto.length > (soFalhas ? 1 : 0) : resto.length !== 2 || !/^[1-9]\d{0,11}$/.test(inscrito ?? '') || (resultado !== 'enviado' && resultado !== 'falha')) throw new Error(uso)
    if (!existsSync(arquivo)) return [`banco ainda não existe: nada a ${acao}`]
    const db = abrirNewsletter(arquivo)
    try {
      if (acao === 'reabrir') {
        const r = reabrir(db, alvo, { agora, soFalhas })
        if (r.tipo === 'recusada') throw new Error(`${alvo} ${r.motivo}; nada mudou`)
        if (r.tipo === 'nada') return [`${alvo}: nenhuma entrega a reabrir${soFalhas ? ' entre as falhas' : ''}; nada mudou`]
        const fila = r.status === 'enviando'
          ? `a remessa ${r.estavaFechada ? 'voltou a envio' : 'segue em envio'}, com ${r.restantes} na fila do próximo lote`
          : 'não há inscrito ativo a quem reenviar, e a remessa segue fechada'
        // Quem chegou depois do primeiro envio não recebe a remessa antiga: a saída diz quantos são.
        const fora = r.deFora === 0 ? '' : `; ${r.deFora === 1 ? '1 inscrito que confirmou' : `${r.deFora} inscritos que confirmaram`} a inscrição depois do primeiro envio ${r.deFora === 1 ? 'fica' : 'ficam'} de fora`
        return [`${alvo}: entregas reabertas: ${r.entregas} (${soFalhas ? 'só as falhas' : 'falhas e envios sem certeza'}); ${fila}${fora}`]
      }
      const r = resolver(db, alvo, Number(inscrito), resultado as 'enviado' | 'falha', agora)
      if (r.tipo === 'recusada') throw new Error(`${alvo}, inscrito ${inscrito}: ${r.motivo}; nada mudou`)
      const e = r.estado
      const depois = !e ? 'a remessa não está em envio'
        : e.status === 'enviando' ? `a remessa segue em envio: ${e.incertos} sem certeza e ${e.restantes} na fila`
          : `a remessa está fechada${resultado === 'falha' ? '; para tentar de novo, use reabrir --so-falhas' : ''}`
      return [`${alvo}: inscrito ${inscrito} registrado como ${resultado}; ${depois}`]
    } finally {
      db.close()
    }
  }
  if (acao === 'limpar') {
    if (!existsSync(arquivo)) return ['banco ainda não existe: nada a limpar']
    const db = abrirNewsletter(arquivo)
    try {
      const r = limpar(db, agora)
      return [`pendentes apagados: ${r.pendentes}; eventos de limite apagados: ${r.eventos}`]
    } finally {
      db.close()
    }
  }
  if (acao === 'estado') {
    const { segredo, enviar, faltas } = segredos(env)
    const linhas = [
      `inscrição: ${ligada(env) ? 'ligada' : 'desligada (NEWSLETTER_LIGADA)'}`,
      `segredo: ${segredo ? 'pronto' : 'falta'}; provedor de e-mail: ${enviar ? 'pronto' : 'falta'}`,
      `teto diário de confirmações: ${tetoDiario(env)}; inscrições por rede por dia: ${redeDiario(env)}; envios de edição e boletim por dia: ${enviosPorDia(env)}`,
      senhaDoPainel(env).situacao,
      `envio da edição: ${modoDeEnvio(env)} (NEWSLETTER_ENVIO); endereço do administrador: ${adminEmail(env) ? 'definido' : 'não definido (ADMIN_EMAIL)'}`,
      ...faltas.map((f) => `falta: ${f}`),
    ]
    if (!existsSync(arquivo)) return [...linhas, 'banco ainda não existe']
    const db = abrirNewsletter(arquivo, { somenteLeitura: true })
    try {
      const n = contagens(db)
      return [...linhas, `inscritos: ativos ${n.ativos}, pendentes ${n.pendentes}, cancelados ${n.cancelados}`, `edições guardadas: ${n.edicoes}`]
    } finally {
      db.close()
    }
  }
  throw new Error('uso: newsletter estado | limpar | reabrir <remessa> [--so-falhas] | resolver <remessa> <inscrito> enviado|falha')
}

if (chamadoDireto(import.meta.url)) {
  executar('newsletter', () => {
    const { raiz } = ambiente()
    for (const linha of comando(process.argv[2], raiz, process.env, Date.now(), ...process.argv.slice(3))) console.log(`[newsletter] ${linha}`)
  })
}
