/**
 * O que o resto do sistema precisa saber do certificado do prêmio sem depender do desenho dele: a linha de cargo e o
 * tratamento gravados na emissão, o endereço de verificação e o nome do arquivo.
 *
 * O desenho do PDF fica fora do pacote público de código. Quem o carrega é só runtime/node/premio.ts, na aprovação
 * da edição; sem ele, o pacote calcula e apura, mas não emite certificado.
 */
import { intervalosDeExercicio, type RegistroSituacao } from '../calculo/exercicio'
import { SITE_OFICIAL } from '../config'
import type { DadosCertificado } from './tipos'

const ESTADOS: Readonly<Record<string, [nome: string, artigo: '' | 'o' | 'a']>> = {
  AC: ['Acre', 'o'], AL: ['Alagoas', ''], AM: ['Amazonas', 'o'], AP: ['Amapá', 'o'], BA: ['Bahia', 'a'],
  CE: ['Ceará', 'o'], DF: ['Distrito Federal', 'o'], ES: ['Espírito Santo', 'o'], GO: ['Goiás', ''],
  MA: ['Maranhão', 'o'], MG: ['Minas Gerais', ''], MS: ['Mato Grosso do Sul', ''], MT: ['Mato Grosso', ''],
  PA: ['Pará', 'o'], PB: ['Paraíba', 'a'], PE: ['Pernambuco', ''], PI: ['Piauí', 'o'], PR: ['Paraná', 'o'],
  RJ: ['Rio de Janeiro', 'o'], RN: ['Rio Grande do Norte', 'o'], RO: ['Rondônia', ''], RR: ['Roraima', ''],
  RS: ['Rio Grande do Sul', 'o'], SC: ['Santa Catarina', ''], SE: ['Sergipe', ''], SP: ['São Paulo', ''],
  TO: ['Tocantins', 'o'],
}

/** "Rio Grande do Norte"; sigla fora da lista volta como veio. */
export const nomeDoEstado = (uf: string) => ESTADOS[uf]?.[0] ?? uf

/** "pelo Acre", "por Alagoas", "pela Bahia". */
export function peloEstado(uf: string): string {
  const e = ESTADOS[uf]
  if (!e) return `por ${uf}`
  return `${e[1] ? `pel${e[1]}` : 'por'} ${e[0]}`
}

/**
 * A linha de cargo gravada na emissão. `emExercicio` é o da data oficial do prêmio; `sexo` é o campo da fonte,
 * 'F' ou 'M'. Quem não estava em exercício na data não sai como deputado em exercício, e sem o campo da fonte a
 * linha não supõe gênero. `tratamento` é o de `tratamentoForaDoExercicio`: quem segue com o mandato, licenciado ou
 * afastado, não sai como quem "exerceu o mandato", no passado.
 */
export function linhaDeCargo(
  p: { uf: string; partido: string; legislatura: number; emExercicio: boolean; sexo: string | null | undefined; tratamento?: string | null },
): string {
  const mandato = `${peloEstado(p.uf)} na ${p.legislatura}ª Legislatura, ${p.partido}`
  if (!p.emExercicio) {
    const comMandato = /^(Deputad[ao]) ((?:licenciad|afastad)[ao])$/.exec(p.tratamento ?? '')
    return comMandato ? `${comMandato[1]} Federal ${comMandato[2]} ${peloEstado(p.uf)}, ${p.partido}` : `Exerceu o mandato ${mandato}`
  }
  const sexo = p.sexo?.trim().toUpperCase()
  if (sexo === 'F') return `Deputada Federal ${peloEstado(p.uf)}, ${p.partido}`
  if (sexo === 'M') return `Deputado Federal ${peloEstado(p.uf)}, ${p.partido}`
  return `Mandato ${mandato}`
}

const diasEntre = (de: string, ate: string) => Math.round((Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / 86_400_000)

/** Situações do histórico oficial que encerram o mandato em curso. Licença, afastamento, suspensão e convocação não encerram. */
const ENCERRA_O_MANDATO = new Set(['SUPLENCIA', 'FIM_MANDATO', 'VACANCIA'])
/** Dias fora do mandato, entre uma passagem e outra, acima dos quais "entre X e Y" passaria por mandato contínuo. */
const MAIOR_INTERVALO = 31

/**
 * O tratamento, no certificado, de quem não estava em exercício na data oficial do prêmio. Sai do histórico de situação
 * que a Câmara publica, registro a registro, e não do campo calculado:
 *  - mandato encerrado (suplência, vacância ou fim de mandato): "Deputado entre 2023 e 2025", do primeiro ao último dia
 *    de mandato dentro do período da edição. Licença no meio não interrompe o período, porque quem se licencia segue
 *    com o mandato; saída e volta em poucos dias também não. Só os anos: com mês e ano a linha não cabe na coluna.
 *  - mandato em curso, com licença ou afastamento como último registro até a data: "Deputado licenciado", "Deputada afastada".
 * Volta `null`, e o certificado fica com a linha de cargo, quando o histórico não permite afirmar uma coisa nem outra:
 * sem o campo de sexo, com situação que este código não conhece ou com passagens separadas por mais de um mês.
 */
export function tratamentoForaDoExercicio(
  registros: RegistroSituacao[], p: { sexo: string | null | undefined; periodo: { inicio: string; fim: string } },
): string | null {
  const sexo = p.sexo?.trim().toUpperCase()
  if (sexo !== 'F' && sexo !== 'M') return null
  const a = sexo === 'F' ? 'a' : 'o'
  const comSituacao = registros.filter((r) => r.situacao)
  const mandatos = intervalosDeExercicio(comSituacao.filter((r) => r.situacao === 'Exercício' || ENCERRA_O_MANDATO.has(r.situacao!)), p.periodo)
  const ultimo = mandatos[mandatos.length - 1]
  if (!ultimo) return null
  if (ultimo.aberto) {
    // O registro mais recente até a data oficial; no mesmo instante, vale o que a fonte publica por último.
    let naData: RegistroSituacao | undefined
    for (const r of comSituacao) if (r.data_hora.slice(0, 10) <= p.periodo.fim && (!naData || r.data_hora >= naData.data_hora)) naData = r
    if (naData?.situacao === 'Licença') return `Deputad${a} licenciad${a}`
    if (naData?.situacao === 'Afastado') return `Deputad${a} afastad${a}`
    return null
  }
  for (let i = 1; i < mandatos.length; i++) if (diasEntre(mandatos[i - 1].ate, mandatos[i].de) - 1 > MAIOR_INTERVALO) return null
  const [de, ate] = [mandatos[0].de.slice(0, 4), ultimo.ate.slice(0, 4)]
  return de === ate ? `Deputad${a} em ${de}` : `Deputad${a} entre ${de} e ${ate}`
}

/** O lugar que o certificado atesta. Os de primeiro lugar não gravam o campo. */
export const lugarDoCertificado = (d: DadosCertificado): 1 | 2 | 3 => d.premiado.lugar ?? 1

const ORDINAIS = { 1: 'primeiro', 2: 'segundo', 3: 'terceiro' } as const
/** "segundo", para "segundo lugar". */
export const lugarPorExtenso = (d: DadosCertificado): string => ORDINAIS[lugarDoCertificado(d)]

/** "Grande Prêmio, 2º lugar"; no primeiro lugar, só o título da categoria. */
export const categoriaComLugar = (d: DadosCertificado): string =>
  d.premiado.lugar ? `${d.categoria.titulo}, ${d.premiado.lugar}º lugar` : d.categoria.titulo

const VERIFICAR = `${SITE_OFICIAL}/premiacao/verificar/`

/** Onde se confere um certificado. O endereço é fixo no código: certificado emitido não segue a configuração do ambiente. */
export const enderecoDeVerificacao = (codigo: string) => `${VERIFICAR}?codigo=${encodeURIComponent(codigo)}`

const semAcento = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

/** "certificado-premio-camara-57-destaque-acre-fulana-de-tal.pdf"; no segundo lugar, "...-grande-premio-2-lugar-fulana-de-tal.pdf" */
export const nomeDoArquivo = (d: DadosCertificado) =>
  ['certificado-premio-camara', semAcento(String(d.edicao.legislatura)), semAcento(d.categoria.titulo), d.premiado.lugar ? `${d.premiado.lugar}-lugar` : '', semAcento(d.premiado.nome)]
    .filter(Boolean).join('-') + '.pdf'
