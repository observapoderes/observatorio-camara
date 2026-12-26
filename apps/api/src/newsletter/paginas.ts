/**
 * Páginas HTML que a API devolve na newsletter: confirmar, cancelar e vetar. Cores de DESIGN.md, um só `<main>`,
 * foco visível, sem imagem nem script: a política de conteúdo destas páginas só libera estilo embutido e formulário
 * para a própria API. O GET só mostra; quem age é o POST do botão.
 */
import { CONFIG } from '../config'
import { COR, FONTE, RESSALVA, esc, semEsquema } from './email'

const CSS = `
*{box-sizing:border-box}
html{color-scheme:light}
body{margin:0;background:${COR.papel};color:${COR.tinta};font-family:${FONTE};font-size:16px;line-height:25px;min-height:100vh;display:flex;flex-direction:column}
a{color:${COR.marca};text-decoration:underline;text-underline-offset:3px}
a:hover,a:active{color:${COR.marcaEscuro}}
:focus-visible{outline:3px solid ${COR.marca};outline-offset:2px}
header{background:${COR.marca};padding:16px 24px}
.marca{color:#fff;font-weight:700;font-size:18px;text-decoration:none}
header :focus-visible{outline-color:#fff}
main{flex:1;width:100%;max-width:600px;padding:48px 24px 72px}
h1{margin:0 0 12px;font-size:32px;line-height:34px;font-weight:700;text-wrap:balance}
p{margin:0 0 16px;max-width:60ch}
.acoes{margin-top:24px;display:flex;flex-wrap:wrap;gap:16px;align-items:center}
button{min-height:44px;padding:0 18px;border:0;border-radius:2px;background:${COR.marca};color:#fff;font:600 16px ${FONTE};cursor:pointer}
button:hover{background:${COR.marcaEscuro}}
button.veto{background:${COR.brasil}}
button:focus-visible{outline-color:${COR.tinta}}
footer{border-top:1px solid ${COR.linha};color:${COR.tinta2};padding:24px;font-size:13px;line-height:18px}
footer p{margin:0 0 4px;max-width:none}
@media (max-width:640px){h1{font-size:28px;line-height:30px}main{padding:32px 16px 48px}header{padding:12px 16px}footer{padding:24px 16px}}`

/** Página de uma mensagem. Título e texto são escapados aqui; `extra` é HTML já pronto (o formulário). */
export function paginaMensagem(titulo: string, texto: string, extra = ''): string {
  const nome = esc(CONFIG.nome)
  const site = esc(CONFIG.siteUrl)
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>${esc(titulo)} · ${nome}</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<style>${CSS}</style></head>
<body>
<header><a class="marca" href="${site}">${nome}</a></header>
<main>
<h1>${esc(titulo)}</h1>
<p>${esc(texto)}</p>
${extra}
<p class="acoes"><a href="${site}">Voltar para ${esc(semEsquema(CONFIG.siteUrl))}</a></p>
</main>
<footer><p><strong>${nome}</strong></p><p>${esc(RESSALVA)}</p></footer>
</body></html>`
}

/** Página com um botão que envia um POST (confirmar ou cancelar). O rótulo diz o que acontece. */
export function paginaAcao(titulo: string, texto: string, rotulo: string, acao: string, token: string): string {
  return paginaMensagem(titulo, texto, `<form method="post" action="${esc(acao)}" class="acoes">
<input type="hidden" name="token" value="${esc(token)}">
<button type="submit">${esc(rotulo)}</button></form>`)
}

/** Formulário de veto de uma edição. O botão vai na cor de destaque: é a ação que impede o envio. */
export function formularioDeVeto(acao: string, edicao: string, assinatura: string): string {
  return `<form method="post" action="${esc(acao)}" class="acoes">
<input type="hidden" name="edicao" value="${esc(edicao)}"><input type="hidden" name="sig" value="${esc(assinatura)}">
<button type="submit" class="veto">Vetar esta edição</button></form>`
}
