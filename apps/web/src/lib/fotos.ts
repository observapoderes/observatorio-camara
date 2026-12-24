/**
 * Fotos de fundo do site. Cada uma tem a própria licença Creative Commons.
 * Os arquivos ficam em public/fotos/<nome>-<largura>.{avif,webp}. As licenças exigem
 * autor, título, endereço, licença e aviso de alteração: tudo sai daqui, tanto o
 * crédito sobre a foto quanto a lista da página de créditos.
 */
export interface Licenca {
  nome: string
  url: string
}

const CC_BY_2: Licenca = { nome: 'CC BY 2.0', url: 'https://creativecommons.org/licenses/by/2.0/deed.pt-br' }
const CC_BY_SA_4: Licenca = { nome: 'CC BY-SA 4.0', url: 'https://creativecommons.org/licenses/by-sa/4.0/deed.pt-br' }

export interface Foto {
  titulo: string
  autor: string
  /** Órgão citado junto do autor, quando houver. */
  instituicao?: string
  licenca: Licenca
  /** Data em que a foto foi feita, AAAA-MM-DD. */
  data: string
  origem: string
  /** O que a foto mostra, para a página de créditos. No fundo ela é decorativa. */
  descricao: string
  largura: number
  altura: number
  /** Ponto que não pode sair do quadro (object-position). */
  foco: string
  /** Opacidade do véu de tinta: a menor que dá 4,5:1 ao texto branco em 99,5% dos pontos. */
  veu: number
}

const flickr = (id: string) => `https://www.flickr.com/photos/agenciasenado/${id}/`
const commons = (arquivo: string) => `https://commons.wikimedia.org/wiki/File:${arquivo}`

export const FOTOS = {
  'plenario-camara': {
    titulo: 'Plenário Ulysses Guimarães',
    autor: 'Boaventuravinicius',
    licenca: CC_BY_SA_4,
    data: '2024-10-25',
    origem: commons('Plen%C3%A1rio_Ulysses_Guimar%C3%A3es.jpg'),
    descricao: 'Plenário da Câmara visto das galerias, com o teto iluminado, as bancadas e o painel de votação.',
    largura: 1024,
    altura: 768,
    foco: '50% 50%',
    veu: 0.56,
  },
  'plenario-bancadas': {
    titulo: 'Plenário Ulysses Guimarães 2',
    autor: 'Boaventuravinicius',
    licenca: CC_BY_SA_4,
    data: '2024-10-25',
    origem: commons('Plen%C3%A1rio_Ulysses_Guimar%C3%A3es_2.jpg'),
    descricao: 'Bancadas e cadeiras do plenário da Câmara vistas do alto.',
    largura: 1024,
    altura: 768,
    foco: '50% 60%',
    veu: 0.55,
  },
  'congresso-amanhecer': {
    titulo: 'Congresso Nacional',
    autor: 'Edilson Rodrigues',
    instituicao: 'Agência Senado',
    licenca: CC_BY_2,
    data: '2018-01-16',
    origem: flickr('24858405017'),
    descricao: 'Congresso Nacional ao amanhecer, refletido no espelho d’água.',
    largura: 1024,
    altura: 682,
    foco: '50% 45%',
    veu: 0.52,
  },
  'congresso-cupulas': {
    titulo: 'Congresso Nacional',
    autor: 'Pedro França',
    instituicao: 'Agência Senado',
    licenca: CC_BY_2,
    data: '2019-01-07',
    origem: flickr('45734985415'),
    descricao: 'Torres e cúpulas do Congresso ao amanhecer, com a cúpula do Senado à esquerda.',
    largura: 1024,
    altura: 683,
    foco: '60% 45%',
    veu: 0.52,
  },
} as const satisfies Record<string, Foto>

export type NomeFoto = keyof typeof FOTOS

export const fontes = (nome: NomeFoto, ext: 'avif' | 'webp') =>
  `/fotos/${nome}-640.${ext} 640w, /fotos/${nome}-1024.${ext} ${FOTOS[nome].largura}w`

/** Autor, seguido do órgão quando houver. */
export const credito = (f: Foto) => (f.instituicao ? `${f.autor}/${f.instituicao}` : f.autor)
