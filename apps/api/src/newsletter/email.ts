/**
 * E-mails da newsletter: remetentes, endereços dos links, moldura e os dois e-mails da inscrição (confirmação e
 * boas-vindas). Funções puras: o HTML e o texto puro dizem o mesmo.
 *
 * HTML de tabelas com estilo em linha e 600 px de largura, como o e-mail do prêmio. A única imagem é a marca na
 * faixa, servida pelo site do projeto; não há fonte remota, script nem pixel de leitura, e os links vão direto ao
 * site e à API, sem redirecionador. O `<style>` do cabeçalho só troca as cores no modo escuro e aperta as margens no
 * celular.
 */
import { CONFIG } from '../config'
import { assinarVeto } from './assinatura'

export interface Email { assunto: string; html: string; texto: string }

/** As cores de DESIGN.md. */
export const COR = { papel: '#FFFFFF', marca: '#0B6B3A', marcaEscuro: '#074F2A', tinta: '#0B1220', tinta2: '#445062', linha: '#C9D1DC', brasil: '#D40058' } as const
const ESCURO = { fundo: '#0f1720', texto: '#eef2f6', apoio: '#b6c0cc', fio: '#3a4656', ligacao: '#7fd3a5' } as const
export const FONTE = "-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif"

export const RESSALVA = 'Iniciativa independente, sem vínculo com a Câmara dos Deputados, partidos ou governo.'
/** Validade do link de confirmação, em dias. O prazo que o banco confere sai deste número. */
export const DIAS_DA_CONFIRMACAO = 7

export const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
export const semEsquema = (url: string): string => url.replace(/^https?:\/\//, '')

/** "noreply" assina confirmação e boas-vindas; "newsletter", as edições. */
export type Caixa = 'noreply' | 'newsletter'

/** Remetente no domínio de EMAIL_REMETENTE: trocar o domínio do projeto é trocar aquela variável. */
export function remetente(caixa: Caixa): string {
  const dominio = /@([a-z0-9.-]+\.[a-z]{2,})>?\s*$/i.exec(CONFIG.emailRemetente)?.[1] ?? /@([a-z0-9.-]+\.[a-z]{2,})\s*$/i.exec(CONFIG.emailResposta)?.[1]
  if (!dominio) throw new Error('EMAIL_REMETENTE não traz um endereço com domínio')
  return `${CONFIG.nome} <${caixa}@${dominio.toLowerCase()}>`
}

export const urlConfirmacao = (token: string): string => `${CONFIG.apiUrl}/api/newsletter/confirmar?token=${encodeURIComponent(token)}`
export const urlCancelamento = (token: string): string => `${CONFIG.apiUrl}/api/newsletter/cancelar?token=${encodeURIComponent(token)}`
/** Link de veto da edição, para o e-mail de prévia. */
export const urlVeto = (segredo: string, edicao: string): string =>
  `${CONFIG.apiUrl}/api/newsletter/veto?edicao=${encodeURIComponent(edicao)}&sig=${assinarVeto(segredo, edicao)}`

/** Cancelamento em um clique (RFC 8058): o programa de e-mail faz POST neste endereço. */
export const cabecalhosCancelamento = (token: string): Record<string, string> => ({
  'List-Unsubscribe': `<${urlCancelamento(token)}>`,
  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
})

const CSS = `
:root{color-scheme:light dark;supported-color-schemes:light dark}
@media (max-width:620px){.pad{padding-left:20px!important;padding-right:20px!important}}
@media (prefers-color-scheme:dark){
body,.fundo{background:${ESCURO.fundo}!important}
.t1{color:${ESCURO.texto}!important}
.t2{color:${ESCURO.apoio}!important}
.lk{color:${ESCURO.ligacao}!important}
.fio{border-color:${ESCURO.fio}!important}
.botao{background:${ESCURO.ligacao}!important;color:${COR.tinta}!important}
}
`

/** Estilo do texto corrido. As classes t1, t2 e lk são as que o modo escuro troca. */
export const ESTILO = {
  titulo: `margin:0 0 20px;font-family:${FONTE};font-size:24px;line-height:30px;font-weight:700;color:${COR.tinta};`,
  corpo: `margin:0 0 16px;font-family:${FONTE};font-size:16px;line-height:25px;color:${COR.tinta};`,
  apoio: `margin:0 0 8px;font-family:${FONTE};font-size:14px;line-height:20px;color:${COR.tinta2};`,
  ligacao: `color:${COR.marca};text-decoration:underline;`,
} as const

export const ligacao = (href: string, rotulo: string): string => `<a class="lk" href="${esc(href)}" style="${ESTILO.ligacao}">${esc(rotulo)}</a>`

/** Botão de uma ação só, com rótulo que diz o que acontece. É ligação, não formulário: abre em qualquer programa de e-mail. */
export function botao(href: string, rotulo: string): string {
  return `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:24px 0;"><tr><td class="botao" bgcolor="${COR.marca}" style="border-radius:2px;background:${COR.marca};">
<a class="botao" href="${esc(href)}" style="display:inline-block;padding:12px 18px;font-family:${FONTE};font-size:16px;line-height:20px;font-weight:600;color:#ffffff;background:${COR.marca};text-decoration:none;border-radius:2px;">${esc(rotulo)}</a>
</td></tr></table>`
}

/**
 * A faixa do alto, com a marca ligada ao site. O arquivo tem 326 x 96 px, feito para fundo escuro, e entra com a
 * metade disso, para tela de alta densidade. Com a imagem bloqueada, o texto alternativo mostra o nome em branco.
 */
export const faixaDaMarca = (cor: string): string =>
  `<tr><td class="pad" bgcolor="${cor}" style="padding:14px 32px;background:${cor};"><a href="${esc(CONFIG.siteUrl)}" style="display:block;text-decoration:none;color:#ffffff;"><img src="${esc(`${CONFIG.siteUrl}/marca/assinatura-horizontal-branca.png`)}" width="163" height="48" alt="${esc(CONFIG.nome)}" style="display:block;border:0;font-family:${FONTE};font-size:18px;line-height:24px;font-weight:700;color:#ffffff;"></a></td></tr>`

export interface Molde {
  /** Título da janela do programa de e-mail. */
  titulo: string
  /** Resumo que aparece ao lado do assunto; fica fora da vista no corpo. */
  resumo?: string
  /** HTML do miolo, já escapado. */
  miolo: string
  /** HTML a mais no rodapé (o link de cancelamento), já escapado. */
  rodape?: string
}

/** Moldura de 600 px: faixa verde com a marca, miolo branco e rodapé com a ressalva de independência. */
export function moldeEmail(m: Molde): string {
  const resumo = m.resumo
    ? `<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${COR.papel};">${esc(m.resumo)}</div>\n`
    : ''
  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(m.titulo)}</title>
<style>${CSS}</style>
</head>
<body class="fundo" style="margin:0;padding:0;background:${COR.papel};">
${resumo}<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="fundo" style="background:${COR.papel};">
<tr><td align="center" style="padding:0;">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" class="fundo" style="width:100%;max-width:600px;background:${COR.papel};">
${faixaDaMarca(COR.marca)}
<tr><td class="pad" style="padding:28px 32px 24px;">
${m.miolo}
</td></tr>
<tr><td class="pad fio" style="padding:16px 32px 28px;border-top:1px solid ${COR.linha};">
<p class="t2" style="${ESTILO.apoio}">${esc(CONFIG.nome)}. ${esc(RESSALVA)}</p>
<p class="t2" style="${ESTILO.apoio}margin:0;">${ligacao(CONFIG.siteUrl, semEsquema(CONFIG.siteUrl))}${m.rodape ? ` · ${m.rodape}` : ''}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`
}

const p = (html: string): string => `<p class="t1" style="${ESTILO.corpo}">${html}</p>`
const nota = (html: string): string => `<p class="t2" style="${ESTILO.apoio}">${html}</p>`

/** Pedido de confirmação: um botão que abre a página onde a pessoa confirma. */
export function emailDeConfirmacao(token: string): Email {
  const url = urlConfirmacao(token)
  const titulo = 'Confirme sua inscrição'
  const pedido = `Alguém informou este endereço para receber a newsletter do ${CONFIG.nome}, com uma edição por mês e avisos ocasionais sobre a atividade dos deputados na Câmara dos Deputados.`
  const passo = `Para começar a receber, abra a página de confirmação e confirme lá. O link vale por ${DIAS_DA_CONFIRMACAO} dias.`
  const alheio = 'Se não foi você, ignore este e-mail: sem a confirmação, nada é enviado.'
  return {
    assunto: `Confirme sua inscrição na newsletter do ${CONFIG.nome}`,
    html: moldeEmail({
      titulo,
      resumo: `Falta um passo para receber a newsletter do ${CONFIG.nome}.`,
      miolo: [
        `<h1 class="t1" style="${ESTILO.titulo}">${esc(titulo)}</h1>`,
        p(esc(pedido)),
        p(esc(passo)),
        botao(url, 'Abrir a página de confirmação'),
        nota(`Se o botão não abrir, copie este endereço no navegador:<br><a class="lk" href="${esc(url)}" style="${ESTILO.ligacao}word-break:break-all;">${esc(url)}</a>`),
        nota(esc(alheio)),
      ].join('\n'),
    }),
    texto: [titulo, '', pedido, '', passo, url, '', alheio, '', `${CONFIG.nome}. ${RESSALVA}`, CONFIG.siteUrl].join('\n'),
  }
}

/** Boas-vindas, com o link de cancelamento. */
export function emailDeBoasVindas(token: string): Email {
  const url = urlCancelamento(token)
  const titulo = 'Inscrição confirmada'
  const aviso = `Você vai receber a newsletter do ${CONFIG.nome}: uma edição por mês, com o que mudou no ranking dos deputados e na atividade da Câmara dos Deputados, e avisos ocasionais.`
  const saida = 'Para deixar de receber, use o link de cancelamento que vai no fim de cada edição.'
  return {
    assunto: `Inscrição confirmada na newsletter do ${CONFIG.nome}`,
    html: moldeEmail({
      titulo,
      resumo: 'Você vai receber uma edição por mês e avisos ocasionais.',
      miolo: [
        `<h1 class="t1" style="${ESTILO.titulo}">${esc(titulo)}</h1>`,
        p(esc(aviso)),
        botao(CONFIG.siteUrl, 'Ver o ranking dos deputados'),
        nota(`${esc(saida)} Ou ${ligacao(url, 'abra a página de cancelamento')}.`),
      ].join('\n'),
      rodape: ligacao(url, 'Cancelar inscrição'),
    }),
    texto: [titulo, '', aviso, `Ranking: ${CONFIG.siteUrl}`, '', saida, `Cancelar inscrição: ${url}`, '', `${CONFIG.nome}. ${RESSALVA}`].join('\n'),
  }
}

/** Onde entra, no HTML e no texto guardados de uma edição, o endereço de cancelamento de cada inscrito. */
export const MARCA_CANCELAR = '{{cancelar}}'

/** A edição guardada, com o endereço de cancelamento de quem recebe. Texto sem a marca ganha a linha do cancelamento no fim. */
export function emailDaEdicao(e: { assunto: string; html: string; markdown: string | null }, token: string): Email {
  const url = urlCancelamento(token)
  const comUrl = (s: string) => s.split(MARCA_CANCELAR).join(url)
  const texto = e.markdown ?? ''
  return { assunto: e.assunto, html: comUrl(e.html), texto: texto.includes(MARCA_CANCELAR) ? comUrl(texto) : `${texto}\n\nCancelar inscrição: ${url}`.trim() }
}

const ENDERECO_NO_TEXTO = /(https:\/\/[^\s<>"']+)/g

/** Texto simples virando HTML: tudo escapado, e só endereço https vira ligação. A pontuação do fim da frase fica fora dela. */
function comLigacoes(trecho: string): string {
  return trecho.split(ENDERECO_NO_TEXTO).map((parte, i) => {
    if (i % 2 === 0) return esc(parte)
    const fim = /[.,;:!?)]+$/.exec(parte)?.[0] ?? ''
    const url = fim ? parte.slice(0, -fim.length) : parte
    return `${ligacao(url, semEsquema(url))}${esc(fim)}`
  }).join('')
}

/**
 * Boletim escrito no painel, em texto simples: linha em branco separa parágrafos. Com `token`, leva o cancelamento de
 * quem recebe; sem ele, é a mensagem de teste ou a prévia.
 */
export function emailDoBoletim(assunto: string, texto: string, token: string | null): Email {
  const url = token ? urlCancelamento(token) : null
  const paragrafos = texto.split(/\n{2,}/).map((t) => t.trim()).filter(Boolean)
  const saida = url ? `Cancelar inscrição: ${url}` : 'Mensagem de teste: o link de cancelamento entra no envio aos inscritos.'
  return {
    assunto,
    html: moldeEmail({
      titulo: assunto,
      resumo: (paragrafos[0] ?? '').replace(/\s+/g, ' ').slice(0, 120),
      miolo: [`<h1 class="t1" style="${ESTILO.titulo}">${esc(assunto)}</h1>`, ...paragrafos.map((t) => p(comLigacoes(t).replace(/\n/g, '<br>')))].join('\n'),
      rodape: url ? ligacao(url, 'Cancelar inscrição') : esc('Mensagem de teste, sem link de cancelamento'),
    }),
    texto: [assunto, '', ...paragrafos.flatMap((t) => [t, '']), saida, '', `${CONFIG.nome}. ${RESSALVA}`].join('\n'),
  }
}

/** Aviso ao administrador do painel (passkey cadastrada ou removida): texto simples, sem lista nem cancelamento. */
export function emailDeAviso(assunto: string, texto: string): Email {
  const paragrafos = texto.split(/\n{2,}/).map((t) => t.trim()).filter(Boolean)
  return {
    assunto,
    html: moldeEmail({
      titulo: assunto,
      miolo: [`<h1 class="t1" style="${ESTILO.titulo}">${esc(assunto)}</h1>`, ...paragrafos.map((t) => p(comLigacoes(t).replace(/\n/g, '<br>')))].join('\n'),
    }),
    texto: [assunto, '', ...paragrafos.flatMap((t) => [t, '']), `${CONFIG.nome}. ${RESSALVA}`].join('\n'),
  }
}
