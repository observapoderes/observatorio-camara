/**
 * E-mail que entrega os certificados ao gabinete: um por premiado, com todos os certificados válidos dele na edição.
 * Função pura: o HTML e o texto puro dizem o mesmo.
 *
 * HTML de tabelas com estilo em linha e 600 px de largura, sem imagem, fonte remota, script nem pixel de leitura.
 * O `<style>` do cabeçalho só troca as cores no modo escuro e aperta as margens no celular: o programa de e-mail
 * que o descarta mostra a versão clara, completa.
 */
import { CONFIG } from '../config'
import { enderecoDeVerificacao } from './certificado'
import type { DadosCertificado } from './tipos'

export interface OpcoesEmail {
  /** Cópia de teste: leva a faixa "PROVA" no assunto e no corpo. */
  prova?: boolean
}
export interface Email { assunto: string; html: string; texto: string }

const COR = { papel: '#ffffff', tinta: '#0b1220', apoio: '#445062', fio: '#c9d1dc', verde: '#0b6b3a', aviso: '#fff1c2' } as const
const ESCURO = { fundo: '#0f1720', texto: '#eef2f6', apoio: '#b6c0cc', fio: '#3a4656', ligacao: '#7fd3a5', aviso: '#4a3b08', noAviso: '#ffe9a8' } as const
const FONTE = "-apple-system,'Segoe UI',Roboto,'Helvetica Neue',Arial,sans-serif"
const MONO = "ui-monospace,Menlo,Consolas,'Courier New',monospace"

const CSS = `
:root{color-scheme:light dark;supported-color-schemes:light dark}
@media (max-width:620px){.pad{padding-left:20px!important;padding-right:20px!important}}
@media (prefers-color-scheme:dark){
body,.fundo{background:${ESCURO.fundo}!important}
.t1{color:${ESCURO.texto}!important}
.t2{color:${ESCURO.apoio}!important}
.lk{color:${ESCURO.ligacao}!important}
.fio{border-color:${ESCURO.fio}!important}
.aviso{background:${ESCURO.aviso}!important;color:${ESCURO.noAviso}!important}
}
`

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
/** Assunto e nomes vão em uma linha só, sem caractere de controle: quebra de linha em cabeçalho de e-mail abre espaço para cabeçalho forjado. */
const umaLinha = (s: string): string => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').trim()
const umaCasa = (n: number): string => Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const inteiro = (n: number): string => Number(n).toLocaleString('pt-BR')
const semEsquema = (url: string): string => url.replace(/^https?:\/\//, '')

/** "01/02/2023", do dia em AAAA-MM-DD. */
function dia(iso: string): string {
  const [a, m, d] = iso.slice(0, 10).split('-')
  if (!a || !m || !d) throw new Error(`Data inválida no e-mail: ${iso}`)
  return `${d}/${m}/${a}`
}

/** A versão 1 é preliminar; a que a suceder não herda o aviso. */
function versao(v: string): string {
  const n = /^v(\d+)$/.exec(v)?.[1]
  return n ? `versão ${n}${n === '1' ? ', preliminar' : ''}` : `versão ${v}`
}

const POR_EXTENSO = ['', 'uma', 'duas', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez']
const quantas = (n: number): string => `${POR_EXTENSO[n] ?? n} ${n === 1 ? 'categoria' : 'categorias'}`

/**
 * O que o mandato fez na categoria: lugar, concorrentes e o valor que a ordenou, com uma casa. Em frase, "primeiro lugar"
 * vai por extenso; o numeral fica só no nome do documento, "certificado de 1º lugar", como está impresso nele.
 */
function resultado(d: DadosCertificado): string {
  const onde = d.categoria.eixo === 'dimensao' ? `nesta dimensão do ${CONFIG.indiceSigla}` : `no ${CONFIG.indiceSigla}`
  const nota = `com nota ${umaCasa(d.premiado.valor)} ${onde}`
  return d.categoria.concorrentes === 1
    ? `Único concorrente da categoria, ${nota}.`
    : `Primeiro lugar entre ${inteiro(d.categoria.concorrentes)} concorrentes, ${nota}.`
}

const ligacao = (url: string, rotulo: string = semEsquema(url)): string =>
  `<a class="lk" href="${esc(url)}" style="color:${COR.verde};text-decoration:underline;">${esc(rotulo)}</a>`

const paragrafo = (conteudo: string, extra = ''): string =>
  `<p class="t1" style="margin:0 0 16px;font-family:${FONTE};font-size:16px;line-height:24px;color:${COR.tinta};${extra}">${conteudo}</p>`

/** Os certificados têm de ser do mesmo premiado e da mesma edição, na ordem em que aparecem no e-mail. */
export function montarEmail(certificados: DadosCertificado[], o: OpcoesEmail = {}): Email {
  const [d] = certificados
  if (!d) throw new Error('e-mail sem certificado não é montado')
  if (certificados.some((c) => c.premiado.deputadoId !== d.premiado.deputadoId || c.edicao.id !== d.edicao.id)) {
    throw new Error('um e-mail leva os certificados de um só premiado, de uma só edição')
  }
  const varios = certificados.length > 1
  const site = CONFIG.siteUrl
  const titulo = umaLinha(d.edicao.titulo)
  const nome = umaLinha(d.premiado.nome)
  // Sem a legislatura, que o corpo já diz: o nome do premiado precisa caber na lista de mensagens do celular.
  const assunto = `${o.prova ? '[PROVA] ' : ''}Prêmio ${CONFIG.nome}: ${varios ? 'certificados' : 'certificado'} de 1º lugar de ${nome}`

  const prova = 'PROVA. Cópia de teste, enviada a um endereço de conferência e não ao gabinete.'
  const saudacao = `Ao gabinete de ${nome} (${umaLinha(d.premiado.partido)}-${umaLinha(d.premiado.uf)}),`
  // Quem escreve, e com quem não tem vínculo, vem antes de tudo: o gabinete não conhece o projeto e o remetente é de observasenado.org.
  const abertura = `O ${CONFIG.nome} é uma iniciativa independente, sem vínculo com a Câmara dos Deputados, o Senado Federal, partidos ou governo. `
    + `O mandato ficou em primeiro lugar em ${quantas(certificados.length)} do prêmio desta legislatura, calculado com os dados abertos da Câmara.`
  const semCusto = 'O prêmio não tem custo e não pede dado, resposta nem contrapartida. '
    + 'Esta é a única mensagem desta edição, enviada ao endereço do gabinete publicado pela Câmara.'
  const completo = 'O resultado completo está em'
  const regras = 'O prêmio não tem inscrição, indicação nem votação. O resultado vem dos dados abertos da Câmara dos Deputados, '
    + `com registros de ${dia(d.edicao.periodo.inicio)} a ${dia(d.edicao.periodo.fim)}. A nota é a do ${CONFIG.indiceNome} (${CONFIG.indiceSigla}), de 0 a 100.`
  const metodo = `A metodologia é a ${versao(d.metodologia)}, pública em`
  const codigo = 'O código do cálculo está em'
  const medida = 'O prêmio mede atividade registrada, não mérito.'
  const anexo = varios
    ? 'Os certificados seguem em anexo, em PDF, e o gabinete pode divulgá-los.'
    : 'O certificado segue em anexo, em PDF, e o gabinete pode divulgá-lo.'
  const resposta = 'Para contestar um dado ou pedir que o Observatório não escreva mais a este endereço, basta responder a este e-mail.'
  const resumo = `${varios ? 'Certificados' : 'Certificado'} de 1º lugar em anexo, com o código de verificação.`

  const apoio = `margin:4px 0 0;font-family:${FONTE};font-size:15px;line-height:22px;color:${COR.apoio};`
  const itens = certificados.map((c, i) => `<tr><td class="fio" style="padding:14px 0;border-top:1px solid ${COR.fio};${i === certificados.length - 1 ? `border-bottom:1px solid ${COR.fio};` : ''}">
<p class="t1" style="margin:0;font-family:${FONTE};font-size:18px;line-height:24px;font-weight:700;color:${COR.tinta};">${esc(umaLinha(c.categoria.titulo))}</p>
<p class="t2" style="${apoio}">${esc(resultado(c))}</p>
<p class="t2" style="${apoio}">Certificado <span class="t1" style="font-family:${MONO};font-weight:700;color:${COR.tinta};">${esc(c.codigo)}</span>. ${ligacao(enderecoDeVerificacao(c.codigo), 'Verificar o código')}</p>
</td></tr>`).join('\n')

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(assunto)}</title>
<style>${CSS}</style>
</head>
<body class="fundo" style="margin:0;padding:0;background:${COR.papel};">
<div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:${COR.papel};">${esc(resumo)}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="fundo" style="background:${COR.papel};">
<tr><td align="center" style="padding:0;">
<table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" class="fundo" style="width:100%;max-width:600px;background:${COR.papel};">
<tr><td class="pad" bgcolor="${COR.verde}" style="padding:18px 32px;background:${COR.verde};font-family:${FONTE};font-size:18px;line-height:24px;font-weight:700;color:#ffffff;">${esc(CONFIG.nome)}</td></tr>
${o.prova ? `<tr><td class="pad aviso" bgcolor="${COR.aviso}" style="padding:12px 32px;background:${COR.aviso};font-family:${FONTE};font-size:14px;line-height:20px;font-weight:700;color:${COR.tinta};">${esc(prova)}</td></tr>\n` : ''}<tr><td class="pad" style="padding:28px 32px 8px;">
<h1 class="t1" style="margin:0 0 20px;font-family:${FONTE};font-size:24px;line-height:30px;font-weight:700;color:${COR.tinta};">${esc(titulo)}</h1>
${paragrafo(esc(saudacao))}
${paragrafo(esc(abertura))}
${paragrafo(esc(semCusto))}
</td></tr>
<tr><td class="pad" style="padding:0 32px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
${itens}
</table>
</td></tr>
<tr><td class="pad" style="padding:24px 32px 8px;">
${paragrafo(`${completo} ${ligacao(`${site}/premiacao/`)}.`)}
${paragrafo(esc(regras))}
${paragrafo(`${esc(metodo)} ${ligacao(`${site}/metodologia/`)}. ${codigo} ${ligacao(`${site}/codigo/`)}.`)}
${paragrafo(esc(medida))}
${paragrafo(esc(anexo))}
${paragrafo(esc(resposta))}
${paragrafo(`<strong>${esc(CONFIG.nome)}</strong>`, 'margin-top:24px;')}
</td></tr>
<tr><td class="pad fio t2" style="padding:16px 32px 28px;border-top:1px solid ${COR.fio};font-family:${FONTE};font-size:13px;line-height:20px;color:${COR.apoio};">${ligacao(site)} · <a class="lk" href="mailto:${esc(CONFIG.emailResposta)}" style="color:${COR.verde};text-decoration:underline;">${esc(CONFIG.emailResposta)}</a></td></tr>
</table>
</td></tr>
</table>
</body>
</html>
`

  // No texto puro o endereço fecha a linha, sem ponto depois: o programa de e-mail não cola a pontuação no link.
  const texto = [
    ...(o.prova ? [prova, ''] : []),
    titulo,
    '',
    saudacao,
    '',
    abertura,
    '',
    semCusto,
    '',
    ...certificados.flatMap((c) => [
      umaLinha(c.categoria.titulo),
      resultado(c),
      `Certificado ${c.codigo}. Verificação: ${enderecoDeVerificacao(c.codigo)}`,
      '',
    ]),
    `${completo} ${site}/premiacao/`,
    '',
    regras,
    '',
    `${metodo} ${site}/metodologia/`,
    `${codigo} ${site}/codigo/`,
    '',
    medida,
    '',
    anexo,
    '',
    resposta,
    '',
    CONFIG.nome,
    site,
    CONFIG.emailResposta,
    '',
  ].join('\n')

  return { assunto, html, texto }
}
