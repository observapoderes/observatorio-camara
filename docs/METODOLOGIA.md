# Metodologia do IDDep, versão 1

Índice de Desempenho dos Deputados. Texto de 24/12/2026, em revisão até o fim do cálculo completo.

Como ler as fontes: [01] a [06] são os relatórios de levantamento, pelo número do arquivo. O [02] (dados abertos), o [03] (medições) e o [04] (literatura) acompanham este documento no pacote de código, em `docs/levantamento/`; os outros são notas de trabalho. "rho" é a correlação de Spearman entre duas ordenações: 1 quer dizer a mesma ordem.

## 1. O que o índice mede e o que fica de fora

O IDDep resume, de 0 a 100, a atividade de cada deputado federal registrada nos dados abertos da Câmara dos Deputados. A nota compara deputados da mesma legislatura entre si. Ela não tem escala absoluta.

Entram cinco dimensões: produtividade, efetividade, participação, fiscalização e uso da cota parlamentar.

Ficam de fora:

- a qualidade e o mérito das propostas, o conteúdo dos votos e a posição política;
- honestidade, processos judiciais e patrimônio;
- negociação, articulação informal e trabalho na base eleitoral, que os dados não registram;
- emendas e substitutivos, por falta de medida confiável nesta versão;
- discursos, mostrados no perfil sem entrar na conta (seção 4.6).

A nota não é recomendação de voto. O projeto é independente e não tem vínculo com a Câmara. Escolher indicadores e pesos também é uma escolha, e por isso a conta é publicada inteira.

## 2. Janela, população e fases

**Janela.** Do primeiro dia da legislatura até o dia da coleta. Na 57ª Legislatura, desde 01/02/2023.

**Quem entra.** Todos os que exerceram o mandato na legislatura, inclusive quem já saiu. Na 57ª são 649 pessoas, com 513 em exercício em 24/12/2026 [02].

**Meses de exercício.** Dias em situação "Exercício" no histórico oficial (`/deputados/{id}/historico`), divididos por 30,4375. Licença, suplência e vacância não contam. O último dia do mandato, registrado às 23h59, conta. As exigências de 6, 12 e 24 meses são comparadas com uma casa decimal, como o site mostra. Terminada a legislatura, partido e estado são os do último registro dentro dela. A condição (Titular, Suplente ou Efetivado) é a do último exercício: o cadastro atual mostra "Não Eleito" para quem perdeu o mandato.

**Referência.** É o grupo que fixa a média e o percentil. Os demais recebem nota medida contra ele.

| Momento da legislatura | Nota | Referência | Posição |
|---|---|---|---|
| 1º ao 6º mês | não há, só registros | não há | não há |
| 7º ao 12º mês | sim, com aviso de parcial | 6 meses de exercício | quem está na referência |
| 13º ao 24º mês | sim | 12 meses de exercício | quem está na referência |
| depois do 24º mês | sim | 12 meses de exercício | quem tem 24 meses de exercício |

Entre notas iguais na casa decimal publicada, vale a nota sem o encolhimento da seção 3.2, depois mais meses de exercício e depois a ordem alfabética. Terminada a legislatura, o resultado é congelado entre 15 e 30 dias depois.

É a régua do Observatório do Senado [01]. Dos 513 em exercício em 24/12/2026, 499 tinham 12 meses ou mais e 473 tinham 24 ou mais [03]. Entre as 649 pessoas que exerceram o mandato, 554 estão na referência e 506 têm posição.

## 3. Da contagem à nota

A conta tem quatro passos, iguais para todas as dimensões, com as exceções indicadas.

### 3.1 Valor bruto

Uma taxa por mês de exercício (produtividade, fiscalização) ou uma proporção (efetividade, participação, cota). As fórmulas estão na seção 4.

### 3.2 Encolhimento

Quem tem poucos meses produz taxas instáveis. A taxa é aproximada da média da referência:

```
taxa ajustada = (soma + média da referência × 12) / (meses + 12)
```

Na participação e na cota, `soma` é a proporção multiplicada pelos meses. Na efetividade, a conta usa 12 propostas efetivas no lugar de 12 meses. Com o mandato mediano de 46,7 meses, o dado do próprio deputado pesa 0,80 [03].

### 3.3 Percentil

```
percentil = 100 × (abaixo + iguais / 2) / N
```

Quem não tem base para calcular a participação ou a cota (exercício de poucos dias, sem sessão ou sem mês fechado) recebe a média da referência nessa dimensão.

`N` é o tamanho da referência, `abaixo` é quantos dela têm valor menor e `iguais` é quantos empatam. Na cota a ordem se inverte: fração menor dá percentil maior.

O Senado usa z-score convertido em percentil normal em cinco das seis dimensões. Na Câmara a assimetria é grande e esse método junta quase todos no mesmo ponto: na fiscalização, o primeiro quartil, a mediana e o terceiro ficariam em 46,4, 46,6 e 47,0 [03]. O percentil empírico usa só a ordem.

### 3.4 Trava contra dado quebrado

Saiu a regra do Senado que zerava a dimensão quando mais de 50% da referência tinha o mesmo valor. Na fiscalização ela apagaria 2026, com 53,4% de zeros, e manteria 2023, com 35,3% [03].

No lugar dela, o cálculo para com erro, e o ranking anterior continua no ar, quando:

- falta uma fonte, inclusive as passagens SIGEPA nas despesas;
- mais de 25 deputados em exercício ficam sem registro de presença ligado a eles;
- há mês a contar na cota sem limite do estado conferido;
- mais de 90% da referência tem a mesma taxa bruta em uma dimensão (98% na efetividade, porque no começo da legislatura quase nenhuma proposta avançou: no sétimo mês da 57ª, 92% da referência ainda estava em zero).

A última comparação é feita antes do encolhimento. Depois dele, zeros de quem tem meses diferentes deixam de ser iguais e a trava perderia o efeito.

### 3.5 Pesos

| Dimensão | Senado | Redistribuído sem discursos [03] | Versão 1 |
|---|---|---|---|
| Produtividade | 0,20 | 0,227 | 0,23 |
| Efetividade | 0,24 | 0,273 | 0,27 |
| Participação | 0,20 | 0,227 | 0,23 |
| Fiscalização | 0,13 | 0,148 | 0,15 |
| Cota | 0,11 | 0,125 | 0,12 |
| Discursos | 0,12 | fora | fora |

São os pesos do Senado redistribuídos na proporção e arredondados para pontos inteiros. Peso, em soma linear, é taxa de troca entre dimensões (OECD; JRC, 2008) [04]. Estes são uma convenção, sem estimativa estatística por trás. A faixa de posição (seção 5) mostra quanto a ordem depende deles.

## 4. As dimensões

### 4.1 Produtividade (0,23)

**Fontes.** Arquivos `proposicoes`, `proposicoesAutores` e `proposicoesTemas`.

```
produtividade = percentil( 0,7 × percentil(autoria por mês) + 0,3 × percentil(relatorias por mês) )
```

O percentil externo existe porque a média de dois percentis varia menos que um percentil sozinho. Sem ele a dimensão pesaria na prática menos que os 0,23 anunciados.

**Autoria.** Para cada proposição, peso do tipo dividido pelo número de proponentes. Pesos: PEC 3; PLP 2; PL 1,5; PDL 1,2; PRC 1.

**Relatoria.** Pares distintos de deputado e proposição principal nos pareceres assinados pelo relator, em comissão (PRL, PRR, PRV e PES) e em Plenário (PRLP, PPP, PPR, PRLE, PEP e PSS). Contam só pareceres sobre matéria legislativa: PEC, PLP, PL, PDL, PRC, PDC, PLN e MPV. Ficam de fora requerimentos, indicações, mensagens, sugestões e concessões de rádio e TV (TVR). Um membro da Mesa assina milhares de pareceres sobre requerimento de informação, 8.151 em 2025 [03], e refazer o parecer da mesma matéria não soma. Quando a matéria é anterior à legislatura, o tipo dela vem da consulta de proposições da API.

**Homenagens.** Proposição com o tema oficial "Homenagens e Datas Comemorativas" vale 1/5 do peso, aqui e na efetividade. A proporção vem do índice de Volden e Wiseman, que dá peso 1 a projetos comemorativos, 5 a substantivos e 10 a substantivos e significativos (Center for Effective Lawmaking, página de metodologia, conferida em 24/12/2026). Há duas diferenças: a categoria deles também inclui renomeações e casos individuais, e o terceiro nível não foi adotado, porque depende de cobertura de imprensa. O tema é atribuído pela Câmara. Proposição com outros temas além desse também recebe 1/5, e proposição recente ainda sem tema vale o peso cheio.

**O que muda do Senado.**

- Requerimentos e indicações saem. Na Câmara, 83% das autorias de indicação estão em 26 deputados [03].
- A autoria é dividida entre os proponentes. O crédito integral premiaria a assinatura coletiva: a PEC tem mediana de 68 proponentes [03].
- A relatoria entra aqui. No Senado ela está em fiscalização.

**O que não dá para medir.** Relevância do texto, projeto repetido ou fatiado, trabalho em substitutivo e emenda.

### 4.2 Efetividade (0,27)

**Fontes.** Arquivos `proposicoes`, `votacoes` e `votacoesProposicoes`.

**Carteira.** Propostas normativas (PEC, PLP, PL, PDL, PRC) apresentadas na legislatura em que o deputado é o primeiro autor. Cada proposta vale a maior etapa alcançada:

| Etapa | Regra [03] |
|---|---|
| 0 | nenhuma das abaixo |
| 1 | parecer favorável aprovado em comissão; ou pronta para pauta no Plenário (situação 924 com órgão PLEN) |
| 2 | redação final aprovada, em comissão ou no Plenário; ou projeto, substitutivo ou subemenda aprovados no Plenário; ou PEC aprovada em segundo turno; ou situação 926, 1293 ou 1270 |
| 3 | em sanção (1150) ou com veto em apreciação (939) |
| 4 | transformada em norma (1140) |

```
E  = Σ(peso × etapa) / (4 × Σ peso)
n  = (Σ peso)² / Σ peso²            (propostas efetivas)
E' = (E × n + média da referência × 12) / (n + 12)
```

O peso é o da produtividade, com 1/5 para homenagens. Quem não tem proposta normativa como primeiro autor recebe zero na dimensão e não entra na média. É a regra herdada do Senado. Dos 513 em exercício, 503 tinham proposta [03].

**Regras próprias da Câmara.**

- A situação oficial publicada é só a última. A prova que ela dá é guardada no dia em que é vista e continua valendo depois de andamento posterior. Se a Câmara corrige a situação sem novo andamento, vale a correção.
- Aprovação conclusiva em comissão vale o mesmo que aprovação em Plenário.
- PRC aprovado vira norma e passa direto à etapa 4.
- PDL chega à etapa 2 no envio ao Senado e à etapa 4 na promulgação.
- Proposta apensada recebe só a etapa própria.
- PEC aprovada só no primeiro turno não chega à etapa 2. Até 24/12/2026 nenhuma PEC da legislatura parou nesse ponto.
- Urgência e mudança de regime não contam.

**O que não dá para medir.** O texto aproveitado em outra proposição e a contagem oficial de aprovadas. A equipe da Câmara informa que não há forma confiável de reproduzir essa contagem, feita em boa parte à mão [06]. O critério acima é do projeto.

### 4.3 Participação (0,23)

**Fontes.** SitCamaraWS (presença por dia no Plenário), arquivos `eventos`, `eventosPresencaDeputados`, `votacoes`, `votacoesVotos` e `orgaosDeputados`.

```
participação = 0,4 × dias + 0,3 × votações + 0,3 × comissões
```

- **Dias:** presença em dias com sessão deliberativa do Plenário da Câmara. Quem faltou à sessão da Câmara e esteve na sessão do Congresso no mesmo dia aparece como "Presença (~)". A Câmara conta o dia como presença, e o índice também. A página oficial de presença soma ainda os dias só com sessão conjunta do Congresso (8 na legislatura até 24/12/2026), que o serviço por dia não traz: o total dela pode passar o daqui por essa diferença.
- **Votações:** registro em votações nominais do Plenário. Obstrução declarada, "Artigo 17" (quem preside a sessão) e voto secreto, que a fonte registra vazio, contam como participação. As votações em que o presidente da Câmara, no cargo naquela data, não aparece na lista saem da conta dele: pelo art. 17, § 1º, do Regimento ele não vota quando outro deputado preside, salvo em votação secreta ou para desempatar. De fevereiro de 2025 a 24/12/2026 foram 257 de 603 votações. A regra vale só enquanto ele ocupa o cargo e não distingue o dia em que estava fora da Casa.
- **Comissões:** presença em reuniões deliberativas de comissão permanente em que o deputado é membro titular na data. Presidentes e vices de comissão contam como titulares. Reunião com situação "Encerrada (Termo)" não teve quórum para abrir e fica fora: são 281 na legislatura, nenhuma com votação, e a página oficial de presença em comissões só mostrou uma das 20 que caíram na conferência.

Com menos de 5 reuniões de comissão, valem os outros dois componentes na proporção 4:3. Todos os denominadores contam só datas em exercício.

**Ausência justificada.** Toda ausência justificada aceita pela Câmara sai da conta, com o dia, as votações e as reuniões de comissão daquele dia. O motivo pode ser de saúde e não é lido, guardado nem publicado. O relatório 03 sugeria neutralizar só saúde e missão oficial, o que exigiria ler o motivo. A ordem quase não muda entre as duas opções: rho 0,991 [03].

**O que muda do Senado.** Entra a presença por dia e a votação nominal passa a componente separado. A presença sozinha satura: a mediana de 2025 é 0,991 com saúde e missão neutras [03].

**O que não dá para medir.** Justificativa de falta em comissão: a página do deputado a mostra, os arquivos e a API não. Quem falta à comissão com justificativa e comparece ao Plenário no mesmo dia fica com a falta (18 das 71 faltas em comissão conferidas em dez deputados); obstrução feita sem registrar voto, que aparece como falta; decisões simbólicas, sem lista de votantes; trabalho de suplente em comissão.

### 4.4 Fiscalização (0,15)

**Fontes.** Arquivos `proposicoes` e `proposicoesAutores`.

| Instrumento | `codTipo` |
|---|---|
| Requerimento de informação (RIC), individual e por comissão | 148, 1017 |
| Proposta de fiscalização e controle (PFC) | 138 |
| Convocação de ministro, em comissão e no Plenário | 523, 356 |
| Solicitação ao Tribunal de Contas da União | 151 |
| Comissão externa | 349 |
| Pedido de comissão parlamentar de inquérito (RCP; também por requerimento ou projeto de resolução) | 143, 317, 400 |

Cada instrumento vale 1, dividido pelo número de proponentes, por mês de exercício. O tipo 400 é um projeto de resolução: conta aqui e fica fora da produtividade, para não valer duas vezes. Na 57ª Legislatura, até 24/12/2026, os 21 pedidos de CPI são todos do tipo 143. O crédito vai aos proponentes que a Câmara registra, não a todos os que assinaram.

**O que muda do Senado.** Lá a dimensão mede relatorias. Relatoria é trabalho distribuído pela presidência da comissão, e aqui vai para produtividade. Também sai o ajuste por cargo, porque cargo e instrumentos têm correlação baixa na Câmara (0,099) [03]. Audiência pública fica fora por servir, em geral, ao debate de mérito.

**O que não dá para medir.** A qualidade do pedido, a resposta obtida e a atuação em CPI sem requerimento próprio. O RIC é barato, individual e quase sempre encaminhado (Lemos; Power, 2013; Silva, 2021) [04]. O percentil limita a vantagem do volume extremo à posição, mas o RIC continua a dominar a dimensão.

### 4.5 Uso da cota parlamentar (0,12)

**Fontes.** `/deputados/{id}/despesas` e o Ato da Mesa 43/2009 com seus anexos.

```
fração = Σ(valor pago pela Câmara) / Σ(limite mensal da UF × dias de exercício no mês / dias do mês)
```

Gastar fração menor do limite dá nota maior.

- **Proporção no mês:** art. 11 do Ato 43/2009.
- **Meses contados:** até o último mês cujo prazo de 90 dias para apresentar documento já venceu (art. 4º, § 12). Numa coleta de 24/12/2026, a conta vai até agosto de 2026.
- **Limites a partir de 01/02/2027:** o Ato 281, de 14/12/2026, corrige os valores pelo IPCA e não traz a tabela por estado. Meses sem tabela conferida não entram.
- **Limites:** anexo do Ato 270/2023, em vigor desde 01/02/2023, e valores atualizados pelo Ato 244/2026, em vigor na publicação, 20/02/2026. Em fevereiro de 2026 cada dia usa o limite que valia nele. Essa divisão é convenção do projeto.
- **Valor:** o líquido de cada documento, que é o que a Câmara pagou, com o sinal do documento. A fonte publica o líquido ora positivo, ora negativo [02]. Documento menos glosa não serve: em 774 documentos da legislatura ele passa do que foi pago, em R$ 2,17 milhões ao todo. Com o líquido, 463 meses de doze deputados bateram com a página oficial, sem exceção.
- **Origem:** a API, porque o arquivo em lote não traz as passagens SIGEPA. Em um caso conferido, o lote somava R$ 42.389,43 e a API R$ 56.801,67, valor igual ao do portal [02].

**O que muda do Senado.** O gasto passa a ser comparado com o limite da UF, que já reflete o custo de deslocamento reconhecido pela Câmara. Sai o desconto para gasto com divulgação, que favorecia quem concentra a cota em propaganda [03]. O percentual de divulgação aparece ao lado.

**O que não dá para medir.** Se o gasto foi adequado. Nenhum estudo localizado mostra que gastar menos indique mandato melhor [04]. A dimensão informa economia no uso da cota e nada além disso.

### 4.6 Tribuna, fora da nota

Os discursos aparecem no perfil com o nome "Tribuna". O Senado os pontua como "transparência". Falar depende de inscrição, de liderança e de tempo de Plenário, e a contagem inclui falas de ordem: 41% da amostra de 2025 é "Pela ordem" [03]. O dado mede uso da palavra.

## 5. Faixa de posição

A posição exata engana quando as notas são próximas. Para cada deputado com posição, o cálculo é refeito 1.000 vezes, variando:

- cada peso entre 75% e 125% do valor, com nova divisão para somar 1;
- a constante do encolhimento entre 6, 12 e 24;
- a escala de pontos da efetividade entre 0/1/2/3/4, 0/1/2/4/8 e 0/1,5/2,5/3,5/4.

A faixa publicada vai do percentil 5 ao 95 das posições obtidas e aparece sempre junto da posição. O sorteio é uniforme, com semente fixa e publicada.

A faixa mostra a dependência das escolhas do método. Ela não cobre erro da fonte nem o método de normalização, e não deve ser lida como intervalo de confiança.

## 6. Sensibilidade

### 6.1 Já medida

Números de [03], sobre os 513 em exercício em 24/12/2026. Salvo indicação de legislatura, valem para 2025. Precisam ser refeitos com as 649 pessoas.

| Comparação | rho | Deslocamento médio / máximo |
|---|---|---|
| Autoria fracionada contra só 1º autor | 0,993 | 11 / 144 |
| Autoria integral contra só 1º autor | 0,881 | 52 / 282 |
| Autoria com teto no percentil 95 contra sem teto | 0,9998 | máximo 22 |
| Relatoria com 0,3 contra sem relatoria | 0,954 | não informado |
| Relatoria com 0,5 contra sem relatoria | 0,853 | não informado |
| Encolhimento na produtividade, legislatura | 0,994 | 6 / 127 |
| Encolhimento nas relatorias, legislatura | 0,989 | 9 / 158 |
| Encolhimento na fiscalização, legislatura | 0,905 | 33 / 380 |
| Efetividade com pontos 0/1/2/4/8 | 0,979 | não informado |
| Efetividade com pontos 0/1,5/2,5/3,5/4 | 0,993 | não informado |
| Efetividade com constante 6 / 24 | 0,994 / 0,995 | não informado |
| Efetividade com pesos iguais por tipo | 0,998 | não informado |
| Efetividade, todos os proponentes com crédito integral | 0,680 | máximo 417 |
| Apensada herda a principal até a etapa 1 | 0,973 | 23 / 186 |
| Justificadas neutras contra só saúde e missão | 0,991 | não informado |
| Justificada como falta contra saúde e missão neutras | 0,941 | não informado |
| Fiscalização com audiência pública contra sem | 0,727 | não informado |
| Cota absoluta contra fração do limite, sem SIGEPA | 0,903 | 45 / 246 |
| Cota com desconto de divulgação contra sem, sem SIGEPA | 0,726 | máximo 334 |

### 6.2 Medições no cálculo completo

Base de 24/12/2026: 649 pessoas, 554 na referência, 506 com posição.

**Conferência.** Doze deputados foram levantados na fonte oficial sem acesso ao cálculo. O resultado está em `docs/conferencia-v1.md`.

**Correlação de Spearman entre as dimensões, na referência.**

| | Produtividade | Efetividade | Participação | Fiscalização | Cota | Nota |
|---|---|---|---|---|---|---|
| Produtividade | 1,00 | -0,06 | 0,40 | 0,57 | -0,02 | 0,70 |
| Efetividade | -0,06 | 1,00 | 0,09 | -0,12 | -0,07 | 0,44 |
| Participação | 0,40 | 0,09 | 1,00 | 0,28 | -0,03 | 0,70 |
| Fiscalização | 0,57 | -0,12 | 0,28 | 1,00 | 0,10 | 0,58 |
| Cota | -0,02 | -0,07 | -0,03 | 0,10 | 1,00 | 0,17 |

**O quanto a ordem depende das escolhas.** Cada linha refaz o ranking com uma mudança e compara com o publicado.

| Mudança | rho | Deslocamento médio | Maior |
|---|---|---|---|
| Sem produtividade | 0,914 | 48 | 169 |
| Sem efetividade | 0,871 | 61 | 173 |
| Sem participação | 0,919 | 46 | 158 |
| Sem fiscalização | 0,965 | 30 | 107 |
| Sem cota | 0,979 | 25 | 76 |
| Pesos iguais | 0,972 | 26 | 116 |
| Sem encolhimento | 0,984 | 17 | 170 |
| Encolhimento de 6 ou de 24 meses | 0,998 | 6 | 40 |
| Etapas valendo 0, 1, 2, 4 e 8 | 0,996 | 8 | 104 |
| Sem reuniões de comissão | 0,951 | 33 | 178 |
| Cota sem as passagens SIGEPA | 0,986 | 18 | 101 |
| Cota sem divulgação | 0,971 | 27 | 101 |

**Faixas de posição.** Têm em média 55 posições, mediana de 54 e máximo de 168. Diferença menor que isso entre dois deputados não deve ser lida como diferença de desempenho.

**Comissões.** Ficam abaixo de 5 reuniões 51 pessoas, 10 delas na referência.

**Homenagens.** São 1.709 das 24.693 propostas. Em 1.353 delas há também outro tema. Outras 465 propostas ainda não têm tema.

**Cota.** A mediana de uso é 94,9% do limite. O SIGEPA responde por 17,8% do gasto, de 1,0% em Goiás a 27,1% no Pará.

**Ainda sem medida.** Gasto em licença sem convocação de suplente, período em que a cota é mantida (art. 11, § 2º).

### 6.3 Onde a versão 1 se afasta da literatura levantada

O relatório 04 recomenda caminhos que esta versão não seguiu. Eles ficam registrados para revisão:

- reduzir o peso da contagem de propostas, que subiu de 0,20 para 0,23 com a redistribuição;
- tirar a cota da nota ou reduzir seu peso, que subiu de 0,11 para 0,12;
- medir relatoria aprovada, dentro da efetividade;
- dar à PFC peso maior que ao RIC;
- dar crédito à apensada cujo conteúdo vira lei por outro texto.

## 7. Limitações conhecidas

- **Presença em comissão.** O arquivo aberto marca presença em parte das reuniões que a página do deputado mostra como "Escusa" ou "Ausência justificada": 59 de 1.243 nos doze deputados conferidos. O índice segue o arquivo.
- **Votações.** Das 1.186 votações nominais que a página mostra na legislatura, 13 faltam no arquivo aberto, e ele tem 3 que não estão na página.
- **Presidente da Casa e Mesa.** Quem preside a sessão não vota, e o registro "Artigo 17" conta como participação. As votações em que o presidente da Câmara estava impedido saem da conta (seção 4.3). A função reduz o tempo para autoria e comissões, e a nota não compensa isso.
- **Líderes.** Negociação e orientação de bancada não aparecem. Líderes, vice-líderes, presidentes e vices de comissão recebem adicional na cota, que não entra no limite usado aqui. Em 2025, nove deputados passaram de 100% do limite, também por saldo acumulado no ano [03].
- **Obstrução.** A declarada conta como participação. A que se faz deixando de registrar voto aparece como falta.
- **Apensadas e incorporadas.** Na legislatura, 7.657 das 7.663 apensadas estão na etapa 0. Nas duas arquivadas conferidas, o texto tinha sido tratado em substitutivo aprovado de outro projeto [03]. O índice subestima esses autores.
- **Parecer classificado por texto.** O sentido do parecer é lido na ementa: 7.524 favoráveis, 309 contrários e 42 indefinidos, sem crédito [03]. A regra foi conferida em 3 casos.
- **Situação atual.** O campo de situação guarda o último registro da tramitação, que pode ser um ato administrativo [06].
- **Relatoria pelo parecer.** A Câmara não oferece lista de relatorias [06]. Que o autor do parecer seja o relator é inferência. Relator designado que não apresentou parecer não aparece.
- **Licença curta.** O histórico não mostra licenças que não alteraram a situação do mandato [06]. Elas só aparecem como ausência justificada no Plenário.
- **Tempo de tramitação.** Proposta recente teve menos tempo para avançar: 62% dos autores têm efetividade zero no recorte de 2026 [03].
- **Instabilidade das fontes.** O arquivo em lote da cota mudou de conteúdo e de sinal em dezembro de 2026 sem aviso [06]. O serviço de presença por dia é antigo e sem garantia de continuidade [02].
- **Incentivo indesejado.** Contagem publicada pode estimular apresentação em massa. Não há prova de que isso ocorra por causa de rankings [04]. O projeto acompanha o volume de propostas e de RIC entre versões.

## 8. Privacidade

- O motivo da ausência justificada é retirado antes de o arquivo ser guardado.
- CPF de deputado e de fornecedor é retirado antes de o arquivo ser guardado. O que a Câmara publica no meio de ementa, como em pedido de quebra de sigilo, também sai e vira "[CPF retirado]".
- Só entram dados do exercício do mandato publicados por órgão oficial.
- As fotos vêm da Câmara, com crédito.

## 9. Como reproduzir

O código completo está em `/codigo/`, no próprio site. São necessários Node e pnpm.

```
pnpm install
DADOS_DIR=<pasta de dados> pnpm coletar
DADOS_DIR=<pasta de dados> pnpm calcular
pnpm --filter api test
```

A coleta guarda cópia local, respeita intervalo entre pedidos e pode ser interrompida e retomada. Duas execuções sobre a mesma base devem dar o mesmo resultado.

A fonte muda todo dia. Para conferir uma nota publicada, compare a data da coleta mostrada ao lado dela.

## 10. Prêmio

O Prêmio Observatório da Câmara reconhece a atividade registrada na legislatura. Não tem fórmula nem peso próprios: usa o índice descrito nas seções anteriores, calculado com corte na data oficial. Não há inscrição, indicação nem votação. O resultado fica em `/premiacao/`.

- **Data oficial.** 30 de novembro do último ano da legislatura. Entram os registros do primeiro dia da legislatura até essa data, inclusive. Na 57ª: de 01/02/2023 a 30/11/2026.
- **Quem concorre.** Quem tem ao menos 24 meses de exercício até a data oficial, a mesma régua da posição. Quem já saiu do exercício concorre do mesmo jeito, e o resultado marca quem estava fora na data oficial.
- **Categorias.** São 38: o Grande Prêmio (todo o país), 5 regiões, 27 unidades da federação (26 estados e o Distrito Federal) e as 5 dimensões do índice.
- **Ordem.** A do índice: nota, depois nota sem encolhimento, meses de exercício e nome. No país, na região e no estado vale a posição já calculada, sem nova ordenação.
- **Dimensões.** Vale a nota da dimensão. No empate, vale a posição geral.
- **Cota.** Entram os meses cujo prazo de 90 dias para a apresentação de documentos já tinha vencido na data oficial.
- **Acúmulo.** É permitido: o mesmo deputado pode vencer em mais de uma categoria.
- **Pódio e certificado.** Cada categoria mostra até três lugares, com a nota que a ordena e a posição geral com a faixa. O certificado é emitido para o primeiro lugar de cada categoria e, no Grande Prêmio, também para o segundo e o terceiro, com o lugar escrito nele. Sai em PDF, com um código no formato `OC57-XXXXXXXX` (8 caracteres do alfabeto de Crockford, sem I, L, O e U), e é enviado ao e-mail institucional do gabinete publicado pela Câmara. Quem não tem endereço publicado pode recebê-lo em outro endereço público que divulgue, ou pedir o arquivo pelo contato. O certificado traz o cargo de quem estava em exercício na data oficial. Para quem não estava, o tratamento vem do histórico de situação publicado pela Câmara: "Deputado entre 2023 e 2025", com os anos do exercício, para quem teve o mandato encerrado, e "Deputado licenciado" para quem segue com o mandato.
- **Revogação.** Erro confirmado depois da divulgação leva à revogação do certificado, com motivo público, que aparece na conferência do código e na página do resultado, na categoria. O resultado publicado não é refeito.
- **Conferência.** `/premiacao/verificar/` diz se o código é de certificado válido ou revogado e mostra o SHA-256 do PDF emitido e o da apuração. Cada certificado tem um selo de integridade, calculado com um segredo guardado fora do banco sobre o código, o SHA-256 do PDF e os dados gravados na emissão; registro que não confere com o selo aparece como adulterado, sem a ficha. O SHA-256 da apuração é o do JSON `{"categorias":...,"populacao":...}`, na ordem da resposta de `GET /api/premio`.
- **Etapas.** A edição é apurada depois da data oficial e só com coleta posterior a ela. Enquanto está apurada, pode ser apurada de novo. Aprovada, tem os certificados emitidos e não muda mais. Divulgada, aparece na API e no site; pode ser recolhida sem perder a aprovação.
- **Revogação.** Certificado emitido com erro é revogado, sem ser apagado. O motivo é público e a revogação não se desfaz.

**Etapa de tramitação na data oficial.** A Câmara publica só a situação atual de cada proposta, e a data que a acompanha é a da última tramitação, não a do dia em que a proposta chegou àquela situação. A fonte não publica o histórico da situação. Como a apuração é feita depois da data oficial, a proposta com qualquer andamento posterior ficaria sem a prova dada pela situação (seção 4.2), mesmo sendo norma há mais de um ano.

A regra: situação com data posterior à data oficial só prova etapa se um evento datado da tramitação oficial (`/proposicoes/{id}/tramitacoes`), até a data oficial, a estabelece. A etapa contada nunca passa da etapa da situação atual. A apuração lê a tramitação das propostas de primeiro autor deputado em que a situação atual prova etapa acima da contada sem ela. O campo de situação daquela lista não é usado, porque repete a situação atual. Se a fonte não entrega alguma lista, a apuração para.

Os eventos da tabela são escolhidos pelo sentido: entra o que, no processo legislativo, quer dizer que a proposta chegou à etapa. A escolha é validada por medida, no banco de 24/12/2026: entre as propostas normativas que têm o evento como último andamento, fora as apensadas e as arquivadas, a situação precisa ser a correspondente em pelo menos 95% dos casos, com pelo menos 10 casos. A medida não basta para entrar: publicações e recebimentos registrados depois da etapa também passam de 95% e ficam fora, porque não a estabelecem.

| Evento da tramitação (tipo) | Etapa | Medida | Entra |
|---|---|---|---|
| Transformação em Norma Jurídica (251) | 4 | 35 de 35 | sim |
| Transformado em Norma Jurídica com Veto Parcial (1012) | 4 | 27 de 28 (96,4%) | sim |
| Encerramento de Prazo na Mesa (600): fim do prazo de recurso contra a apreciação conclusiva, depois do qual a proposta aguarda a redação final | 2 | 413 de 434 (95,2%) | sim |
| Aprovação de Urgência no Plenário (196) | 1 | 11 de 12 (91,7%) | não, abaixo de 95% |
| Remessa ao Senado Federal (128) | 2 | 4 de 4 | não, menos de 10 casos |
| Vetado Totalmente (1013) | 3 | 5 de 5 | não, menos de 10 casos |

O envio à redação final fica fora por não ter medida possível: nenhuma proposta o tem como último andamento.

Sobra um limite: a situação que valia na data oficial e hoje não vale mais não é recuperada. Na 57ª Legislatura, 7 propostas que viraram norma entre 03 e 09/12/2026 já tinham sido remetidas à sanção em novembro. O aviso da remessa vem com tipo de evento genérico, fora da tabela, e elas contam na etapa 2, não na 3. Com a etapa 3, nenhum lugar de pódio mudaria; 49 das 114 linhas de pódio mostrariam nota ou posição geral diferente, com até 0,2 ponto na nota. A edição guarda, para auditoria, as propostas cuja etapa veio da tramitação. O ranking do site não passa por esse caminho.

O prêmio herda os limites do índice (seção 7): mede atividade registrada nos dados abertos, não mérito. A edição guarda a versão da metodologia com que foi apurada.

## 11. Histórico de versões

| Versão | Data | O que mudou |
|---|---|---|
| v1 | 24/12/2026 | Primeira versão, adaptada do IDS v5 do Observatório do Senado |

Mudança de fórmula, peso ou fonte cria versão nova. Nota de uma versão não se compara com nota de outra.

## 12. Referências

Artigos e livros, com o nível de leitura de cada um em [04]:

- CENTER FOR EFFECTIVE LAWMAKING. Methodology. https://thelawmakers.org/methodology
- GOLDSTEIN, H.; SPIEGELHALTER, D. J. League tables and their limitations. *JRSS Series A*, v. 159, n. 3, 1996. https://doi.org/10.2307/2983325
- LEMOS, L. B.; POWER, T. J. Determinantes do controle horizontal em parlamentos reativos. *Dados*, v. 56, n. 2, 2013. https://doi.org/10.1590/s0011-52582013000200005
- OECD; JRC. *Handbook on constructing composite indicators*. 2008. https://doi.org/10.1787/9789264043466-en
- REY, B. Legislative effectiveness and informal institutions. *Latin American Politics and Society*, 2025. https://doi.org/10.1017/lap.2025.10039
- SANTOS, C. D. M. O poder conclusivo das comissões na 52ª Legislatura. *E-Legis*, n. 1, 2008. https://doi.org/10.51206/e-legis.v1i1.60
- SILVA, R. Q. Fiscalização parlamentar pelo Congresso Nacional de 1988 a 2018. *Agenda Política*, v. 9, n. 3, 2021. https://doi.org/10.31990/agenda.2021.3.11
- VOLDEN, C.; WISEMAN, A. E. *Legislative effectiveness in the United States Congress*. Cambridge University Press, 2014. https://doi.org/10.1017/cbo9781139032360

Normas da cota, consultadas em 24/12/2026:

- Ato da Mesa 43/2009, texto atualizado, com o anexo do Ato 270/2023. https://www2.camara.leg.br/legin/int/atomes/2009/atodamesa-43-21-maio-2009-588364-normaatualizada-cd-mesa.html
- Ato da Mesa 244/2026. https://www2.camara.leg.br/legin/int/atomes/2026/atodamesa-244-20-fevereiro-2026-798720-publicacaooriginal-178157-cd-mesa.html

Dados: https://dadosabertos.camara.leg.br
