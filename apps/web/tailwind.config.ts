import type { Config } from 'tailwindcss'

// Valores e nomes vêm do DESIGN.md (seção 2). Os nomes antigos ficam no fim do
// bloco de cores, apontando para os valores novos, só até as páginas migrarem.
const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  // Botao e estiloBotao montam o nome da classe (`botao-${variante}`): o Tailwind não o encontra no texto e as retiraria.
  safelist: ['botao-principal', 'botao-secundario', 'botao-perigo'],
  theme: {
    // Canto: 0 ou 2 px. Círculo (`rounded-full`) só em foto de deputado e na marca.
    borderRadius: {
      none: '0',
      sm: '2px',
      DEFAULT: '2px',
      md: '2px',
      lg: '2px',
      xl: '2px',
      '2xl': '2px',
      '3xl': '2px',
      full: '9999px',
    },
    // Sem sombra em lugar nenhum.
    boxShadow: {
      none: 'none',
      sm: 'none',
      DEFAULT: 'none',
      md: 'none',
      lg: 'none',
      xl: 'none',
      '2xl': 'none',
      inner: 'none',
    },
    extend: {
      colors: {
        papel: '#ffffff',
        gelo: '#f1f4f8',
        marca: '#0b6b3a',
        'marca-escuro': '#074f2a',
        'marca-lavado': '#e4f2e9',
        tinta: '#0b1220',
        'tinta-2': '#445062',
        'tinta-3': '#5f6b7c',
        contorno: '#7d8a9c',
        linha: '#c9d1dc',
        brasil: '#d40058',
        'voto-sim': '#2468db',
        'voto-nao': '#e8590c',
        'voto-nao-texto': '#b23c00',
        'voto-abstencao': '#2b3442',
        'nota-1': '#8bc7a3',
        'nota-2': '#50a175',
        'nota-3': '#2e8a55',
        'nota-4': '#0b6b3a',
        'nota-5': '#063a20',

        // PROVISÓRIOS: nomes antigos, mantidos só para as páginas ainda não
        // refeitas. Não use em tela nova; use os nomes do DESIGN.md acima.
        background: '#ffffff',
        surface: '#ffffff',
        panel: '#f1f4f8',
        border: '#c9d1dc',
        ink: '#0b1220',
        muted: '#445062',
        subtle: '#5f6b7c',
        primary: '#0b6b3a',
        'primary-hover': '#074f2a',
        accent: '#0b6b3a',
        'accent-hover': '#074f2a',
        'accent-ink': '#0b6b3a',
        success: '#0b6b3a',
        warning: '#b23c00',
        danger: '#d40058',
        info: '#0b6b3a',
      },
      fontFamily: {
        sans: ['var(--font-archivo)', '"Helvetica Neue"', 'Arial', 'sans-serif'],
        // PROVISÓRIOS: não há segunda família. Serifa antiga vira Archivo; mono, o monoespaçado do sistema.
        serif: ['var(--font-archivo)', '"Helvetica Neue"', 'Arial', 'sans-serif'],
        mono: ['ui-monospace', 'Menlo', 'Consolas', 'monospace'],
      },
      maxWidth: {
        conteudo: '1160px',
        texto: '68ch',
      },
    },
  },
  plugins: [require('@tailwindcss/typography')],
}

export default config
