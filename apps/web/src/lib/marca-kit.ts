// Gerado por scripts/gerar-marca.mjs, com os arquivos de public/marca que a página /marca/ oferece.
// Não edite à mão: rode `node scripts/gerar-marca.mjs --kit` em apps/web.
// O desenho é a marca do Observatório da Câmara e não entra na licença MIT do código: o uso segue https://camara.observasenado.org/marca/

export type VersaoDaMarca = 'cor' | 'preta' | 'branca'

export interface ArquivoDaMarca {
  href: string
  bytes: number
}

export interface PngDaMarca extends ArquivoDaMarca {
  largura: number
  altura: number
}

export interface DesenhoDaMarca {
  id: string
  /** Quadro do SVG: dá a proporção do desenho. */
  largura: number
  altura: number
  versoes: readonly { versao: VersaoDaMarca; svg: ArquivoDaMarca; png: PngDaMarca | null }[]
}

/** O pacote com todos os arquivos e o LEIA-ME. A versão muda quando um desenho ou o texto muda. */
export const KIT = {
  "href": "/marca/observatorio-camara-marca.zip",
  "versao": "marca-5526992d938e",
  "bytes": 2242126,
  "sha256": "e1ec2ebed797041e535cbbbe4118e61ae49ce4876690a9791197961283d5752f",
  "arquivos": 28
} as const

/** Os cinco desenhos, cada um nas três versões de cor. O símbolo pequeno só existe em SVG. */
export const DESENHOS: readonly DesenhoDaMarca[] = [
  {
    "id": "assinatura-horizontal",
    "largura": 815.62,
    "altura": 240,
    "versoes": [
      {
        "versao": "cor",
        "svg": {
          "href": "/marca/assinatura-horizontal.svg",
          "bytes": 13490
        },
        "png": {
          "href": "/marca/png/assinatura-horizontal.png",
          "bytes": 141849,
          "largura": 2447,
          "altura": 720
        }
      },
      {
        "versao": "preta",
        "svg": {
          "href": "/marca/assinatura-horizontal-preta.svg",
          "bytes": 13490
        },
        "png": {
          "href": "/marca/png/assinatura-horizontal-preta.png",
          "bytes": 138766,
          "largura": 2447,
          "altura": 720
        }
      },
      {
        "versao": "branca",
        "svg": {
          "href": "/marca/assinatura-horizontal-branca.svg",
          "bytes": 13490
        },
        "png": {
          "href": "/marca/png/assinatura-horizontal-branca.png",
          "bytes": 104009,
          "largura": 2447,
          "altura": 720
        }
      }
    ]
  },
  {
    "id": "assinatura-empilhada",
    "largura": 240,
    "altura": 338,
    "versoes": [
      {
        "versao": "cor",
        "svg": {
          "href": "/marca/assinatura-empilhada.svg",
          "bytes": 13488
        },
        "png": {
          "href": "/marca/png/assinatura-empilhada.png",
          "bytes": 150767,
          "largura": 1200,
          "altura": 1690
        }
      },
      {
        "versao": "preta",
        "svg": {
          "href": "/marca/assinatura-empilhada-preta.svg",
          "bytes": 13488
        },
        "png": {
          "href": "/marca/png/assinatura-empilhada-preta.png",
          "bytes": 148804,
          "largura": 1200,
          "altura": 1690
        }
      },
      {
        "versao": "branca",
        "svg": {
          "href": "/marca/assinatura-empilhada-branca.svg",
          "bytes": 13488
        },
        "png": {
          "href": "/marca/png/assinatura-empilhada-branca.png",
          "bytes": 112112,
          "largura": 1200,
          "altura": 1690
        }
      }
    ]
  },
  {
    "id": "simbolo",
    "largura": 240,
    "altura": 240,
    "versoes": [
      {
        "versao": "cor",
        "svg": {
          "href": "/marca/simbolo.svg",
          "bytes": 27496
        },
        "png": {
          "href": "/marca/png/simbolo.png",
          "bytes": 439724,
          "largura": 1920,
          "altura": 1920
        }
      },
      {
        "versao": "preta",
        "svg": {
          "href": "/marca/simbolo-preta.svg",
          "bytes": 27496
        },
        "png": {
          "href": "/marca/png/simbolo-preta.png",
          "bytes": 432291,
          "largura": 1920,
          "altura": 1920
        }
      },
      {
        "versao": "branca",
        "svg": {
          "href": "/marca/simbolo-branca.svg",
          "bytes": 27496
        },
        "png": {
          "href": "/marca/png/simbolo-branca.png",
          "bytes": 321751,
          "largura": 1920,
          "altura": 1920
        }
      }
    ]
  },
  {
    "id": "simbolo-medio",
    "largura": 240,
    "altura": 240,
    "versoes": [
      {
        "versao": "cor",
        "svg": {
          "href": "/marca/simbolo-medio.svg",
          "bytes": 2887
        },
        "png": {
          "href": "/marca/png/simbolo-medio.png",
          "bytes": 93264,
          "largura": 1200,
          "altura": 1200
        }
      },
      {
        "versao": "preta",
        "svg": {
          "href": "/marca/simbolo-medio-preta.svg",
          "bytes": 2887
        },
        "png": {
          "href": "/marca/png/simbolo-medio-preta.png",
          "bytes": 91472,
          "largura": 1200,
          "altura": 1200
        }
      },
      {
        "versao": "branca",
        "svg": {
          "href": "/marca/simbolo-medio-branca.svg",
          "bytes": 2887
        },
        "png": {
          "href": "/marca/png/simbolo-medio-branca.png",
          "bytes": 69682,
          "largura": 1200,
          "altura": 1200
        }
      }
    ]
  },
  {
    "id": "simbolo-pequeno",
    "largura": 240,
    "altura": 240,
    "versoes": [
      {
        "versao": "cor",
        "svg": {
          "href": "/marca/simbolo-pequeno.svg",
          "bytes": 638
        },
        "png": null
      },
      {
        "versao": "preta",
        "svg": {
          "href": "/marca/simbolo-pequeno-preta.svg",
          "bytes": 638
        },
        "png": null
      },
      {
        "versao": "branca",
        "svg": {
          "href": "/marca/simbolo-pequeno-branca.svg",
          "bytes": 638
        },
        "png": null
      }
    ]
  }
]

/** As cores dos arquivos, com o papel de cada uma no desenho. */
export const CORES: readonly { id: string; nome: string; hex: string; rgb: readonly number[]; papel: string }[] = [
  {
    "id": "marca",
    "nome": "Verde",
    "hex": "#0B6B3A",
    "rgb": [
      11,
      107,
      58
    ],
    "papel": "símbolo"
  },
  {
    "id": "brasil",
    "nome": "Brasil",
    "hex": "#D40058",
    "rgb": [
      212,
      0,
      88
    ],
    "papel": "raio do Distrito Federal, só na versão em cores"
  },
  {
    "id": "tinta",
    "nome": "Tinta",
    "hex": "#0B1220",
    "rgb": [
      11,
      18,
      32
    ],
    "papel": "nome e versão preta"
  },
  {
    "id": "branco",
    "nome": "Branco",
    "hex": "#FFFFFF",
    "rgb": [
      255,
      255,
      255
    ],
    "papel": "fundo e versão branca"
  }
]
