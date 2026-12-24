# Equivalência das dimensões do IDS v5 na Câmara dos Deputados

Medições feitas em 24/12/2026 sobre os arquivos em lote (2023 a 2026), a API v2 e o SitCamaraWS. Universo: os 513 deputados em exercício nessa data. Salvo indicação, os números são de 2025 e a referência são os 475 com pelo menos 6 meses de exercício no ano. Os meses vêm de `/deputados/{id}/historico` (dias em situação "Exercício" divididos por 30,4375). Fontes e campos: [02-dados-abertos-da-camara.md](02-dados-abertos-da-camara.md).

## Resumo

| Dimensão | Fonte | Fórmula recomendada | Confiança |
|---|---|---|---|
| Produtividade (0,20) | `proposicoes`, `proposicoesAutores`, PRL | 0,7 percentil de autoria fracionada de PEC, PLP, PL, PDL, PRC por mês + 0,3 percentil de relatorias por mês | média |
| Efetividade (0,24) | `proposicoes`, `votacoes`, `votacoesProposicoes` | etapa 0 a 4 sobre a carteira do 1º autor, K = 12 propostas efetivas, percentil empírico | alta nas etapas 2 e 4, média na 1 |
| Participação (0,20) | `eventosPresencaDeputados`, `votacoesVotos`, `orgaosDeputados`, SitCamaraWS | 0,4 Plenário + 0,3 votação nominal + 0,3 comissões; licença de saúde e missão oficial fora do denominador | média |
| Fiscalização (0,13) | RIC, PFC, convocação, SIT, comissão externa, CPI | autoria fracionada dos instrumentos por mês, percentil empírico | média |
| CEAP (0,11) | cota em lote mais SIGEPA pela API | gasto sobre a soma dos tetos da UF nos meses de exercício, sem desconto de divulgação | média (falta SIGEPA) |
| Transparência (0,12) | `/deputados/{id}/discursos` | renomear para Tribuna e tirar da nota (mostrar como informação) | baixa como medida de transparência |

Regras que valem para todas:

1. Normalizar por percentil empírico (`(abaixo + empatados/2) / N`), não por z-score com CDF. Com a assimetria medida, o z-score achata quase todos no mesmo ponto: na fiscalização, p25, mediana e p75 ficam em 46,4, 46,6 e 47,0; na produtividade, em 38,7, 43,7 e 50,8 (p95 76,4).
2. Retirar a regra "mais de 50% com o mesmo valor zera a dimensão". Os instrumentos de fiscalização têm 53,4% de zeros em 2026 (35,3% em 2023, 35,4% em 2024, 44,2% em 2025): a regra apagaria a dimensão em um ano e não nos outros.

## 1. Produtividade

### Fonte e fórmula

- `proposicoes-{ano}.csv`: `id`, `siglaTipo`, `codTipo`, `dataApresentacao` (filtrar pela data, a partir de 01/02/2023), `uriPropPrincipal`.
- `proposicoesAutores-{ano}.csv`: `idProposicao`, `idDeputadoAutor`, `ordemAssinatura`, `proponente`.
- Autoria: `A = Σ peso(tipo) × 1/n_proponentes`, só `proponente = 1`, por mês de exercício. Pesos herdados: PEC 3; PLP 2; PL 1,5; PDL 1,2; PRC 1.
- Relatorias (ver seção 4): pares distintos (deputado, `uriPropPrincipal`) dos autores de PRL, excluídas principais RIC, REQ e INC, por mês.
- Nota: `0,7 × percentil(A) + 0,3 × percentil(relatorias)`.

REQ, RPD, INC, RIC, EMC, EMP e SBT ficam fora. RIC vai para fiscalização (sem contagem dupla). RPD e REQ são procedimentais: 29.231 RPD em 2025, com 70% das autorias em 26 deputados. INC: 83% das autorias em 26 deputados. Somar REQ, INC e RIC às normativas dá correlação de Spearman (rho) 0,945 com a ordem só normativa; somar todos os tipos dá 0,765, com 21 nomes em comum no top 50.

### Coautoria

| Opção (normativas, 2025) | Zeros | Mediana/mês | rho com 1º autor | Deslocamento médio / máximo |
|---|---|---|---|---|
| Só 1º autor (`ordemAssinatura = 1`) | 12,9% | 0,917 | 1 | 0 |
| Todos os proponentes, integral | 6,6% | 1,873 | 0,881 | 52 / 282 |
| Todos os proponentes, fracionado | 6,6% | 0,936 | 0,993 | 11 / 144 |

Integral premia assinatura coletiva: a PEC tem mediana de 68 proponentes por proposição. O fracionado quase não muda a ordem do 1º autor e não zera quem só coassina. Efeito colateral: o primeiro signatário de PEC recebe a mesma fração dos demais.

### Distribuição (fracionado, por mês)

| Ano | n | Zeros | Valor mais comum | q1 / mediana / q3 | Assimetria |
|---|---|---|---|---|---|
| 2023 | 464 | 2,4% | 0 (2,4%) | 0,38 / 1,00 / 1,97 | 3,2 |
| 2024 | 463 | 1,7% | 0 (1,7%) | 0,26 / 0,65 / 1,37 | 3,5 |
| 2025 (513) | 513 | 6,6% | 0 (6,6%) | 0,28 / 0,94 / 1,79 | 11,5 |
| 2025 (>= 6 meses) | 475 | 1,5% | 0 (1,5%) | 0,38 / 1,02 / 1,89 | 11,2 |
| 2026 | 509 | 4,7% | 0 (4,7%) | 0,26 / 0,69 / 1,46 | 14,5 |
| Legislatura (>= 12 meses) | 499 | 0,4% | 0 (0,4%) | 0,45 / 0,93 / 1,59 | 10,7 |

Cinco maiores valores de 2025: 71,8; 64,2; 33,8; 19,5; 14,5 (mediana 0,94).

### Apresentação em massa

Há um caso de 374 PL do mesmo 1º autor em um único dia de 2025 (o segundo maior é 216). Medido contra a contagem linear fracionada:

| Atenuação | Assimetria | rho | Deslocamento máximo |
|---|---|---|---|
| Raiz por tipo | 3,2 | 0,961 | 183 |
| Log por tipo | 2,9 | 0,956 | 187 |
| Raiz do total (contagem, depois dividir por meses) | 4,9 | 0,996 | 159 |
| Teto no p95 | 1,7 | 0,9998 | 22 |

Recomendação: não transformar a contagem e usar percentil empírico, que limita a vantagem do extremo à posição (1º lugar), sem distância. Teto, raiz ou log sobre o total só importariam com z-score.

### O que muda e o que sobra

No Senado, requerimentos (0,4) e indicações (0,2) pontuam. Na Câmara saem, pela concentração acima. PRS e MPV viram PRC (MPV é do Executivo). Não se mede relevância do texto, projeto repetido ou fatiado, nem trabalho em substitutivo e emenda. A atenuação de massa continua parcial: fatiar um projeto em dez ainda soma dez.

## 2. Efetividade

### Escada verificável só com lote

A etapa é o maior valor entre a situação atual (`ultimoStatus_idSituacao`) e as votações com `aprovacao = 1`. A ligação votação/proposição usa o prefixo de `votacoes.id` e `votacoesProposicoes.proposicao_id`.

| Etapa | Regra |
|---|---|
| 0 | nenhuma das abaixo |
| 1 | descrição "Aprovado o Parecer" com parecer favorável; ou situação 924 com `ultimoStatus_siglaOrgao = PLEN` |
| 2 | "Aprovada a Redação Final" (comissão ou Plenário); ou aprovação em Plenário do projeto, substitutivo, subemenda ou PEC em turno; ou situação 926, 1293, 1270 |
| 3 | situação 1150 (sanção) ou 939 (veto em apreciação) |
| 4 | situação 1140 |

Parecer favorável: a votação não diz o sentido. Ele sai da ementa do PRL ligado (`ultimaApresentacaoProposicao_idProposicao`) e de `ultimaApresentacaoProposicao_descricao` ("pela aprovação", "constitucionalidade", "adequação", "não implicação"; rejeição, inconstitucionalidade e inadequação contam contra). Nas votações ligadas a normativas da legislatura: 7.524 favoráveis, 309 contrárias, 42 indefinidas (sem crédito). Requerimento de urgência e mudança de regime não contam.

"Pronta para Pauta" (924) não prova parecer aprovado: das 1.492, 1.378 estão fora do Plenário, em geral com parecer apresentado e ainda não votado. Por isso só conta no PLEN.

### Situações de PL, PLP, PEC, PDL e PRC (apresentadas desde 01/02/2023, todos os autores, total 27.853)

| idSituacao | Descrição (resumida) | Total | Etapa |
|---|---|---|---|
| 907 | Aguardando designação de relator | 7.075 | 0, ou 1 por voto anterior (2.655) |
| 925 | Tramitando em conjunto | 6.078 | 0 (1 caso em 1) |
| 915 | Aguardando parecer | 4.390 | 0, ou 1 (692) |
| vazia | sem situação | 2.144 | 0 (40 em 1 ou 2) |
| 924 | Pronta para pauta | 1.492 | 0 (1.029) ou 1 (461) |
| 1201 | Aguardando despacho (chancela) | 1.185 | 0 |
| 926 | Aguardando apreciação pelo Senado | 1.055 | 2 |
| 1140 | Transformado em norma | 956 | 4 |
| 923 | Arquivada | 954 | 0 (13 em 1 ou 2) |
| 950 | Retirado pelo autor | 504 | 0 |
| 1270 | Aguardando envio à redação final | 414 | 2 |
| 1221, 1220, 1200, 1210, 905, 1110, 1382 | Despachos da Presidência | 781 | 0 (3 em 1) |
| 1120 | Devolvida ao autor | 290 | 0 |
| 1170 | Aguardando devolução de relator | 271 | 0 ou 1 (68) |
| 918, 904 | Recurso | 89 | 0 ou 1 (65) |
| 1293 | Aguardando envio ao Senado | 11 | 2 |
| 900 | Aguardando autógrafos | 21 | 0 (3) ou 2 |
| 1150, 939 | Sanção, veto | 13 | 3 |
| demais (910, 1091, 1222, 902, 903, 1230, 927, 932, 901, 929, 922, 1060) | outras | 130 | 0, 1 ou 2 por voto |

Etapas resultantes: 0 = 21.348; 1 = 4.011; 2 = 1.525; 3 = 13; 4 = 956. Por tipo (0/1/2/3/4): PL 18.044/3.776/614/10/307; PLP 826/110/7/3/33; PEC 50/18/3/0/5; PDL 2.106/102/899/0/584; PRC 322/5/2/0/27. Os PDL nas etapas 2 e 4 são muitos porque incluem atos de autoria de comissões, que não entram na carteira de deputado.

### Conferência na API

Foram conferidas 20 proposições em `/proposicoes/{id}/tramitacoes`, sorteadas com semente fixa e estratificadas por etapa:

| Grupo | n | Resultado |
|---|---|---|
| Etapa 0 | 3 | corretas (2421937 devolvida; 2635475 e 2646952 sem parecer) |
| Etapa 1 por parecer aprovado | 3 | corretas (2399412, 2490628, 2345673) |
| Etapa 1 só por "pronta para pauta" | 1 | falso positivo (2482580, parecer não votado); gerou a restrição ao PLEN |
| Etapa 2 | 3 | corretas, com remessa ao Senado (2482637, 2417514, 2357634) |
| Etapa 4 | 2 | corretas, com número de lei (2418364, 2423157) |
| Apensadas em tramitação | 3 | corretas na etapa 0 |
| PRC | 2 | corretas na etapa 0 |
| Arquivadas | 2 | a regra dá 0; as duas tiveram o texto tratado em substitutivo aprovado de outro PL (2351371, 2421295) |

Saldo: 17 corretas, 1 falso positivo corrigido na regra e 2 casos de incorporação não detectados. A restrição ao PLEN não passou por nova amostra.

Não é preciso baixar tramitações de todas. Das 1.055 situadas no Senado, 1.050 têm evidência de votação. Para detectar incorporação ("Matéria aprovada na forma do Substitutivo") bastam as arquivadas (954) e as sem situação (2.144): cerca de 3.100 requisições uma vez, depois só as novas.

### Regras próprias

- PRC: só tramita na Câmara. Aprovada vira norma (1140, etapa 4). Não há etapa 3.
- PDL: etapa 2 é o envio ao Senado; etapa 4, a promulgação.
- Apensadas: só a etapa própria. São 7.663 apensadas na legislatura, 7.657 em etapa 0, e 3.477 têm principal anterior a 2023. Herdar a etapa da principal até 1 dá rho 0,973 (deslocamento médio 23, máximo 186); herdar tudo, 0,972.

### Autoria e fórmula

Mantém a fórmula do Senado: `E = Σ(w × p) / (4 × Σw)`, encolhida por `n_efetivo` com K = 12, só 1º autor. Todos os proponentes com crédito integral dá rho 0,680 (deslocamento máximo 417), porque PEC coletiva entra em centenas de carteiras. Fracionado dá 0,969.

| Recorte (1º autor, 513) | Zeros | q1 / mediana / q3 de E | Assimetria |
|---|---|---|---|
| Legislatura | 12,7% (valor mais comum) | 0,034 / 0,058 / 0,087 | 2,3 |
| 2023 | 33,5% | 0 / 0,047 / 0,107 | 3,7 |
| 2024 | 38,2% | 0 / 0,054 / 0,125 | 3,0 |
| 2025 | 32,4% | 0 / 0,050 / 0,096 | 3,6 |
| 2026 | 62,0% | 0 / 0 / 0,027 | 5,5 |

Na legislatura, E ajustada (503 com proposta): quartis 0,051 / 0,065 / 0,082, valor mais comum 0,066 (2,2%), assimetria 1,7. Cinco maiores E brutas: 0,500; 0,477; 0,321; 0,267; 0,266. Ajustadas: 0,254; 0,199; 0,198; 0,197; 0,181. Mediana de `n_efetivo` 25,6.

Sensibilidade (rho com o cenário recomendado): pontos 0,1,2,4,8 = 0,979; 0/1,5/2,5/3,5/4 = 0,993; K = 6 = 0,994; K = 24 = 0,995; pesos iguais = 0,998.

### O que sobra

Censura temporal (2026 com 62% de zeros), texto incorporado a outra proposição, parecer classificado por texto, aprovação conclusiva sem registro de votação em lote. O recorte anual é fraco para esta dimensão; a nota deve usar a legislatura.

## 3. Participação

### Fontes

- Plenário: `eventos` com `descricaoTipo = Sessão Deliberativa` e `situacao` iniciada por "Encerrada" (127 em 2025, 120 com presença, em 117 dias), cruzado com `eventosPresencaDeputados` (`idEvento`, `idDeputado`).
- Votação nominal: `votacoes.siglaOrgao = PLEN` com linhas em `votacoesVotos` (429 em 2025). `Obstrução`, `Artigo 17` e voto vazio contam como participação. Artigo 17 atingiu 24 deputados (um deles em 225 votações); obstrução, 126 (máximo 31).
- Comissões: `Reunião Deliberativa` e `Audiência Pública e Deliberação` encerradas de comissão permanente (882 em 2025), órgão pelo `eventosOrgaos`, só onde o deputado é `Titular` na data (`orgaosDeputados-L57`). Exigir 5 reuniões. 90 ficam abaixo (69 sem titularidade em 2025): para eles vale a média dos outros dois componentes.
- Justificativa: SitCamaraWS `ListarPresencasDia`, 121 datas coletadas. O dia bate com o lote (rho 0,96).
- Todos os denominadores contam só datas em exercício.

### Justificativa

No conjunto dos dias: 51.419 presenças, 3.379 ausências justificadas e 727 sem justificativa. Motivos mais frequentes: missão autorizada (1.951), saúde (1.124), decisão da Mesa (304). 77% dos deputados têm ao menos um dia justificado (mediana 3, q3 9).

| Tratamento | Presença: valor mais comum | Mediana presença / nominal / composto | rho do composto |
|---|---|---|---|
| Justificada conta como falta | 100% (12,2%) | 0,949 / 0,812 / 0,831 | referência |
| Saúde e missão fora do denominador | 100% (34,9%) | 0,991 / 0,848 / 0,862 | 0,941 |
| Todas fora do denominador | 100% (40,4%) | 0,991 / 0,850 / 0,865 | 0,991 com a linha anterior |

Recomendação: saúde e missão neutras. A nominal mantém variação quando a presença satura.

### Distribuição 2025

| Medida (513 em exercício, n com dado) | Zeros | Valor mais comum | q1 / mediana / q3 | Assimetria | 5 maiores |
|---|---|---|---|---|---|
| Presença por sessão (498) | 0,2% | 1,000 (10,4%) | 0,892 / 0,950 / 0,983 | -3,7 | 1,000 (empate) |
| Votação nominal (498) | 0,4% | 0,839 (2,0%) | 0,704 / 0,812 / 0,886 | -1,5 | 1,000; 1,000; 0,995; 0,993; 0,991 |
| Comissões (423) | 1,2% | 1,000 (2,8%) | 0,504 / 0,700 / 0,864 | -0,8 | 1,000 (empate) |
| Composto 0,4/0,3/0,3, saúde e missão neutras (475) | 0% | 0,903 (0,4%) | 0,785 / 0,862 / 0,917 | -0,9 | não listados |

Correlações: presença com nominal 0,66; presença com comissão 0,38; nominal com comissão 0,41. Só Plenário contra 0,6 Plenário + 0,4 comissão: rho 0,619. O composto com nominal contra o sem nominal (justificada como falta): rho 0,912.

Outros anos (mediana de presença / nominal): 2023 0,920 / 0,830; 2024 0,942 / 0,817; 2025 0,950 / 0,814; 2026 0,980 / 0,856.

### O que muda e o que sobra

Entra a votação nominal, porque a presença satura. A justificativa só existe para o Plenário: ausência justificada em comissão não está no lote, e isso penaliza licenciados nas comissões. Obstrução feita por não registrar voto aparece como falta. Suplente que atua em comissão sem ser titular não é contado. O SitCamaraWS é serviço legado: guardar cópia diária.

## 4. Fiscalização

### Propostas comparadas (2025, por mês, n = 475)

| Proposta | Zeros | Mediana | q3 | Assimetria | 5 maiores |
|---|---|---|---|---|---|
| A: relatorias (PRL) | 17,3% | 0,50 | 1,34 | 6,0 | 20,0; 18,7; 10,8; 9,9; 8,0 |
| B: instrumentos | 44,2% | 0,08 | 0,26 | 20,6 | 369,0; 43,5; 30,5; 27,2; 26,3 |
| B com audiência pública | 17,9% | 0,33 | 1,02 | 20,5 | 369,3; 44,3; 31,9; 28,0; 26,5 |
| C: 0,5 percentil A + 0,5 percentil B | 0% | 0,48 | 0,68 | 0,2 | não listados |

Valor mais comum: zero em A, B e B com audiência, nas frações da coluna "Zeros". rho: A com B 0,372; B com audiência contra sem 0,727; C com B 0,814; C com A 0,836.

- A armadilha da relatoria: o 1º Vice-Presidente da Mesa assina o PRL dos RIC (8.151 PRL sobre RIC em 2025). Sem excluir principais RIC, a relatoria máxima é 681 por mês.
- Cargo (presidência, vice, Mesa) correlaciona pouco: 0,195 com A e 0,099 com B. O ajuste `1 + 0,3 × cargos` do Senado não se justifica por esses números.
- Instrumentos (nº de deputados com ao menos um, parcela do top 5%): RIC 229 (87%); RIC por comissão 71 (86%); PFC 39 (84%); convocação 79 (92%); SIT 23 (100%); comissão externa 60; CPI zero em 2025. Audiência pública 347 (32%).

### Recomendação

B, sem audiência pública, com relatoria transferida para produtividade. Relatoria é trabalho distribuído pelo presidente da comissão, não iniciativa de fiscalização. Com peso 0,3 na produtividade, a ordem muda pouco (rho 0,954; com 0,5, 0,853); as duas medidas têm rho 0,459. Audiência pública é usada para debate de mérito e não é fiscalização em sentido estrito.

Fórmula: `Σ 1/n_proponentes` sobre `codTipo` 148 e 1017 (RIC), 138 (PFC), 523 e 356 (convocação), 151 (TCU), 349 (comissão externa), 317 e 400 (CPI), por mês, percentil empírico. Zeros por ano: 35,3% / 35,4% / 44,2% / 53,4% (2023 a 2026) e 17,8% na legislatura (mediana 0,066, assimetria 15,3; cinco maiores 116,2; 33,3; 31,7; 29,3; 21,6). O percentil torna irrelevante a distância dos extremos (milhares de RIC de um só autor).

Sobra: não se mede a qualidade do pedido nem a resposta obtida; fiscalização por emenda, TCU fora de SIT e atuação em CPI sem requerimento ficam de fora.

## 5. CEAP

Gasto: `vlrDocumento - vlrGlosa` por `ideCadastro` (o `vlrLiquido` vem com sinal invertido). Teto: soma dos limites mensais da UF nos meses de exercício. Para 2023 a 2025 valem os do Anexo do Ato da Mesa 43 com redação do Ato 270/2023; para 2026, o Ato 244/2026 (aqui aplicado ao ano todo, simplificação a corrigir: ele vale desde 20/02/2026).

| 2025 (n = 475) | Zeros | Valor mais comum | q1 / mediana / q3 | Assimetria | 5 maiores |
|---|---|---|---|---|---|
| R$ por mês | 0% | 32.139 (0,2%) | 31.858 / 36.475 / 40.268 | -1,4 | 50.369; 49.691; 47.885; 47.579; 47.414 |
| Fração do teto | 0% | 0,654 (0,2%) | 0,711 / 0,823 / 0,899 | -1,6 | 1,039; 1,023; 1,020; 1,018; 1,008 |

Outros anos (mediana da fração): 2023 0,819; 2024 0,810; 2026 0,629 (ano incompleto, não comparar). Nove deputados passam de 1 em 2025 (há adicional para líderes e presidentes de comissão e saldo acumulado).

Efeito por UF (posição média no grupo; 1 = gasta menos):

| UF | Teto mensal 2025 | Fração média | Posição média, R$ | Posição média, fração |
|---|---|---|---|---|
| DF | 36.582 | 0,958 | 196 | 419 |
| GO | 41.301 | 0,911 | 317 | 389 |
| RJ | 41.554 | 0,738 | 148 | 198 |
| SP | 42.837 | 0,743 | 190 | 225 |
| MS | 46.337 | 0,894 | 374 | 338 |
| PA | 48.021 | 0,629 | 160 | 127 |
| AM | 49.364 | 0,615 | 212 | 146 |
| AC | 50.426 | 0,881 | 427 | 330 |
| RR | 51.406 | 0,844 | 390 | 280 |

Correlação do teto da UF com o gasto absoluto: 0,28; com a fração: -0,09. Absoluta contra fração: rho 0,903, deslocamento médio 45, máximo 246. Recomendação: fração do teto, que retira a diferença de custo de deslocamento reconhecida pela própria Câmara. O custo é que DF e GO, com teto baixo, caem.

### Desconto de divulgação

A divulgação é 45,6% do gasto do deputado mediano (q1 31%, q3 61%). Aplicar `fração / max(0,4; 1 - 0,6 × divulgação)` muda a ordem (rho 0,726, deslocamento máximo 334, 38 em comum no top 50). O gasto fora de divulgação cai quando a divulgação sobe (rho -0,78): o desconto favorece quem concentra a cota em propaganda. Recomendação: retirar o fator e publicar o percentual de divulgação ao lado.

Sobra: o lote não traz passagens SIGEPA, e a ausência atinge mais as UF distantes. Os números desta seção precisam ser refeitos com o complemento da API antes de publicar. A dimensão mede gasto, não uso adequado.

## 6. Transparência (discursos)

Amostra de 30 deputados sorteados (semente 2025), 2025, sem falhas. Total de 650 discursos.

| Medida | Zeros | Valor mais comum | q1 / mediana / q3 | Assimetria | 5 maiores |
|---|---|---|---|---|---|
| Discursos no ano | 3,3% | 2 (10%) | 4,5 / 11 / 21,8 | 2,4 | 120; 120; 61; 45; 39 |
| Por mês (n = 29) | 0% | 0,17 (6,9%) | 0,50 / 1,00 / 1,84 | 2,4 | não listados |

Tipos: "Pela ordem" 41%, "Breves comunicações" 26%, "Discurso encaminhado" (entregue por escrito) 16%, "Como líder" 6%. Correlação com relatorias 0,14 e com instrumentos 0,11.

O dado mede uso da palavra, não transparência: não há nada sobre prestação de contas. O nome honesto é Tribuna. A recomendação é não pontuar e mostrar no perfil: falar depende de inscrição, liderança e tempo de Plenário, inclui falas de ordem, e exige 513 consultas ou mais por atualização. Os 0,12 seriam redistribuídos na proporção dos outros pesos (0,227; 0,273; 0,227; 0,148; 0,125). Aparte não existe como campo na Câmara. Outros anos não foram medidos.

## 7. Coorte e encolhimento

Meses de exercício na legislatura (513): 511 com 6 ou mais, 499 com 12 ou mais, 473 com 24 ou mais, 455 com 36 ou mais; mediana 46,7. Os 14 com menos de 12 meses são pontuados contra a referência. No recorte de 2025, 475 têm 6 meses ou mais e 450 têm 11,9 ou mais.

K = 12 meses, medido contra a nota sem encolhimento:

| Medida | rho | Deslocamento médio / máximo |
|---|---|---|
| Produtividade, só 2025 | 0,84 | 40 / 374 |
| Produtividade, legislatura | 0,994 | 6 / 127 |
| Relatorias, legislatura | 0,989 | 9 / 158 |
| Fiscalização, legislatura | 0,905 | 33 / 380 |

Recomendação: manter a referência de 12 meses e K = 12 na nota da legislatura, onde pesa pouco para quem tem mandato longo (peso próprio `m/(m+12)`, 0,80 na mediana). Na edição anual, K = 12 dá metade do peso à média e muda muito a ordem: usar K = 6 e referência de 6 meses (inferência; K = 6 foi medido só na produtividade de 2025, rho 0,85 contra sem encolhimento, deslocamento médio 38). Na efetividade, K = 12 propostas efetivas se mantém (K = 6 e 24 dão rho 0,99).

## Não confirmado

- Que o autor do PRL seja sempre o relator. PRL sobre principal anterior a 2023 (1.742 em 2025) entraram sem conferir o tipo da principal.
- Relatorias e instrumentos não foram conferidos caso a caso na API.
- Classificação "favorável" de parecer: regra por texto, conferida só em 3 casos.
- Efeito da restrição 924 = PLEN em nova amostra.
- Incorporação de apensadas: quantas são; a amostra achou 2 em 2 arquivadas.
- CEAP com SIGEPA, inclusive o efeito por UF.
- Carteiras do SitCamaraWS sem par (59 no conjunto das datas): supõe-se que são deputados fora de exercício. O casamento usa `nuCarteiraParlamentar` da CEAP e, na falta, o nome.
- Significado de `voto` vazio.
- Discursos de 2023, 2024 e 2026 e dos outros 483 deputados.
- O recorte é o dos 513 em exercício hoje: quem saiu antes não entra em nenhuma distribuição.
- Os pesos globais, os pesos por tipo, as frações 0,7/0,3 e 0,4/0,3/0,3 são convenções, não estimativas.
