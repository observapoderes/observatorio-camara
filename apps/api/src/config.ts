/**
 * Nome, índice e endereços do projeto. Trocar qualquer um é trocar a variável e publicar de novo:
 * nenhum outro arquivo da API escreve domínio nem sigla à mão.
 */
const texto = (nome: string, padrao: string): string => process.env[nome]?.trim() || padrao

export const CONFIG = {
  nome: texto('PROJETO_NOME', 'Observatório da Câmara'),
  indiceSigla: texto('INDICE_SIGLA', 'IDDep'),
  indiceNome: texto('INDICE_NOME', 'Índice de Desempenho dos Deputados'),
  siteUrl: texto('SITE_URL', 'https://camara.observasenado.org').replace(/\/+$/, ''),
  apiUrl: texto('API_URL', 'https://api-camara.observasenado.org').replace(/\/+$/, ''),
  /** Remetente e endereço de resposta dos e-mails que o projeto envia. */
  emailRemetente: texto('EMAIL_REMETENTE', 'Observatório da Câmara <camara@observasenado.org>'),
  emailResposta: texto('EMAIL_RESPOSTA', 'contato@observasenado.org'),
} as const

/** Origens que o navegador pode usar para ler a API: o site e, se houver, as extras separadas por vírgula. */
export function origensPermitidas(ambiente: string | undefined = process.env.ENVIRONMENT): string[] {
  const extras = (process.env.ORIGENS_EXTRAS ?? '').split(',').map((o) => o.trim()).filter(Boolean)
  const locais = ambiente === 'production' ? [] : ['http://localhost:3000', 'http://localhost:3001', 'http://127.0.0.1:3000']
  return [CONFIG.siteUrl, ...extras, ...locais]
}
