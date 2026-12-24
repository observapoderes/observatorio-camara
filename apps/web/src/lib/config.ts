// Nome, índice, endereços e contato do projeto. Trocar qualquer um é trocar a variável e publicar de novo:
// nenhum outro arquivo do site escreve domínio, sigla do índice nem e-mail à mão.
// As variáveis precisam ser lidas pelo nome inteiro para o Next embuti-las no site estático.
const limpo = (v: string | undefined, padrao: string): string => (v ?? '').trim() || padrao

export const NOME = limpo(process.env.NEXT_PUBLIC_PROJETO_NOME, 'Observatório da Câmara')
export const INDICE = limpo(process.env.NEXT_PUBLIC_INDICE_SIGLA, 'IDDep')
export const INDICE_NOME = limpo(process.env.NEXT_PUBLIC_INDICE_NOME, 'Índice de Desempenho dos Deputados')

/** Endereço público do site, sem barra no fim. */
export const SITE = limpo(process.env.NEXT_PUBLIC_SITE_URL, 'https://camara.observasenado.org').replace(/\/+$/, '')
/** Só o domínio, para escrever em texto e em imagem de compartilhamento. */
export const DOMINIO = SITE.replace(/^https?:\/\//, '')

/** Endereço público da API, o que aparece em textos e exemplos. */
export const API_PUBLICA = limpo(process.env.NEXT_PUBLIC_API_PUBLICA, 'https://api-camara.observasenado.org').replace(/\/+$/, '')
/** Endereço que o site consulta; no build e nos testes pode ser uma API local. */
export const API_URL = limpo(process.env.NEXT_PUBLIC_API_URL, API_PUBLICA).replace(/\/+$/, '')

/** Projeto da mesma família, de onde este código deriva. */
export const SITE_SENADO = 'https://observasenado.org'

/** Caixa única de contato: dúvidas, correções, imprensa e privacidade. */
export const EMAIL = limpo(process.env.NEXT_PUBLIC_EMAIL, 'contato@observasenado.org')

/** Primeira rodada no ar: aviso visível de que a metodologia está em revisão. `0` desliga. */
export const PRELIMINAR = process.env.NEXT_PUBLIC_PRELIMINAR !== '0'
