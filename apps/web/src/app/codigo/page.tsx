import type { Metadata } from 'next'
import Link from 'next/link'
import { INDICE, NOME } from '@/lib/config'
import { redes } from '@/lib/meta'
import { Cod, P, Secao } from '@/components/texto'
import { estiloBotao } from '@/components/ui'
import { sourceFileHref, sourcePublication, temPaginaPropria } from '@/lib/public-source'

const TITULO = `Código aberto | ${NOME}`
const DESCRICAO = `O código que coleta os dados, calcula o ${INDICE} e mostra os resultados, no GitHub, sob licença MIT, e em pacote com SHA-256 para conferência.`

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: '/codigo/' },
  ...redes(TITULO, DESCRICAO, '/codigo/', 'website'),
}

/** Espelho do pacote. A auditoria do site e a do pacote só aceitam este endereço no GitHub. */
const ESPELHO = 'https://github.com/observapoderes/observatorio-camara'

/** Só os documentos têm página própria no site, porque a metodologia os cita. O resto se lê no GitHub. */
const DOCUMENTOS = sourcePublication.files.filter((f) => temPaginaPropria(f.path))

function tamanho(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  return `${(bytes / 1024).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} KB`
}

function dataCurta(valor: string): string {
  const [a, m, d] = valor.split('-')
  return `${d}/${m}/${a}`
}

const PLURAL = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'arquivo' : 'arquivos'}`

export default function CodigoPage() {
  const arquivos = sourcePublication.files
  const total = arquivos.reduce((soma, f) => soma + f.size, 0)

  return (
    <>
      <h1 className="titulo-pagina">Código aberto</h1>
      <p className="abertura mt-3 max-w-texto">
        O código que coleta os dados, calcula o {INDICE} e mostra os resultados está no GitHub. Você pode ler, rodar, modificar e redistribuir.
      </p>

      <Secao id="github" titulo="Ler no GitHub">
        <P>
          O código está no repositório público do Observatório dos Poderes, que mantém o projeto. Lá dá para abrir cada arquivo, buscar no código e
          ver o que mudou entre uma edição e outra: cada edição é um commit.
        </P>
        <div className="mt-5">
          <a href={ESPELHO} target="_blank" rel="noopener noreferrer" className={estiloBotao('principal', 'inline-flex items-center')}>
            Abrir o código no GitHub
          </a>
        </div>
      </Secao>

      <Secao id="pacote" titulo="Pacote para conferir">
        <dl className="corpo mt-3 grid gap-x-8 gap-y-1 sm:grid-cols-[max-content_1fr]">
          <dt className="font-semibold">Edição</dt>
          <dd><Cod>{sourcePublication.version}</Cod>{`, publicada em ${dataCurta(sourcePublication.publishedAt)}`}</dd>
          <dt className="font-semibold">Conteúdo</dt>
          <dd>{PLURAL(arquivos.length)}, {tamanho(total)} de texto</dd>
          <dt className="font-semibold">SHA-256</dt>
          <dd className="min-w-0 break-all"><Cod>{sourcePublication.archiveSha256}</Cod></dd>
        </dl>
        <div className="mt-5">
          <a href={sourcePublication.archiveUrl} className={estiloBotao('secundario', 'inline-flex items-center')}>
            Baixar o pacote (.zip)
          </a>
        </div>
        <p className="ressalva texto-medida mt-6">
          Para conferir o arquivo, calcule o SHA-256 dele no seu computador e compare com o valor acima. O pacote não traz os dados coletados: o
          programa busca tudo de novo nas fontes oficiais. Ficam fora dele também as rotinas de operação, a arte do certificado do prêmio e a
          montagem do texto da newsletter: sem elas, o pacote calcula e apura, mas não emite certificado nem monta a edição mensal.
        </p>
        <P>Cada edição sai primeiro aqui e depois vai para o GitHub. Para conferir uma cópia, vale o pacote desta página.</P>
      </Secao>

      <Secao id="licenca" titulo="Licença">
        <P>
          O código segue a licença MIT, no arquivo <Cod>LICENSE</Cod> do pacote. Ela permite usar, copiar, modificar e distribuir, desde que o aviso de
          direitos e a licença acompanhem cada cópia. Parte do código deriva do Observatório do Senado, publicado sob a mesma licença.
        </P>
        <P>
          O nome e a marca do {NOME} não entram nessa licença. As regras estão em{' '}
          <Link href="/marca/#uso" className="ligacao">Identidade visual</Link>.
        </P>
      </Secao>

      <Secao id="rodar" titulo="Como rodar">
        <P>
          Os comandos para coletar os dados e calcular a nota estão em{' '}
          <Link href="/metodologia/#reproduzir" className="ligacao">Como refazer a conta</Link>.
        </P>
      </Secao>

      <Secao id="documentos" titulo="Documentos">
        <P>A metodologia cita estes documentos, que também estão no repositório e no pacote.</P>
        <ul className="mt-4 border-t border-linha">
          {DOCUMENTOS.map((f) => (
            <li key={f.path} className="border-b border-linha">
              <Link href={sourceFileHref(f.path)} prefetch={false} className="ligacao inline-flex min-h-11 items-center break-all">
                {f.path}
              </Link>
            </li>
          ))}
        </ul>
      </Secao>
    </>
  )
}
