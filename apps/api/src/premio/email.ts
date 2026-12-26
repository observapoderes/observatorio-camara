/**
 * E-mail que entrega os certificados ao gabinete: um por premiado, com todos os certificados de primeiro lugar dele na
 * edição. O de segundo ou de terceiro lugar no Grande Prêmio vai em mensagem própria.
 * Função pura: o HTML e o texto puro dizem o mesmo.
 *
 * HTML de tabelas com estilo em linha e 600 px de largura. A única imagem é a marca na faixa, servida pelo site do
 * projeto; não há fonte remota, script nem pixel de leitura.
 * O `<style>` do cabeçalho só troca as cores no modo escuro e aperta as margens no celular: o programa de e-mail
 * que o descarta mostra a versão clara, completa.
 */
import { CONFIG } from '../config'
import { faixaDaMarca } from '../newsletter/email'
import { diaBrasilia } from '../services/legislatura'
import { categoriaComLugar, enderecoDeVerificacao, lugarDoCertificado, lugarPorExtenso } from './certificado-dados'
import type { DadosCertificado } from './tipos'

export interface OpcoesEmail {
  /** Cópia de teste: leva a faixa "PROVA" no assunto e no corpo. */
  prova?: boolean
  /** Quando o gabinete recebeu os certificados de primeiro lugar da mesma edição, se recebeu: a mensagem diz que complementa aquela. */
  anterior?: string | null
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

/**
 * A forma oficial de tratamento, pelo gênero que a emissão gravou no tratamento ou na linha de cargo: "Excelentíssima
 * Senhora Deputada Fulana". Quem teve o mandato encerrado não é chamado de deputado. Sem gênero gravado volta `null`,
 * e o e-mail fala ao gabinete.
 */
function tratamentoOficial(d: DadosCertificado, nome: string): string | null {
  const genero = /^Deputad([ao])\b/.exec(d.tratamento ?? d.cargo)?.[1]
  if (!genero) return null
  const senhor = genero === 'a' ? 'Excelentíssima Senhora' : 'Excelentíssimo Senhor'
  const encerrado = /^Deputad[ao] (?:em|entre) \d{4}/.test(d.tratamento ?? '')
  return encerrado ? `${senhor} ${nome}` : `${senhor} Deputad${genero} ${nome}`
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
  const lugar = lugarPorExtenso(d)
  return d.categoria.concorrentes === 1
    ? `Único concorrente da categoria, ${nota}.`
    : `${lugar[0].toUpperCase()}${lugar.slice(1)} lugar entre ${inteiro(d.categoria.concorrentes)} concorrentes, ${nota}.`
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
  const lugar = lugarDoCertificado(d)
  if (certificados.some((c) => lugarDoCertificado(c) !== lugar)) throw new Error('certificados de lugares diferentes não vão no mesmo e-mail')
  const varios = certificados.length > 1
  const site = CONFIG.siteUrl
  const titulo = umaLinha(d.edicao.titulo)
  const nome = umaLinha(d.premiado.nome)
  // Sem a legislatura, que o corpo já diz: o nome do premiado precisa caber na lista de mensagens do celular.
  const assunto = `${o.prova ? '[PROVA] ' : ''}Prêmio ${CONFIG.nome}: ${varios ? 'certificados' : 'certificado'} de ${lugar}º lugar de ${nome}${lugar > 1 ? ` no ${umaLinha(d.categoria.titulo)}` : ''}`

  const prova = 'PROVA. Cópia de teste, enviada a um endereço de conferência e não ao gabinete.'
  // A saudação usa a forma oficial de tratamento; o resto do texto evita concordância de gênero.
  const oficial = tratamentoOficial(d, nome)
  const saudacao = `${oficial ?? `Ao gabinete de ${nome}`},`
  const abertura = `O ${CONFIG.nome} tem a satisfação de comunicar que ${oficial ? 'Vossa Excelência' : 'o mandato'} obteve o ${lugarPorExtenso(d)} lugar `
    + `${varios ? `em ${quantas(certificados.length)}` : lugar > 1 ? `na categoria ${umaLinha(d.categoria.titulo)}` : 'na categoria abaixo'} do ${titulo}, `
    + `que reconhece a atividade parlamentar registrada de ${dia(d.edicao.periodo.inicio)} a ${dia(d.edicao.periodo.fim)}.`
  // O e-mail dos primeiros lugares diz que é a única mensagem da edição: quem o recebeu precisa saber por que chega outra.
  const complemento = o.anterior
    ? `Esta mensagem complementa a que enviamos em ${dia(diaBrasilia(new Date(o.anterior)))}, que continua válida, e traz só o certificado de ${lugarPorExtenso(d)} lugar.`
    : null
  const completo = 'O resultado completo está em'
  const regras = 'O prêmio não tem inscrição, indicação nem votação. O resultado decorre exclusivamente dos dados abertos da Câmara dos Deputados, '
    + `aplicados ao ${CONFIG.indiceNome} (${CONFIG.indiceSigla}), cuja metodologia e cujo código-fonte são públicos e podem ser conferidos por qualquer pessoa. `
    + `O ${CONFIG.nome} é uma iniciativa cidadã independente.`
  const metodo = 'A metodologia está em'
  const codigo = 'O código-fonte está em'
  const anexo = varios
    ? 'Seguem anexos os certificados em PDF. Para consultar cada um, informe o código em'
    : 'Segue anexo o certificado em PDF. Para consultá-lo, informe o código em'
  const divulgar = `O gabinete pode divulgar ${varios ? 'os certificados' : 'o certificado'} livremente.`
  const verificar = `${site}/premiacao/verificar/`
  const resposta = 'Dúvidas, correções ou pedido para que o Observatório não escreva mais a este endereço: basta responder a este e-mail. '
    + `O prêmio não tem custo nem contrapartida${complemento ? '' : ', e esta é a única mensagem desta edição'}.`
  const fecho = 'Respeitosamente,'
  const resumo = `${varios ? 'Certificados' : 'Certificado'} de ${lugar}º lugar em anexo, com o código de verificação.`

  const apoio = `margin:4px 0 0;font-family:${FONTE};font-size:15px;line-height:22px;color:${COR.apoio};`
  const itens = certificados.map((c, i) => `<tr><td class="fio" style="padding:14px 0;border-top:1px solid ${COR.fio};${i === certificados.length - 1 ? `border-bottom:1px solid ${COR.fio};` : ''}">
<p class="t1" style="margin:0;font-family:${FONTE};font-size:18px;line-height:24px;font-weight:700;color:${COR.tinta};">${esc(umaLinha(categoriaComLugar(c)))}</p>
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
${faixaDaMarca(COR.verde)}
${o.prova ? `<tr><td class="pad aviso" bgcolor="${COR.aviso}" style="padding:12px 32px;background:${COR.aviso};font-family:${FONTE};font-size:14px;line-height:20px;font-weight:700;color:${COR.tinta};">${esc(prova)}</td></tr>\n` : ''}<tr><td class="pad" style="padding:28px 32px 8px;">
<h1 class="t1" style="margin:0 0 20px;font-family:${FONTE};font-size:24px;line-height:30px;font-weight:700;color:${COR.tinta};">${esc(titulo)}</h1>
${paragrafo(esc(saudacao))}
${paragrafo(esc(abertura))}${complemento ? `\n${paragrafo(esc(complemento))}` : ''}
</td></tr>
<tr><td class="pad" style="padding:0 32px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
${itens}
</table>
</td></tr>
<tr><td class="pad" style="padding:24px 32px 8px;">
${paragrafo(`${completo} ${ligacao(`${site}/premiacao/`)}.`)}
${paragrafo(esc(regras))}
${paragrafo(`${esc(metodo)} ${ligacao(`${site}/metodologia/`)}. ${esc(codigo)} ${ligacao(`${site}/codigo/`)}.`)}
${paragrafo(`${esc(anexo)} ${ligacao(verificar)}. ${esc(divulgar)}`)}
${paragrafo(esc(resposta))}
${paragrafo(`${esc(fecho)}<br><strong>${esc(CONFIG.nome)}</strong>`, 'margin-top:24px;')}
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
    ...(complemento ? [complemento, ''] : []),
    ...certificados.flatMap((c) => [
      umaLinha(categoriaComLugar(c)),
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
    `${anexo} ${verificar}`,
    divulgar,
    '',
    resposta,
    '',
    fecho,
    CONFIG.nome,
    site,
    CONFIG.emailResposta,
    '',
  ].join('\n')

  return { assunto, html, texto }
}
