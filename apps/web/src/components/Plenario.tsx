'use client'

import { Fragment, useMemo, type CSSProperties, type KeyboardEvent } from 'react'
import { NOME_UF } from '@/lib/ufs'
import {
  FOLGA_ESTADO,
  ORDEM_UFS,
  VIEWBOX,
  caminhoRaio,
  caminhosDasCadeiras,
  distribuirCadeiras,
  fileiraDaCadeira,
  posicaoSigla,
  type CadeiraBase,
} from '@/lib/plenario'

export { SeletorUf } from './ui/SeletorUf'

export interface CadeiraPlenario extends CadeiraBase {
  /** Preenchimento CSS (p. ex. `COR_VOTO.sim.fundo`). Sem `cor`, a cadeira aparece vazia (contorno, sem preenchimento). */
  cor?: string
  /** Cadeira vaga (sem titular): sempre vazia, mesmo com `cor`. */
  vaga?: boolean
}

export interface UfPlenario {
  uf: string
  /** A bancada em exercício, em qualquer ordem: a posição vem de `ordem` e do nome. O que faltar para o total aparece vago. */
  cadeiras: CadeiraPlenario[]
  /** Frase lida ao focar o raio, p. ex. "2 Sim e 1 Não". */
  resumo: string
}

interface PlenarioProps {
  ufs: UfPlenario[]
  ufEscolhida?: string | null
  aoEscolher: (uf: string) => void
  /** Contorno do raio escolhido: `tinta` em gráfico de voto; `brasil` em gráfico de uma cor só. */
  destaque?: 'tinta' | 'brasil'
  /** Descrição do gráfico, com o resultado: "Votação de 12/03: 52 Sim, 20 Não, 3 Abstenções". */
  rotulo: string
  /**
   * Preenchimento raio a raio, uma vez (página inicial): `espera` mostra as cadeiras ocupadas ainda vazias, até o
   * gráfico entrar na tela; `anima` as preenche na ordem dos raios, de dentro para fora. Sem a propriedade, o gráfico
   * aparece pronto. O movimento é de CSS (`.plenario-espera` e `.plenario-anima`, em globals.css).
   */
  entrada?: 'espera' | 'anima'
  className?: string
}

/** Desenho de cada UF que não depende do dado: calculado uma vez. */
const RAIOS = ORDEM_UFS.map((uf) => ({
  uf,
  alvo: caminhoRaio(uf, 4, 20),
  trilho: caminhoRaio(uf, 0, 0, FOLGA_ESTADO / 2),
  contorno: caminhoRaio(uf, 2, 2),
  sigla: posicaoSigla(uf),
  cadeiras: caminhosDasCadeiras(uf).map((d, i) => ({ d, fileira: fileiraDaCadeira(uf, i) })),
}))

/** Cadeiras da mesma fileira e da mesma cor viram um caminho só: cerca de 200 formas no lugar de 513. */
interface Trecho {
  fileira: number
  /** `null` é cadeira vazia. */
  cor: string | null
  d: string
}

/**
 * As 513 cadeiras da Câmara (DESIGN.md seção 6). Cada raio (uma UF) é um botão: toque, Enter e Espaço escolhem. O
 * trilho vai até a borda em todos, então o alvo é igual para 8 ou 70 cadeiras; o que muda é quanto dele a bancada
 * ocupa. Acompanhe com legenda, frase do placar, `SeletorUf` e uma tabela equivalente na mesma página.
 */
export default function Plenario({ ufs, ufEscolhida = null, aoEscolher, destaque = 'tinta', rotulo, entrada, className = '' }: PlenarioProps) {
  const dados = useMemo(() => {
    const porUf = new Map(ufs.map((u) => [u.uf, u]))
    return RAIOS.map((r) => {
      const u = porUf.get(r.uf)
      const trechos = new Map<string, Trecho>()
      distribuirCadeiras(r.uf, u?.cadeiras ?? []).forEach((c, i) => {
        const { d, fileira } = r.cadeiras[i]
        const cor = c && !c.vaga && c.cor ? c.cor : null
        const chave = `${fileira} ${cor}`
        const t = trechos.get(chave)
        if (t) t.d += d
        else trechos.set(chave, { fileira, cor, d })
      })
      return { ...r, resumo: u?.resumo ?? '', trechos: Array.from(trechos.values()) }
    })
  }, [ufs])
  const corDestaque = destaque === 'brasil' ? 'var(--brasil)' : 'var(--tinta)'

  const aoTeclar = (e: KeyboardEvent, uf: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      aoEscolher(uf)
    }
  }

  return (
    <svg
      viewBox={VIEWBOX}
      role="group"
      aria-label={rotulo}
      className={`block h-auto w-full max-w-[560px] ${entrada ? `plenario-${entrada}` : ''} ${className}`}
      style={{ touchAction: 'manipulation' }}
    >
      {dados.map(({ uf, alvo, trilho, contorno, sigla, resumo, trechos }, raio) => {
        const escolhida = uf === ufEscolhida
        const nome = NOME_UF[uf] ?? uf
        return (
          <g
            key={uf}
            className="plenario-uf"
            role="button"
            tabIndex={0}
            aria-pressed={escolhida}
            aria-label={resumo ? `${uf}, ${nome}: ${resumo}` : `${uf}, ${nome}`}
            onClick={() => aoEscolher(uf)}
            onKeyDown={(e) => aoTeclar(e, uf)}
          >
            <path className="alvo" d={alvo} />
            <path className="trilho-uf" d={trilho} />
            {trechos.map(({ fileira, cor, d }) => {
              const chave = `${fileira} ${cor}`
              const vazia = { fill: '#fff', stroke: 'var(--contorno)', strokeWidth: 0.7 }
              if (!cor) return <path key={chave} d={d} {...vazia} />
              if (!entrada) return <path key={chave} d={d} fill={cor} />
              // Com entrada, o contorno da cadeira vazia fica por baixo e some enquanto a cor aparece.
              const ordem = { '--i': raio, '--f': fileira } as CSSProperties
              return (
                <Fragment key={chave}>
                  <path className="cadeira-contorno" d={d} {...vazia} style={ordem} />
                  <path className="cadeira-cheia" d={d} fill={cor} style={ordem} />
                </Fragment>
              )
            })}
            {escolhida && <path d={contorno} fill="none" stroke={corDestaque} strokeWidth={2} pointerEvents="none" />}
            <text
              x={sigla.x}
              y={sigla.y}
              textAnchor="middle"
              dominantBaseline="central"
              fontSize={11}
              fontWeight={escolhida ? 700 : 500}
              fill={escolhida && destaque === 'brasil' ? 'var(--brasil)' : 'var(--tinta)'}
              pointerEvents="none"
            >
              {uf}
            </text>
          </g>
        )
      })}
    </svg>
  )
}
