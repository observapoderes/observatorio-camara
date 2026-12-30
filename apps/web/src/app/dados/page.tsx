import { legislaturaDoBuild } from '@/lib/legislatura-build'
import {
  caminhoCsv, dataDoFechamento, fraseDadosPlanilhaFinal, fraseDadosSemNota, legislaturaAnterior, rotuloLegislatura, textoLinkPlanilhaFinal,
} from '@/lib/legislatura'
import type { Metadata } from 'next'
import { redes } from '@/lib/meta'
import Link from 'next/link'
import FotoFundo from '@/components/FotoFundo'
import { estiloBotao, Tabela } from '@/components/ui'
import { Bloco, Cod, Externa, Lista, P, Secao } from '@/components/texto'
import { COLUNAS_DADOS, colunasDados } from '@/lib/dados'
import { API_PUBLICA, API_URL as API, INDICE, INDICE_NOME, NOME, SITE } from '@/lib/config'

const TITULO = `Dados do ranking: planilha e API | ${NOME}`
const DESCRICAO = `Baixe a planilha do ${INDICE}, veja o que traz cada uma das ${COLUNAS_DADOS.length} colunas, as rotas da API pública, as fontes da Câmara e como citar.`

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: '/dados/' },
  ...redes(TITULO, DESCRICAO, '/dados/', 'website'),
}

const ROTAS: [string, string][] = [
  ['/api/ranking.csv', 'A planilha, com uma linha por deputado.'],
  ['/api/ranking', 'O ranking em JSON: todos os deputados da legislatura, com nota, posição, faixa, dimensões e contagens.'],
  ['/api/deputado/{id}', 'Um deputado: a linha do ranking, os números que entraram na conta e o cadastro público.'],
  ['/api/deputado/{id}/proposicoes', 'Propostas e a etapa de cada uma. Aceita tipo (PEC, PLP, PL, PDL ou PRC) e etapa (0 a 4).'],
  ['/api/deputado/{id}/relatorias', 'Matérias em que apresentou parecer de relator.'],
  ['/api/deputado/{id}/votacoes', 'Votações nominais do Plenário em um ano. Aceita ano.'],
  ['/api/deputado/{id}/comissoes', 'Comissões e outros órgãos de que participa ou participou.'],
  ['/api/deputado/{id}/fiscalizacao', 'Requerimentos de informação e outros instrumentos de fiscalização.'],
  ['/api/deputado/{id}/discursos', 'Discursos em um ano. Aceita ano.'],
  ['/api/deputado/{id}/despesas', 'Despesas da cota em um ano, com resumo por tipo, mês e fornecedor. Aceita ano e tipo.'],
  ['/api/legislatura', 'Legislatura corrente, com datas e fase, e as arquivadas.'],
  ['/api/fontes', 'O que foi coletado, de onde e quando.'],
  ['/api/premio', 'Resultado do prêmio da legislatura, depois de divulgado: as categorias e o pódio de cada uma.'],
  ['/api/premio.csv', 'A planilha do prêmio, depois de divulgado: a nota de cada deputado avaliado, na conta da apuração.'],
  ['/api/premio/certificado/{codigo}', 'Um certificado do prêmio pelo código: situação, categoria, premiado e o SHA-256 do PDF.'],
  ['/api/premio/certificado/{codigo}/pdf', 'O PDF de um certificado válido, como foi emitido.'],
  ['/health', 'Estado da API, data do último cálculo e versão da metodologia.'],
]

const EXEMPLO_RANKING = `GET ${API_PUBLICA}/api/ranking

{
  "legislatura": 57,
  "fase": "plena",
  "metodologia": "v1",
  "calculadoEm": "2026-01-02T03:04:05.000Z",
  "dadosAte": "2026-01-01",
  "total": 3,
  "comPosicao": 2,
  "data": [
    {
      "deputadoId": 1,
      "nome": "Fulana de Tal",
      "partido": "ABC",
      "uf": "DF",
      "emExercicio": true,
      "meses": 30,
      "nota": 61.2,
      "posicao": 1,
      "faixa": [1, 2],
      "dimensoes": {
        "produtividade": 70.1,
        "efetividade": 58.3,
        ...
      },
      ...
    },
    ...
  ]
}`

const EXCEL = `Dados > De Texto/CSV
Origem do arquivo: 65001: Unicode (UTF-8)
Delimitador: Ponto e vírgula`

const R = `url <- "${API_PUBLICA}/api/ranking.csv"
d <- read.csv2(url, fileEncoding = "UTF-8-BOM")
head(d[, c("posicao", "nome", "uf", "nota")])`

const PYTHON = `import pandas as pd

url = "${API_PUBLICA}/api/ranking.csv"
df = pd.read_csv(url, sep=";", decimal=",", encoding="utf-8-sig")
print(df[["posicao", "nome", "uf", "nota"]].head())`

const citacao = (rotulo: string) => `${NOME}. ${INDICE_NOME} (${INDICE}), ${rotulo}, metodologia v1.
Planilha com dados até DD/MM/AAAA. ${SITE}/dados/.
Acesso em DD/MM/AAAA.`

export default async function DadosPage() {
  const todas = await legislaturaDoBuild()
  const leg = todas.corrente
  const rotulo = rotuloLegislatura(leg)
  const anterior = legislaturaAnterior(todas)
  const colunas = colunasDados({ legislatura: leg.numero, fase: leg.fase, mesesMinPosicao: leg.mesesMinPosicao })
  const fechamento = anterior ? dataDoFechamento(anterior) : null
  return (
    <>
      <FotoFundo foto="congresso-cupulas">
        <h1 className="titulo-pagina">Dados do ranking</h1>
        <p className="abertura mt-3 max-w-texto">
          Uma planilha com os deputados da {rotulo}: a nota de cada um, as cinco dimensões e os números que entram na conta. São os mesmos números das
          páginas do site.
        </p>
        {!leg.publicaNota && <p className="apoio mt-3 max-w-texto">{fraseDadosSemNota(leg)}</p>}
        <div className="mt-5">
          <a href={`${API}${caminhoCsv(leg.numero)}`} download className={estiloBotao('principal', 'inline-flex items-center')}>
            Baixar planilha
          </a>
        </div>
      </FotoFundo>

      <nav aria-label="Seções desta página">
        <ul className="corpo flex flex-wrap gap-x-6 gap-y-1">
          {[
            ['planilha', 'Como abrir a planilha'],
            ['colunas', 'Colunas'],
            ['api', 'API'],
            ['fontes', 'Fontes oficiais'],
            ['licenca', 'Licença'],
            ['citar', 'Como citar'],
          ].map(([id, titulo]) => (
            <li key={id}>
              <a className="ligacao" href={`#${id}`}>{titulo}</a>
            </li>
          ))}
        </ul>
      </nav>

      {anterior && (
        <Secao id="anterior" titulo="Legislatura anterior">
          {anterior.status === 'encerrada' && fechamento && anterior.csvSha256 && (
            <>
              <P>{fraseDadosPlanilhaFinal(anterior, fechamento)}</P>
              <p className="mt-2 break-all"><Cod>{anterior.csvSha256}</Cod></p>
            </>
          )}
          <p className="mt-3">
            <a href={`${API}${caminhoCsv(anterior.numero)}`} download className="ligacao">
              {anterior.status === 'encerrada' ? textoLinkPlanilhaFinal(anterior) : `Baixar a planilha da ${rotuloLegislatura(anterior)}, em fechamento (CSV)`}
            </a>
          </p>
        </Secao>
      )}

      <Secao id="planilha" titulo="Como abrir a planilha">
        <P>
          O arquivo é um CSV em UTF-8, separado por ponto e vírgula, com vírgula decimal. O nome traz a legislatura e a data dos dados. Tem uma linha
          por deputado: primeiro quem tem posição, na ordem dela, e depois os demais, em ordem alfabética.
        </P>
        <P>
          Campo sem valor fica vazio. Texto que começa com <Cod>=</Cod>, <Cod>+</Cod>, <Cod>-</Cod> ou <Cod>@</Cod> ganha um apóstrofo na frente, para o
          programa de planilha não o tomar por fórmula.
        </P>

        <h3 className="titulo-bloco mt-6">Excel</h3>
        <P className="!mt-2">
          Em um Excel configurado em português, o duplo clique no arquivo costuma abrir com acentos e colunas certos. Se algo sair trocado, abra por
          este caminho:
        </P>
        <Bloco rotulo="Passos no Excel">{EXCEL}</Bloco>

        <h3 className="titulo-bloco mt-6">LibreOffice Calc</h3>
        <P className="!mt-2">
          Use Arquivo, Abrir. Na janela de importação de texto, escolha o conjunto de caracteres Unicode (UTF-8) e marque Ponto e vírgula como
          separador. Para que valores como 61,2 sejam lidos como número, o idioma do documento deve ser Português (Brasil), ou marque Detectar números
          especiais.
        </P>

        <h3 className="titulo-bloco mt-6">R</h3>
        <Bloco rotulo="Código em R">{R}</Bloco>

        <h3 className="titulo-bloco mt-6">Python</h3>
        <Bloco rotulo="Código em Python">{PYTHON}</Bloco>
        <p className="apoio texto-medida mt-2 text-tinta-2">
          Na coluna <Cod>em_exercicio</Cod>, os valores são sim e nao, sem acento.
        </p>
      </Secao>

      <Secao id="colunas" titulo="Colunas da planilha">
        <P>São {colunas.length} colunas, na ordem do arquivo.</P>
        <Tabela legenda={`O que traz cada uma das ${colunas.length} colunas da planilha`} className="mt-4">
          <thead>
            <tr>
              <th scope="col" className="prende">Coluna</th>
              <th scope="col" className="hidden sm:table-cell">Tipo</th>
              <th scope="col">O que traz</th>
            </tr>
          </thead>
          <tbody>
            {colunas.map((c) => (
              <tr key={c.chave}>
                <th scope="row" className="prende">
                  <Cod>{c.chave}</Cod>
                </th>
                <td className="hidden whitespace-nowrap sm:table-cell">{c.tipo}</td>
                <td className="min-w-[16rem]">{c.descricao}</td>
              </tr>
            ))}
          </tbody>
        </Tabela>
      </Secao>

      <Secao id="api" titulo="API pública">
        <P>
          As rotas de dados da API são abertas e só de leitura, sem cadastro nem chave. O site usa as mesmas rotas. As únicas rotas que gravam são a da
          inscrição na newsletter e as do painel de administração, que só abre para a equipe do projeto. O endereço base é <Cod>{API_PUBLICA}</Cod>.
        </P>
        <Tabela legenda="Rotas públicas da API" className="mt-4">
          <thead>
            <tr>
              <th scope="col">Rota (GET)</th>
              <th scope="col">O que devolve</th>
            </tr>
          </thead>
          <tbody>
            {ROTAS.map(([rota, texto]) => (
              <tr key={rota}>
                <th scope="row" className="whitespace-nowrap font-normal">
                  <Cod>{rota}</Cod>
                </th>
                <td className="min-w-[16rem]">{texto}</td>
              </tr>
            ))}
          </tbody>
        </Tabela>
        <Lista>
          <li>
            <Cod>{'{id}'}</Cod> é o identificador do deputado nos Dados Abertos da Câmara. Ele aparece no endereço da página do deputado.
          </li>
          <li>
            As listas de um deputado vêm em páginas. Use <Cod>pagina</Cod>, a partir de 1, e <Cod>porPagina</Cod>, de 1 a 100 (o padrão é 20).
          </li>
          <li>
            Sem <Cod>ano</Cod>, as rotas que o aceitam devolvem o ano mais recente dos dados.
          </li>
          <li>
            As rotas de ranking, de deputado e de fontes aceitam <Cod>?legislatura={leg.numero}</Cod>. Sem o parâmetro, vale a legislatura corrente.
          </li>
          <li>
            Quem não tem posição vem com <Cod>posicao</Cod> e <Cod>faixa</Cod> nulas.
          </li>
        </Lista>

        <p className="corpo texto-medida mt-6">Exemplo de resposta, abreviado e com valores fictícios:</p>
        <Bloco rotulo="Exemplo de resposta de /api/ranking">{EXEMPLO_RANKING}</Bloco>

        <h3 className="titulo-bloco mt-6">Limite de uso</h3>
        <Lista className="!mt-2">
          <li>
            As rotas que começam com <Cod>/api/</Cod> aceitam até 120 pedidos por minuto de cada endereço de rede. Acima disso, a resposta é 429, com{' '}
            <Cod>Retry-After: 60</Cod>.
          </li>
          <li>
            Há também um teto para a soma de todos os endereços. Quando ele é atingido, a resposta é 503, com <Cod>Retry-After: 30</Cod>.
          </li>
          <li>O ranking muda uma vez por semana. Para uma análise completa, baixe a planilha em vez de pedir um deputado por vez.</li>
          <li>
            Programas e planilhas leem a API direto. No navegador, a leitura por script só funciona nas páginas deste site.
          </li>
        </Lista>
      </Secao>

      <Secao id="fontes" titulo="Fontes oficiais">
        <P>
          Os números vêm da Câmara dos Deputados. A <Link href="/metodologia/#fontes" className="ligacao">metodologia</Link> diz qual informação entra em
          cada dimensão.
        </P>
        <Lista>
          <li>
            <Externa href="https://dadosabertos.camara.leg.br">Dados Abertos da Câmara</Externa>: deputados, histórico do mandato, proposições, votações,
            eventos, comissões, discursos e despesas da cota.
          </li>
          <li>
            <Externa href="https://www.camara.leg.br/SitCamaraWS/sessoesReunioes.asmx">SitCamaraWS</Externa>: presença por dia no Plenário.
          </li>
          <li>
            <Externa href="https://www.camara.leg.br/cota-parlamentar/">Cota parlamentar</Externa>: limites mensais por estado.
          </li>
        </Lista>
      </Secao>

      <Secao id="licenca" titulo="Licença">
        <Lista className="!mt-3">
          <li>
            <strong>Dados de origem.</strong> Os{' '}
            <Externa href="https://www2.camara.leg.br/termo-de-uso-e-politica-de-privacidade/termos-gerais">termos do portal da Câmara</Externa> permitem
            reproduzir as informações, desde que a fonte “Câmara dos Deputados” seja citada.
          </li>
          <li>
            <strong>Notas e planilha.</strong> Podem ser usadas, citadas e republicadas para fins jornalísticos, acadêmicos, cívicos e educacionais, com
            atribuição ao {NOME}, como dizem os <Link href="/termos/#uso" className="ligacao">Termos de uso</Link>.
          </li>
          <li>
            <strong>Código.</strong> Licença MIT, na página <Link href="/codigo/" className="ligacao">Código</Link>.
          </li>
          <li>
            <strong>Fotos.</strong> Não fazem parte da planilha. As de abertura das páginas têm licença Creative Commons, e as dos deputados são da Câmara. Os
            créditos estão em <Link href="/creditos/" className="ligacao">Créditos das fotos</Link>.
          </li>
          <li>
            <strong>Marca.</strong> Direitos reservados, com as regras em <Link href="/marca/" className="ligacao">Identidade visual</Link>.
          </li>
        </Lista>
      </Secao>

      <Secao id="citar" titulo="Como citar">
        <P>
          Informe a data dos dados (coluna <Cod>dados_ate</Cod>) e a versão da metodologia (coluna <Cod>metodologia</Cod>). O ranking muda toda semana, e
          sem elas ninguém consegue conferir o número depois.
        </P>
        <Bloco rotulo="Modelo de citação">{citacao(rotulo)}</Bloco>
        <p className="ressalva texto-medida mt-4">
          O {INDICE} descreve atividade registrada nas bases da Câmara. Não é medida oficial nem juízo sobre o mérito de um deputado. O projeto não tem
          vínculo com a Câmara, com partidos ou com o governo.
        </p>
      </Secao>
    </>
  )
}
