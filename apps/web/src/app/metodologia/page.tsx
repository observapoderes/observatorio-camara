import type { Metadata } from 'next'
import { redes } from '@/lib/meta'
import Link from 'next/link'
import FotoFundo from '@/components/FotoFundo'
import { Aviso, Tabela } from '@/components/ui'
import { Bloco, Cod, Externa, Lista, P, Secao } from '@/components/texto'
import { INDICE, INDICE_NOME, NOME, PRELIMINAR } from '@/lib/config'
import { DIMENSOES } from '@/lib/dimensoes'
import { legislaturaDoBuild } from '@/lib/legislatura-build'
import { caminhoArquivo, dataPorExtenso, legislaturaAnterior, periodoPorExtenso, rotuloLegislatura } from '@/lib/legislatura'

const TITULO = `Como a nota é calculada | ${NOME}`
const DESCRICAO = `Como o ${INDICE_NOME} (${INDICE}) é calculado: cinco dimensões, pesos, janela de tempo, fórmulas, fontes e limites da nota.`

export const metadata: Metadata = {
  title: TITULO,
  description: DESCRICAO,
  alternates: { canonical: '/metodologia/' },
  ...redes(TITULO, DESCRICAO, '/metodologia/', 'article'),
}

const INDICE_DA_PAGINA: [string, string][] = [
  ['mede', 'O que a nota mede'],
  ['fora', 'O que fica de fora'],
  ['janela', 'Janela e quem entra'],
  ['legislatura', 'Fases da legislatura'],
  ['conta', 'Da contagem à nota'],
  ['pesos', 'Pesos'],
  ['produtividade', 'Produtividade'],
  ['efetividade', 'Efetividade'],
  ['participacao', 'Participação'],
  ['fiscalizacao', 'Fiscalização'],
  ['cota', 'Uso da cota parlamentar'],
  ['tribuna', 'Tribuna, fora da nota'],
  ['posicao', 'Posição e faixa de posição'],
  ['premio', 'Prêmio da legislatura'],
  ['travas', 'Quando o cálculo para'],
  ['fontes', 'Fontes'],
  ['conferencia', 'Conferência'],
  ['limitacoes', 'Limitações conhecidas'],
  ['privacidade', 'Privacidade'],
  ['reproduzir', 'Como refazer a conta'],
  ['financiamento', 'Financiamento e independência'],
  ['versoes', 'Versões'],
  ['referencias', 'Referências'],
]

const ATO_43 = 'https://www2.camara.leg.br/legin/int/atomes/2009/atodamesa-43-21-maio-2009-588364-normaatualizada-cd-mesa.html'
const ATO_244 = 'https://www2.camara.leg.br/legin/int/atomes/2026/atodamesa-244-20-fevereiro-2026-798720-publicacaooriginal-178157-cd-mesa.html'
const ATO_281 = 'https://www2.camara.leg.br/legin/int/atomes/2026/atodamesa-281-14-dezembro-2026-800529-publicacaooriginal-182572-cd-mesa.html'
const REGIMENTO_PRESIDENTE = 'https://www2.camara.leg.br/a-camara/presidencia/atribuicoes'

/** 23 vira "0,23". */
const decimal = (peso: number): string => (peso / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const peso = (chave: (typeof DIMENSOES)[number]['chave']): string => decimal(DIMENSOES.find((d) => d.chave === chave)!.peso)

const FORMULA_DA_NOTA = `nota = ${DIMENSOES.map((d) => `${decimal(d.peso)} × ${d.nome.toLowerCase()}`).join('\n     + ')}`

const REFERENCIAS: { texto: string; href: string }[] = [
  { texto: 'Center for Effective Lawmaking. Methodology.', href: 'https://thelawmakers.org/methodology' },
  { texto: 'Goldstein, H.; Spiegelhalter, D. J. League tables and their limitations. JRSS Series A, v. 159, n. 3, 1996.', href: 'https://doi.org/10.2307/2983325' },
  { texto: 'Lemos, L. B.; Power, T. J. Determinantes do controle horizontal em parlamentos reativos. Dados, v. 56, n. 2, 2013.', href: 'https://doi.org/10.1590/s0011-52582013000200005' },
  { texto: 'OECD; JRC. Handbook on constructing composite indicators. 2008.', href: 'https://doi.org/10.1787/9789264043466-en' },
  { texto: 'Rey, B. Legislative effectiveness and informal institutions. Latin American Politics and Society, 2025.', href: 'https://doi.org/10.1017/lap.2025.10039' },
  { texto: 'Santos, C. D. M. O poder conclusivo das comissões na 52ª Legislatura. E-Legis, n. 1, 2008.', href: 'https://doi.org/10.51206/e-legis.v1i1.60' },
  { texto: 'Silva, R. Q. Fiscalização parlamentar pelo Congresso Nacional de 1988 a 2018. Agenda Política, v. 9, n. 3, 2021.', href: 'https://doi.org/10.31990/agenda.2021.3.11' },
  { texto: 'Volden, C.; Wiseman, A. E. Legislative effectiveness in the United States Congress. Cambridge University Press, 2014.', href: 'https://doi.org/10.1017/cbo9781139032360' },
]

export default async function MetodologiaPage() {
  const todas = await legislaturaDoBuild()
  const leg = todas.corrente
  const anterior = legislaturaAnterior(todas)
  const rotulo = rotuloLegislatura(leg)
  return (
    <>
      <FotoFundo foto="plenario-bancadas">
        <h1 className="titulo-pagina">Como a nota é calculada</h1>
        <p className="abertura mt-3 max-w-texto">
          O {INDICE_NOME} ({INDICE}) resume, de 0 a 100, a atividade de cada deputado registrada nos dados abertos da Câmara. Esta página traz a
          conta inteira.
        </p>
        <p className="mt-4 text-[15px] leading-6">
          Versão 1{PRELIMINAR ? ', preliminar' : ''}, de 24/12/2026.{' '}
          <a href="#versoes" className="text-papel underline underline-offset-4">
            Ver as versões
          </a>
        </p>
      </FotoFundo>

      {PRELIMINAR && (
        <Aviso titulo="Metodologia em revisão" className="max-w-texto">
          <p>
            Esta é a primeira versão. Ela segue em revisão até o fim do cálculo completo, e notas, pesos e posições ainda podem mudar.
          </p>
        </Aviso>
      )}

      <div className="mt-8 grid gap-x-10 gap-y-8 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <h2 className="titulo-secao">A conta em resumo</h2>
          <P>
            Cada deputado recebe uma nota de 0 a 100 em cada uma das cinco dimensões. A nota final é a soma delas, cada uma multiplicada pelo seu
            peso.
          </P>
          <Tabela legenda={`As cinco dimensões do ${INDICE} e seus pesos, que somam 1`} className="mt-4">
            <thead>
              <tr>
                <th scope="col">Dimensão</th>
                <th scope="col" className="num">Peso</th>
                <th scope="col" className="hidden sm:table-cell">O que conta</th>
              </tr>
            </thead>
            <tbody>
              {DIMENSOES.map((d) => (
                <tr key={d.chave}>
                  <th scope="row">
                    <a className="ligacao-sutil" href={`#${d.chave}`}>
                      {d.nome}
                    </a>
                    <span className="mt-0.5 block text-[13px] font-normal leading-[18px] text-tinta-2 sm:hidden">{d.descricao}</span>
                  </th>
                  <td className="num">{decimal(d.peso)}</td>
                  <td className="hidden sm:table-cell">{d.descricao}</td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        </div>

        <div className="lg:col-span-5">
          <h2 className="titulo-bloco">Período</h2>
          <p className="corpo mt-2">
            {rotulo}: {periodoPorExtenso(leg)}. A conta vai do primeiro dia até a data dos dados.
          </p>
          <h2 className="titulo-bloco mt-6">Quem tem posição</h2>
          <p className="corpo mt-2">
            {leg.publicaNota && leg.mesesMinPosicao !== null
              ? `Quem tem ao menos ${leg.mesesMinPosicao} meses de exercício na legislatura. Os demais aparecem com nota e sem posição.`
              : `Ninguém ainda. A primeira nota da ${rotulo} sai ${leg.notaAPartirDe ? `em ${dataPorExtenso(leg.notaAPartirDe)}` : 'no sétimo mês'}.`}
          </p>
          <h2 className="titulo-bloco mt-6">Limite da nota</h2>
          <p className="corpo mt-2">
            A nota descreve atividade registrada. Ela não avalia mérito, honestidade nem posição política, e não é recomendação de voto.
          </p>
        </div>
      </div>

      <nav aria-label="Seções desta página" className="secao">
        <h2 className="titulo-bloco mt-2">Nesta página</h2>
        <ol className="corpo mt-3 grid list-decimal gap-x-10 gap-y-1 pl-6 sm:grid-cols-2 lg:grid-cols-3">
          {INDICE_DA_PAGINA.map(([id, titulo]) => (
            <li key={id}>
              <a className="ligacao" href={`#${id}`}>
                {titulo}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <Secao id="mede" titulo="O que a nota mede">
        <P>
          A Câmara publica quem apresentou cada proposta, quem votou, quem esteve na sessão e quanto cada gabinete gastou da cota parlamentar. O{' '}
          {INDICE} junta esses registros em um número. A nota compara deputados da mesma legislatura entre si. Nota alta quer dizer taxas
          acima das da maior parte dos colegas, e o número não vale fora dessa comparação.
        </P>
        <P>
          Escolher indicadores e pesos também é uma escolha. Por isso publicamos a regra, o motivo de cada decisão e o{' '}
          <Link href="/codigo/" className="ligacao">código</Link>.
        </P>
      </Secao>

      <Secao id="fora" titulo="O que fica de fora">
        <Lista>
          <li>A qualidade e o mérito das propostas, o conteúdo dos votos e a posição política.</li>
          <li>Honestidade, processos judiciais e patrimônio.</li>
          <li>Negociação, articulação informal e trabalho na base eleitoral, que os dados não registram.</li>
          <li>Emendas e substitutivos, por falta de medida confiável nesta versão.</li>
          <li>
            Discursos, que aparecem no perfil e <a href="#tribuna" className="ligacao">não entram na conta</a>.
          </li>
        </Lista>
      </Secao>

      <Secao id="janela" titulo="Janela e quem entra">
        <P>
          A conta começa no primeiro dia da legislatura e vai até o dia da coleta. Na {rotulo}, começa em {dataPorExtenso(leg.inicio)}. O que cada
          deputado fez em legislaturas anteriores não soma.
        </P>
        <P>
          Entram todos os que exerceram o mandato na legislatura, inclusive suplentes que assumiram e quem já saiu. Quem não está mais no cargo
          aparece com a etiqueta Fora de exercício.
        </P>
        <P>
          Contamos os meses de exercício pelo histórico oficial de cada deputado: os dias em situação “Exercício” divididos por 30,4375, a duração
          média de um mês. Licença, suplência sem posse e vacância não contam.
        </P>
        <P>
          Chamamos de referência o grupo que fixa a média e a escala de cada dimensão. Mandatos de poucas semanas ficam fora dela, mas recebem nota
          medida pela mesma escala.
        </P>
      </Secao>

      <Secao id="legislatura" titulo="Fases da legislatura">
        <P>
          Com poucos meses de mandato, a comparação oscila demais. Por isso a nota e a posição aparecem em etapas:
        </P>
        <Tabela legenda="O que é publicado em cada momento da legislatura" className="mt-4">
          <thead>
            <tr>
              <th scope="col">Momento</th>
              <th scope="col">Nota</th>
              <th scope="col">Quem forma a referência</th>
              <th scope="col">Quem tem posição</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">1º ao 6º mês</th>
              <td>Não há, só registros</td>
              <td>Ninguém</td>
              <td>Ninguém</td>
            </tr>
            <tr>
              <th scope="row">7º ao 12º mês</th>
              <td>Sim, com aviso de parcial</td>
              <td>6 meses de exercício</td>
              <td>Quem está na referência</td>
            </tr>
            <tr>
              <th scope="row">13º ao 24º mês</th>
              <td>Sim</td>
              <td>12 meses de exercício</td>
              <td>Quem está na referência</td>
            </tr>
            <tr>
              <th scope="row">Depois do 24º mês</th>
              <td>Sim</td>
              <td>12 meses de exercício</td>
              <td>Quem tem 24 meses de exercício</td>
            </tr>
          </tbody>
        </Tabela>
        <P>
          {leg.publicaNota && leg.mesesMinReferencia !== null && leg.mesesMinPosicao !== null
            ? `Na fase atual da ${rotulo}, a referência reúne quem tem ${leg.mesesMinReferencia} meses ou mais de exercício, e a posição vai para quem tem ${leg.mesesMinPosicao} ou mais.`
            : `A ${rotulo} está nos seis primeiros meses: o site mostra os registros, sem nota nem posição.`}{' '}
          O exercício não precisa ser contínuo.
        </P>
        <P>
          Quando a legislatura termina, calculamos o ranking com os registros até o último dia dela. Entre 15 e 30 dias depois, esse resultado é
          congelado e vira arquivo permanente. A planilha final sai com um código SHA-256, que muda se qualquer número do arquivo mudar.
          {anterior && (
            <>
              {' '}
              O arquivo da {rotuloLegislatura(anterior)} está em{' '}
              <Link className="ligacao" href={caminhoArquivo(anterior.numero)}>
                {rotuloLegislatura(anterior)}
              </Link>
              .
            </>
          )}
        </P>
      </Secao>

      <Secao id="conta" titulo="Da contagem à nota">
        <P>A conta tem quatro passos, iguais para as cinco dimensões, com as exceções indicadas em cada uma.</P>

        <h3 className="titulo-bloco mt-8">1. Taxa</h3>
        <P className="!mt-2">
          Quem está há mais tempo no cargo acumula mais registros. Para comparar, usamos taxa por mês de exercício (produtividade e fiscalização) ou
          proporção (efetividade, participação e cota).
        </P>

        <h3 className="titulo-bloco mt-8" id="encolhimento">2. Ajuste para mandato curto</h3>
        <P className="!mt-2">
          Uma única proposta em um mês de mandato daria uma taxa enorme. Por isso aproximamos a taxa da média da referência, e aproximamos mais quem
          tem menos tempo. Na estatística, isso se chama encolhimento (shrinkage).
        </P>
        <Bloco rotulo="Fórmula do ajuste para mandato curto">{`taxa ajustada = (soma + média da referência × 12) / (meses + 12)`}</Bloco>
        <P>
          Com 12 meses de exercício, o registro do próprio deputado pesa metade. Com 36, pesa três quartos. Na participação e na cota, a soma é a
          proporção multiplicada pelos meses. Na efetividade, a conta usa 12 propostas no lugar de 12 meses.
        </P>
        <P>
          Quem não tem nenhum dado de participação ou de cota, por ter exercido o mandato por poucos dias, recebe a média da referência naquela
          dimensão.
        </P>

        <h3 className="titulo-bloco mt-8" id="percentil">3. Percentil</h3>
        <P className="!mt-2">A taxa ajustada vira um número de 0 a 100, que diz quanto da referência está abaixo dela.</P>
        <Bloco rotulo="Fórmula do percentil">{`percentil = 100 × (abaixo + iguais / 2) / N

N       tamanho da referência
abaixo  quantos da referência têm valor menor
iguais  quantos da referência têm o mesmo valor`}</Bloco>
        <P>
          Percentil 70 quer dizer que a taxa supera a de cerca de 70% da referência. Na cota a ordem se inverte: gastar uma fração menor do limite dá
          percentil maior.
        </P>
        <P>
          O percentil usa só a ordem. Um deputado com vinte vezes mais requerimentos que o colega seguinte fica só uma posição à frente dele naquela
          conta.
        </P>

        <h3 className="titulo-bloco mt-8">4. Soma com pesos</h3>
        <Bloco rotulo={`Fórmula do ${INDICE}`}>{FORMULA_DA_NOTA}</Bloco>
      </Secao>

      <Secao id="pesos" titulo="Pesos">
        <P>
          Partimos dos pesos do índice do Observatório do Senado. Lá, os discursos valem 0,12. Aqui eles saíram da nota, e distribuímos esse peso
          entre as outras cinco dimensões, na mesma proporção, com arredondamento.
        </P>
        <P>
          Os pesos são uma convenção do projeto, sem estimativa estatística por trás. A{' '}
          <a href="#posicao" className="ligacao">faixa de posição</a> mostra quanto a ordem depende deles.
        </P>
      </Secao>

      <Secao id="produtividade" titulo={`Produtividade, peso ${peso('produtividade')}`}>
        <P>Soma o que o deputado apresentou e o que relatou, por mês de exercício.</P>
        <Bloco rotulo="Fórmula da produtividade">{`produtividade = percentil( 0,7 × percentil(autoria por mês)
                         + 0,3 × percentil(relatorias por mês) )`}</Bloco>
        <P>
          <strong>Autoria.</strong> Cada proposta vale o peso do tipo dividido pelo número de proponentes. Uma PEC (peso 3) com 100 proponentes rende
          0,03 a cada um. Se todos levassem o crédito inteiro, a conta premiaria a assinatura coletiva.
        </P>
        <Tabela legenda="Peso de cada tipo de proposta" className="mt-4 max-w-texto">
          <thead>
            <tr>
              <th scope="col">Tipo</th>
              <th scope="col" className="num">Peso</th>
            </tr>
          </thead>
          <tbody>
            <tr><th scope="row">Proposta de emenda à Constituição (PEC)</th><td className="num">3,0</td></tr>
            <tr><th scope="row">Projeto de lei complementar (PLP)</th><td className="num">2,0</td></tr>
            <tr><th scope="row">Projeto de lei (PL)</th><td className="num">1,5</td></tr>
            <tr><th scope="row">Projeto de decreto legislativo (PDL)</th><td className="num">1,2</td></tr>
            <tr><th scope="row">Projeto de resolução da Câmara (PRC)</th><td className="num">1,0</td></tr>
          </tbody>
        </Tabela>
        <P>
          Requerimentos e indicações não contam. Na Câmara, 83% das autorias de indicação estão em 26 deputados, e a conta mediria sobretudo esse
          grupo.
        </P>
        <P>
          <strong>Relatoria.</strong> Conta cada matéria legislativa em que o deputado apresentou parecer de relator, em comissão ou no
          Plenário. Refazer o parecer da mesma matéria não soma. Pareceres sobre requerimentos, indicações, mensagens, sugestões e concessões de rádio e TV ficam fora. Só em 2025, um
          membro da Mesa assinou 8.151 pareceres sobre requerimento de informação.
        </P>
        <P>
          <strong>Homenagens.</strong> Proposta com o tema oficial “Homenagens e Datas Comemorativas” vale um quinto do peso, aqui e na efetividade. A
          proporção vem do índice de Volden e Wiseman para o Congresso dos Estados Unidos, que dá peso 1 a projetos comemorativos e 5 a
          substantivos. Quem atribui o tema é a Câmara. Proposta que tem outros temas além desse também vale um quinto, e proposta recente, ainda sem
          tema, vale o peso cheio.
        </P>
        <P>
          <strong>Fonte.</strong> Arquivos de proposições, autores e temas dos Dados Abertos da Câmara.
        </P>
        <P>
          <strong>Limite.</strong> A conta não enxerga a relevância do texto, projeto repetido ou fatiado, nem trabalho em substitutivo e emenda.
        </P>
      </Secao>

      <Secao id="efetividade" titulo={`Efetividade, peso ${peso('efetividade')}`}>
        <P>
          Mede até onde avançaram as propostas (PEC, PLP, PL, PDL e PRC) apresentadas na legislatura em que o deputado é o primeiro autor. Cada
          proposta vale a maior etapa que alcançou:
        </P>
        <Tabela legenda="Etapas da tramitação e pontos de cada uma" className="mt-4">
          <thead>
            <tr>
              <th scope="col" className="num">Etapa</th>
              <th scope="col">O que prova a etapa</th>
            </tr>
          </thead>
          <tbody>
            <tr><th scope="row" className="num">0</th><td>Nenhuma das situações abaixo</td></tr>
            <tr><th scope="row" className="num">1</th><td>Parecer favorável aprovado em comissão, ou proposta pronta para a pauta do Plenário</td></tr>
            <tr><th scope="row" className="num">2</th><td>Aprovada pela Câmara, no Plenário ou em comissão com poder de decidir</td></tr>
            <tr><th scope="row" className="num">3</th><td>Enviada à sanção, ou com veto em apreciação</td></tr>
            <tr><th scope="row" className="num">4</th><td>Transformada em norma</td></tr>
          </tbody>
        </Tabela>
        <Bloco rotulo="Fórmula da efetividade">{`E  = soma(peso × etapa) / (4 × soma dos pesos)
n  = (soma dos pesos)² / soma dos pesos²       (propostas efetivas)
E' = (E × n + média da referência × 12) / (n + 12)`}</Bloco>
        <P>
          O peso é o mesmo da produtividade. Quem tem duas propostas de peso igual, uma que virou norma e outra parada, fica com E igual a 0,5. O
          segundo passo é o ajuste para quem tem poucas propostas. Depois, E&rsquo; vira percentil.
        </P>
        <P>
          Quem não apresentou nenhuma proposta como primeiro autor recebe zero na dimensão e fica fora da média. Só o primeiro autor responde pelo
          andamento, porque uma PEC pode ter mais de uma centena de assinaturas.
        </P>
        <Lista>
          <li>Aprovação conclusiva em comissão vale o mesmo que aprovação no Plenário.</li>
          <li>Proposta de emenda à Constituição só chega à etapa 2 depois de aprovada nos dois turnos do Plenário.</li>
          <li>Projeto de resolução aprovado vira norma e passa direto à etapa 4.</li>
          <li>Projeto de decreto legislativo chega à etapa 2 no envio ao Senado e à etapa 4 na promulgação.</li>
          <li>Proposta apensada a outra recebe só a etapa própria.</li>
          <li>Urgência e mudança de regime não contam.</li>
          <li>Arquivamento posterior não apaga a etapa alcançada.</li>
        </Lista>
        <P>
          <strong>Fonte.</strong> Arquivos de proposições e de votações dos Dados Abertos da Câmara.
        </P>
        <P>
          <strong>Limite.</strong> A conta não enxerga o texto aproveitado em outra proposta. A própria Câmara informa que não há forma confiável de
          reproduzir a contagem oficial de aprovadas, feita em boa parte à mão. O critério acima é do projeto.
        </P>
      </Secao>

      <Secao id="participacao" titulo={`Participação, peso ${peso('participacao')}`}>
        <P>Junta três presenças. Todas contam só as datas em que o deputado estava em exercício.</P>
        <Bloco rotulo="Fórmula da participação">{`participação = 0,4 × dias + 0,3 × votações + 0,3 × comissões`}</Bloco>
        <Lista>
          <li>
            <strong>Dias:</strong> presença nos dias com sessão deliberativa do Plenário da Câmara.
          </li>
          <li>
            <strong>Votações:</strong> registro nas votações nominais do Plenário. Contam como participação o voto, a abstenção, a obstrução
            declarada, o registro de quem presidia a sessão (“Artigo 17”) e o voto secreto, que a fonte registra sem dizer qual foi. O presidente da Câmara não
            pode votar quando outro deputado preside, e essas votações saem da conta dele.
          </li>
          <li>
            <strong>Comissões:</strong> presença nas reuniões deliberativas das comissões permanentes em que o deputado é titular na data. Presidentes
            e vices de comissão contam como titulares. Reunião que não abriu por falta de quórum não entra.
          </li>
        </Lista>
        <P>
          Com menos de 5 reuniões de comissão no período, a parte das comissões sai, e as outras duas valem na proporção de 4 para 3.
        </P>

        <h3 className="titulo-bloco mt-8" id="ausencia-justificada">Ausência justificada</h3>
        <P className="!mt-2">
          Ausência justificada aceita pela Câmara sai da conta: o dia, as votações e as reuniões de comissão daquele dia não somam nem descontam. O
          motivo pode ser de saúde. Nós o descartamos antes de guardar o arquivo, e ele não aparece no site.
        </P>

        <h3 className="titulo-bloco mt-8" id="dias-do-congresso">Diferença para a página oficial de presença</h3>
        <P className="!mt-2">
          A página oficial de cada deputado soma também os dias em que só houve sessão conjunta do Congresso. Foram 4 em 2025 e 2 em 2026. O serviço
          que usamos não traz esses dias, então o total da Câmara pode ser um pouco maior que o nosso.
        </P>
        <P>
          Quem faltou à sessão da Câmara e esteve na do Congresso no mesmo dia aparece na fonte como “Presença (~)”. A Câmara conta esse dia como
          presença, e nós também.
        </P>
        <P>
          <strong>Fonte.</strong> Serviço de presença por dia da Câmara e arquivos de votações, eventos e comissões dos Dados Abertos.
        </P>
        <P>
          <strong>Limite.</strong> Os arquivos da Câmara não trazem a justificativa de falta em comissão. Quem falta à comissão com justificativa e
          comparece ao Plenário no mesmo dia fica com a falta. Obstrução feita sem registrar voto aparece como falta. Votação simbólica não tem lista de votantes, e o trabalho do suplente na comissão não entra.
        </P>
      </Secao>

      <Secao id="fiscalizacao" titulo={`Fiscalização, peso ${peso('fiscalizacao')}`}>
        <P>Conta os instrumentos que o deputado usou para cobrar informação ou apurar atos do governo e de outros órgãos:</P>
        <Lista>
          <li>requerimento de informação, individual ou por comissão;</li>
          <li>proposta de fiscalização e controle;</li>
          <li>convocação de ministro, em comissão ou no Plenário;</li>
          <li>solicitação ao Tribunal de Contas da União;</li>
          <li>comissão externa;</li>
          <li>pedido de comissão parlamentar de inquérito (CPI).</li>
        </Lista>
        <P>
          Cada instrumento vale 1, dividido pelo número de proponentes que a Câmara registra, por mês de exercício. O pedido de CPI feito por projeto de resolução conta
          aqui e fica fora da produtividade, para não valer duas vezes. Audiência pública não entra, porque em geral serve ao debate de mérito.
        </P>
        <P>
          <strong>Fonte.</strong> Arquivos de proposições e autores dos Dados Abertos da Câmara.
        </P>
        <P>
          <strong>Limite.</strong> A conta não diz se o pedido era bom, se houve resposta, nem o que o deputado fez em CPI sem requerimento próprio. O
          requerimento de informação é barato, individual e quase sempre encaminhado, e por isso domina a dimensão.
        </P>
      </Secao>

      <Secao id="cota" titulo={`Uso da cota parlamentar, peso ${peso('cota')}`}>
        <P>
          Compara o gasto do deputado com o limite mensal do estado dele, que já considera o custo de deslocamento reconhecido pela Câmara. Gastar uma
          fração menor do limite dá nota maior.
        </P>
        <Bloco rotulo="Fórmula do uso da cota">{`fração = soma(valor pago pela Câmara)
         / soma(limite mensal do estado × dias de exercício no mês / dias do mês)`}</Bloco>
        <P>
          O valor pago é o líquido de cada documento: já saíram a parte recusada pela Câmara (glosa) e a que passou do limite. Devoluções entram com sinal
          negativo.
        </P>
        <P>
          <strong>Até que mês.</strong> O deputado tem 90 dias para apresentar cada documento. Só entram os meses em que esse prazo já venceu para
          todos. Numa coleta de 24/12/2026, a conta vai até agosto de 2026. No resultado final da legislatura, os meses com prazo ainda aberto ficam
          fora.
        </P>
        <P>
          <strong>Que limite.</strong> Usamos a tabela do <Externa href={ATO_43}>Ato da Mesa 43/2009</Externa>, na redação que vale desde 01/02/2023, e
          os valores do <Externa href={ATO_244}>Ato da Mesa 244/2026</Externa> a partir de 20/02/2026, conferidos na{' '}
          <Externa href="https://www.camara.leg.br/cota-parlamentar/">página da cota</Externa>. O{' '}
          <Externa href={ATO_281}>Ato da Mesa 281/2026</Externa> corrige os limites a partir de 01/02/2027 e não traz a tabela por estado. Mês sem
          tabela conferida não entra na conta.
        </P>
        <P>
          O percentual gasto com divulgação da atividade parlamentar aparece ao lado, sem mudar a nota.
        </P>
        <P>
          <strong>Fonte.</strong> Despesas de cada deputado na API de Dados Abertos. O arquivo anual da Câmara não traz as passagens aéreas compradas
          pelo sistema dela, e por isso não o usamos.
        </P>
        <P>
          <strong>Limite.</strong> A dimensão informa economia no uso da cota. Ela não diz se o gasto foi adequado, e não localizamos estudo que ligue
          gasto menor a mandato melhor. Líderes, vice-líderes, presidentes e vices de comissão permanente, entre outros cargos, recebem um adicional que não entra no limite usado
          aqui. Por isso, e pelo saldo acumulado no ano, o uso pode passar de 100%.
        </P>
      </Secao>

      <Secao id="tribuna" titulo="Tribuna, fora da nota">
        <P>
          Os discursos aparecem no perfil de cada deputado com o nome Tribuna. Eles não entram na nota porque falar depende de inscrição, de liderança
          e de tempo de Plenário. A lista oficial também inclui falas de ordem: na amostra de 2025 que examinamos, 41% dos registros eram do tipo “Pela
          ordem”.
        </P>
      </Secao>

      <Secao id="posicao" titulo="Posição e faixa de posição">
        <P>
          A posição segue a nota publicada, com uma casa decimal. Em caso de empate, vale a nota sem o ajuste para mandato curto e, depois, o tempo de
          exercício. Persistindo o empate, a ordem é alfabética.
        </P>
        <P>
          Notas próximas podem trocar de lugar com uma mudança pequena no método. Por isso toda posição sai acompanhada de uma faixa. Refazemos a conta
          1.000 vezes, variando ao acaso:
        </P>
        <Lista>
          <li>cada peso, entre 75% e 125% do valor, com nova divisão para somar 1;</li>
          <li>a constante do ajuste para mandato curto, entre 6, 12 e 24;</li>
          <li>os pontos das etapas da efetividade, entre 0/1/2/3/4, 0/1/2/4/8 e 0/1,5/2,5/3,5/4.</li>
        </Lista>
        <P>
          A faixa publicada reúne 90% das posições obtidas, sem as 5% melhores e as 5% piores. O sorteio parte de uma semente fixa, que está no código:
          quem repetir a conta chega às mesmas faixas.
        </P>
        <P>
          A faixa mostra quanto a posição depende das nossas escolhas. Ela não cobre erro da fonte nem a escolha do percentil, e não deve ser lida como intervalo de confiança.
        </P>
        <P>
          Já fizemos comparações entre regras alternativas com os deputados em exercício. Elas precisam ser refeitas com todos os que exerceram o
          mandato, e por isso os resultados ainda não estão nesta página.
        </P>
      </Secao>

      <Secao id="premio" titulo="Prêmio da legislatura">
        <P>
          O Prêmio {NOME} usa este mesmo índice, sem fórmula nem peso próprios. A conta é refeita com os registros até 30 de novembro do último ano
          da legislatura, e concorre quem tem ao menos 24 meses de exercício até essa data. São 38 categorias: o país, as 5 regiões, as 27 unidades
          da federação (26 estados e o Distrito Federal) e as 5 dimensões.
        </P>
        <P>
          Como a nota, o prêmio descreve atividade registrada e não avalia mérito.{' '}
          <Link href="/premiacao/" prefetch={false} className="ligacao">
            Ver as regras e o resultado do prêmio
          </Link>
        </P>
      </Secao>

      <Secao id="travas" titulo="Quando o cálculo para">
        <P>
          Dado incompleto pode virar nota errada. O cálculo para, e o ranking anterior continua no ar, quando:
        </P>
        <Lista>
          <li>falta uma das fontes;</li>
          <li>mais de 25 deputados em exercício ficam sem registro de presença ligado a eles;</li>
          <li>há mês a contar na cota sem limite do estado conferido;</li>
          <li>mais de 90% da referência tem a mesma taxa em uma dimensão.
            Na efetividade o limite é 98%, porque no começo da legislatura quase nenhuma proposta avançou.</li>
        </Lista>
      </Secao>

      <Secao id="fontes" titulo="Fontes">
        <Lista>
          <li>
            <Externa href="https://dadosabertos.camara.leg.br">Dados Abertos da Câmara dos Deputados</Externa>: a API traz deputados, histórico do
            mandato, despesas da cota e discursos; os{' '}
            <Externa href="https://dadosabertos.camara.leg.br/swagger/api.html#staticfile">arquivos para baixar</Externa> trazem proposições, autores,
            temas, votações, eventos e composição das comissões.
          </li>
          <li>
            <Externa href="https://www.camara.leg.br/SitCamaraWS/sessoesReunioes.asmx">SitCamaraWS</Externa>: serviço da Câmara com a presença por dia
            no Plenário.
          </li>
          <li>
            <Externa href={ATO_43}>Ato da Mesa 43/2009</Externa> e atos que o alteram: regras e limites da cota parlamentar.
          </li>
        </Lista>
        <P>
          A data de cada coleta sai na rota <Cod>/api/fontes</Cod>, descrita em <Link href="/dados/#api" className="ligacao">Dados</Link>.
        </P>
      </Secao>

      <Secao id="conferencia" titulo="Conferência">
        <P>
          Antes da primeira publicação, doze deputados foram levantados nas páginas oficiais, num trabalho separado e sem acesso ao cálculo. Normas, discursos e gasto
          da cota deram os mesmos números nos doze. As outras diferenças têm causa identificada, como o apoio a proposta de emenda à Constituição, que
          a consulta oficial soma e o índice não. O relatório acompanha o <Link href="/codigo/" className="ligacao">pacote de código</Link>, em{' '}
          <Cod>docs/conferencia-v1.md</Cod>.
        </P>
      </Secao>

      <Secao id="limitacoes" titulo="Limitações conhecidas">
        <Lista>
          <li>
            <strong>Presença em comissão.</strong> O arquivo aberto marca presença em parte das reuniões que a página do deputado mostra como “Escusa” ou
            “Ausência justificada”. Foram 59 de 1.243 nos doze deputados conferidos. O índice segue o arquivo.
          </li>
          <li>
            <strong>Votações.</strong> Das 1.186 votações nominais que a página oficial mostra na legislatura até 24/12/2026, 13 faltam no arquivo
            aberto.
          </li>
          <li>
            <strong>Presidente da Câmara.</strong> Pelo{' '}
            <Externa href={REGIMENTO_PRESIDENTE}>art. 17 do Regimento Interno</Externa>, ele só vota no Plenário em votação secreta ou para desempatar, e
            só apresenta proposição como membro da Mesa. O registro de quem preside a sessão conta como participação, e a votação
            em que outro deputado presidia sai da conta dele. A regra vale só enquanto ele ocupa o cargo e não distingue o dia em que estava fora da
            Casa. A autoria e o tempo para
            comissões ficam menores, e a nota não compensa isso.
          </li>
          <li>
            <strong>Líderes.</strong> Negociação e orientação de bancada não aparecem nos dados.
          </li>
          <li>
            <strong>Propostas apensadas ou incorporadas.</strong> O texto de um projeto pode virar lei dentro de outro. No levantamento de 24/12/2026,
            7.657 das 7.663 propostas apensadas da legislatura estavam na etapa 0. O índice subestima esses autores.
          </li>
          <li>
            <strong>Sentido do parecer.</strong> O cálculo lê no texto da ementa se o parecer é favorável. Conferimos a regra em 3 casos até agora. Parecer de sentido indefinido não dá crédito.
          </li>
          <li>
            <strong>Situação da proposta.</strong> O campo oficial guarda o último registro da tramitação, que pode ser um ato administrativo.
          </li>
          <li>
            <strong>Relatorias.</strong> A Câmara não oferece lista de relatorias. Tratamos como relator quem assina o parecer. Relator designado que
            não apresentou parecer não aparece.
          </li>
          <li>
            <strong>Licença curta.</strong> O histórico não mostra licença que não mudou a situação do mandato. Ela aparece só como ausência
            justificada no Plenário.
          </li>
          <li>
            <strong>Tempo de tramitação.</strong> Proposta recente teve menos tempo para avançar.
          </li>
          <li>
            <strong>Fontes instáveis.</strong> A Câmara muda arquivos sem aviso, e o serviço de presença por dia é antigo, sem garantia de
            continuidade.
          </li>
          <li>
            <strong>Incentivo indesejado.</strong> Contagem publicada pode estimular apresentação em massa. Não há prova de que isso ocorra por causa de
            rankings. Acompanhamos o volume de propostas e de requerimentos de informação entre versões.
          </li>
        </Lista>
        <P>
          Achou um número que não bate com a fonte? Veja <Link href="/contato/#correcoes" className="ligacao">como pedir correção</Link>.
        </P>
      </Secao>

      <Secao id="privacidade" titulo="Privacidade">
        <Lista>
          <li>O motivo da ausência justificada é retirado antes de o arquivo ser guardado.</li>
          <li>O site e a API não mostram CPF de deputado nem de fornecedor.</li>
          <li>Os dados dos deputados vêm de publicação oficial da Câmara.</li>
        </Lista>
        <P>
          O que acontece com os dados de quem visita o site está na{' '}
          <Link href="/privacidade/" className="ligacao">política de privacidade</Link>.
        </P>
      </Secao>

      <Secao id="reproduzir" titulo="Como refazer a conta">
        <P>
          Baixe o pacote na página <Link href="/codigo/" className="ligacao">Código</Link>. São necessários Node e pnpm.
        </P>
        <Bloco rotulo="Comandos para coletar os dados e calcular a nota">{`pnpm install
DADOS_DIR=<pasta de dados> pnpm coletar
DADOS_DIR=<pasta de dados> pnpm calcular`}</Bloco>
        <P>
          A coleta guarda cópia local, respeita um intervalo entre pedidos e pode ser interrompida e retomada. Duas execuções sobre a mesma base devem
          dar o mesmo resultado.
        </P>
        <P>
          A fonte muda todo dia, e o ranking é recalculado uma vez por semana. Para conferir uma nota, compare antes a data dos dados que aparece ao
          lado dela.
        </P>
      </Secao>

      <Secao id="financiamento" titulo="Financiamento e independência">
        <P>
          O projeto aceita contribuições voluntárias. Quem contribui não escolhe dado, peso, regra nem resultado, e a conta é a mesma para todos os
          deputados. As regras estão em <Link href="/apoie/#politica" className="ligacao">Política de contribuições</Link>, e o endereço que recebe,
          em <Link href="/transparencia/" className="ligacao">Transparência financeira</Link>.
        </P>
      </Secao>

      <Secao id="versoes" titulo="Versões">
        <Tabela legenda="Versões da metodologia" className="mt-4 max-w-texto">
          <thead>
            <tr>
              <th scope="col">Versão</th>
              <th scope="col">Data</th>
              <th scope="col">O que mudou</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">v1{PRELIMINAR ? ', preliminar' : ''}</th>
              <td className="whitespace-nowrap">24/12/2026</td>
              <td>Primeira versão, adaptada da versão 5 do índice do Observatório do Senado.</td>
            </tr>
          </tbody>
        </Tabela>
        <P>
          Mudança de fórmula, peso ou fonte cria versão nova. A nota de uma versão não se compara com a de outra. As
          mudanças, com data, motivo e efeito, estão no{' '}
          <Link href="/metodologia/historico/" className="ligacao">histórico de correções e versões</Link>.
        </P>
      </Secao>

      <Secao id="referencias" titulo="Referências">
        <ul className="corpo texto-medida mt-3 space-y-2">
          {REFERENCIAS.map((r) => (
            <li key={r.href}>
              {r.texto} <Externa href={r.href}>{r.href.replace(/^https:\/\//, '')}</Externa>
            </li>
          ))}
        </ul>
        <P>As normas da cota e do Regimento Interno estão ligadas nas seções em que aparecem. Foram consultadas em 24/12/2026.</P>
      </Secao>
    </>
  )
}
