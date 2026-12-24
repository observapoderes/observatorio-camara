# Dados abertos da Câmara dos Deputados

Levantamento para o Observatório da Câmara. Todas as consultas foram feitas em 24/12/2026, com requisições reais. "Confirmado" significa visto na resposta ou no documento oficial; inferências estão marcadas.

Abreviações de URL:

- `API` = https://dadosabertos.camara.leg.br/api/v2
- `ARQ` = https://dadosabertos.camara.leg.br/arquivos

## 0. O que muda o desenho do índice

1. O campo `vlrLiquido` da CEAP está com sinal invertido no lote e na API. Use `vlrDocumento - vlrGlosa`.
2. O lote anual da CEAP não traz as passagens aéreas SIGEPA, que a API e o portal trazem.
3. Presença em Plenário com justificativa existe no web service antigo SitCamaraWS, que funciona hoje.
4. A lista por legislatura tem 884 linhas e 649 pessoas; em exercício são 513.
5. Os limites da CEAP foram reajustados pelo Ato da Mesa 244, de 20/02/2026.
6. Relatoria por deputado pode ser derivada dos autores de PRL (parecer do relator) em lote.

## 1. Geral: API, lote e limites

- Arquivos em lote: `ARQ/{nome}/{formato}/{nome}-{ano}.{formato}`, em csv, xlsx, ods, json e xml. A página oficial informa atualização diária para todos. Fonte: https://dadosabertos.camara.leg.br/swagger/api.html?tab=staticfile (24/12/2026). Os `Last-Modified` vistos por HEAD eram de 23 e 24/12/2026.
- CSV: separador `;`, campos entre aspas, UTF-8 com BOM, quebras de linha dentro de campos (use um parser de CSV).
- Swagger: https://dadosabertos.camara.leg.br/api/v2/api-docs (24/12/2026).
- Paginação: `itens` e `pagina`, links `next` e `last`, total no cabeçalho `X-Total-Count`. Em `/proposicoes`, `itens=1000` devolveu 100. Em `/deputados`, `itens=1000` devolveu as 513 e 884 linhas. O teto varia por endpoint.
- Cabeçalhos: `Cache-Control: public, max-age=1800` (listas) ou `3600` (detalhe do deputado). `Retry-After: 30` aparece mesmo em respostas 200, então não serve como sinal de bloqueio.
- Limite de requisições: nenhum publicado nas páginas consultadas, e não há cabeçalho `X-RateLimit`. O pipeline deve impor o próprio ritmo (1 req/s bastou; nenhum 504 ou timeout em cerca de 40 chamadas).
- User-Agent `curl` foi aceito em todas as fontes. Sem autenticação.
- Termos: o conteúdo do portal é de domínio público e gratuito, reproduzível citando a fonte "Câmara dos Deputados". Fonte: https://www2.camara.leg.br/termo-de-uso-e-politica-de-privacidade/termos-gerais (24/12/2026). Não há licença específica da API (tipo CC) nas páginas vistas.

Tamanhos (HEAD ou download, 24/12/2026):

| Arquivo | MB |
|---|---|
| proposicoes-2025 / 2026 | 90 / 54 |
| proposicoesAutores-2025 | 39 |
| proposicoesTemas-2025 | 5 |
| votacoes-2025 / votacoesVotos-2025 | 9 / 58 |
| votacoesObjetos / Proposicoes / Orientacoes 2025 | 45 / 5 / 1 |
| eventos-2025 / eventosPresencaDeputados-2025 | 2,4 / 17 |
| orgaosDeputados-L57 | 4,6 |
| frentesDeputados | 98 |
| deputados | 1,4 |
| cotas/Ano-2025.csv.zip / Ano-2026.csv.zip | 6,3 / 5,4 |

## 2. Deputados

| Uso | URL | Observação |
|---|---|---|
| Em exercício hoje | `API/deputados?itens=1000` | 513 linhas |
| Toda a 57ª | `API/deputados?idLegislatura=57&itens=1000` | 884 linhas, 649 ids distintos (uma pessoa repete, inferência: troca de partido) |
| Detalhe | `API/deputados/{id}` | `ultimoStatus`: `situacao`, `condicaoEleitoral`, partido, UF, `urlFoto`, `gabinete.email` |
| Histórico | `API/deputados/{id}/historico` | `dataHora`, `situacao`, `condicaoEleitoral`, `siglaPartido`, `descricaoStatus` |
| Mandatos externos, ocupações | `.../mandatosExternos`, `.../ocupacoes` | não testados |

- A lista traz `id`, `nome`, `siglaPartido`, `siglaUf`, `idLegislatura`, `urlFoto`, `email`.
- Exemplo real (`/deputados/220593`, renunciou em 01/01/2025): `situacao` "Vacância", e-mail e gabinete nulos. O histórico registra posse ("Entrada - Posse de Eleito Titular") e saída ("Saída - Afastamento definitivo - Renúncia").
- Dias de exercício: somar intervalos entre um registro `situacao = Exercício` e o próximo com outra situação (inferência do método). A grafia varia (`VACANCIA` no histórico, "Vacância" no detalhe). Há registro inicial com `situacao` nula. Códigos possíveis em `API/referencias/deputados/codSituacao` (não lido).
- O detalhe devolve CPF e data de nascimento. Não armazenar CPF.

## 3. Proposições

Lote: `ARQ/proposicoes/csv/proposicoes-{ano}.csv`, `ARQ/proposicoesAutores/...`, `ARQ/proposicoesTemas/...`. API: `/proposicoes`, `/{id}`, `/{id}/autores`, `/{id}/temas`, `/{id}/tramitacoes`, `/{id}/relacionadas`, `/{id}/votacoes`.

| Arquivo | Campos relevantes |
|---|---|
| proposicoes | `id`, `siglaTipo`, `codTipo`, `numero`, `ano`, `ementa`, `dataApresentacao`, `uriPropPrincipal`, `uriPropPosterior`, `ultimoStatus_uriRelator`, `ultimoStatus_siglaOrgao`, `ultimoStatus_idSituacao`, `ultimoStatus_descricaoSituacao` |
| proposicoesAutores | `idProposicao`, `idDeputadoAutor`, `codTipoAutor`, `tipoAutor`, `ordemAssinatura`, `proponente` |
| proposicoesTemas | `uriProposicao`, `codTema`, `tema`, `relevancia` (sem `idProposicao`; extrair da URI) |

Tipos de autoria legislativa: PL (139), PLP (140), PEC (136), PRC (141, 400, 444) e PDL (550 a 564). Procedimentais: REQ, RPD, EMC, EMP, PRL, PAR, SBT, RIC, INC. A mesma sigla tem vários `codTipo` (REQ tem dezenas), então filtre REQ por `codTipo`. Fonte: `API/referencias/proposicoes/siglaTipo`.

Contagem no lote (2026 parcial):

| Sigla | 2025 | 2026 |
|---|---|---|
| PL / PLP / PEC | 6588 / 234 / 24 | 6346 / 316 / 12 |
| PDL / PRC / MPV | 1147 / 89 / 46 | 1337 / 64 / 76 |
| REQ / RPD | 12026 / 29235 | 7718 / 10289 |
| EMC / EMP / SBT | 7588 / 535 / 2648 | 2833 / 821 / 2233 |
| PRL | 15501 | 9549 |

Para PL em 2025, a API (`X-Total-Count` 6588) bate com o lote.

Autoria (PL, PLP e PEC de 2025, 11.715 linhas):

- `proponente = 1` marca autor e `0` marca apoio. Há 2.562 linhas com `proponente = 1` e `ordemAssinatura` maior que 1: coautor também é proponente.
- Autor principal: `ordemAssinatura = 1` (sempre proponente na amostra). Das proposições com proponente, 6.576 têm um só.
- PEC exige muitas assinaturas; não conte todas como autoria.
- Há autores não deputados (Senado, Executivo, comissões), com `idDeputadoAutor` vazio.

Situação (PL, PLP, PEC, PDL, PRC), pelos ids vistos: 1140 transformado em norma (197 de 2025; 38 de 2026), 923 arquivada, 950 retirado pelo autor, 926 aguardando Senado, 925 tramitando em conjunto, 924 pronta para pauta, 907 aguardando relator. Há situação vazia (333 em 2025; 1.062 em 2026). Aprovada na Câmara não tem um código único (inferência): combinar situação, `tramitacoes` e votações. Apensada aprovada junto aparece em `uriPropPrincipal`.

Pegadinhas: o arquivo do ano é pelo `ano` da proposição, e `dataApresentacao` pode divergir (PL 1051/2026, id 281460, traz 2005-04-12). O arquivo de 2025 tem 107.529 linhas com data em 2025 de 107.640.

Relatorias:

- `ultimoStatus_uriRelator` é só o relator atual (4.575 das proposições legislativas de 2025).
- Alternativa em lote: autores de PRL. Em 2025, as 15.501 linhas de autor de PRL têm `idDeputadoAutor` (425 deputados) e todo PRL tem `uriPropPrincipal`. Que autor do PRL é o relator é inferência pela natureza do tipo; um PRL não é uma relatoria única (há vários pareceres por matéria), então deduplicar por (deputado, proposição principal).

## 4. Votações

| Arquivo (`ARQ/.../csv/...-{ano}.csv`) | Campos |
|---|---|
| votacoes | `id`, `data`, `dataHoraRegistro`, `siglaOrgao`, `idEvento`, `aprovacao`, `votosSim`, `votosNao`, `votosOutros`, `descricao` |
| votacoesVotos | `idVotacao`, `dataHoraVoto`, `voto`, `deputado_id`, `deputado_siglaPartido`, `deputado_siglaUf` |
| votacoesObjetos / votacoesProposicoes | `idVotacao`, `proposicao_id`, `proposicao_siglaTipo`, número, ano |
| votacoesOrientacoes | `idVotacao`, `siglaBancada`, `orientacao` |

- API: `/votacoes?idOrgao=180&dataInicio=&dataFim=`, `/votacoes/{id}/votos`, `/{id}/orientacoes`.
- Nominal no Plenário: `siglaOrgao = PLEN` (órgão 180) e existência de linhas em votacoesVotos. Em 2025: 13.826 votações, 2.041 no PLEN, 429 nominais no PLEN (550 com votos em todos os órgãos). As simbólicas não têm linhas.
- Por votação nominal no PLEN: de 263 a 494 votos (mediana 405), sem duplicata de deputado.
- Valores de `voto` em 2025: `Sim`, `Não`, `Abstenção`, `Obstrução`, `Artigo 17` e vazio (421). O significado do vazio não está documentado (hipótese: votação secreta). `Artigo 17` é o presidente da sessão, que não vota (leitura do RICD, não verificada aqui).
- Ausência não é código: é o deputado em exercício na data sem linha na votação. Cruzar com histórico e com a presença.

## 5. Presença

| Fonte | Cobre | Justificativa | Status |
|---|---|---|---|
| `ARQ/eventosPresencaDeputados/csv/...-{ano}.csv` | Plenário e comissões | não | funciona |
| `API/eventos/{id}/deputados` | idem, por evento | não | funciona (476 no evento 75386) |
| SitCamaraWS | Plenário | sim | funciona |
| Página `/deputados/{id}?ano=` | Plenário e comissões | contagens | HTML |

- eventosPresencaDeputados: `idEvento`, `dataHoraInicio`, `idDeputado`. Juntar com eventos (`descricaoTipo`, `situacao`). Em 2025: 2.440 eventos com presença, entre eles 120 Sessões Deliberativas (389 a 506 presentes; há 127 encerradas) e 952 Reuniões Deliberativas. Nos 171.217 votos nominais de Plenário, nenhum votante faltava na lista de presença.
- SitCamaraWS (`https://www.camara.leg.br/SitCamaraWS/sessoesReunioes.asmx/`):
  - `ListarPresencasDia?data=dd/mm/aaaa&numMatriculaParlamentar=&siglaPartido=&siglaUF=`: XML de cerca de 330 KB com os 512 do dia. Campos `carteiraParlamentar`, `descricaoFrequenciaDia` (Presença, Ausência, Ausência justificada), `justificativa`, `presencaExterna`, `sessaoDia/frequencia`.
  - `ListarPresencasParlamentar?dataIni=&dataFim=&numMatriculaParlamentar=` (parâmetro = carteira): respondeu também para fevereiro e março de 2023.
  - Chave: `carteiraParlamentar`, que não é o `id` da API nem a `matricula` de `Deputados.asmx/ObterDeputados`. A CEAP liga `nuCarteiraParlamentar` a `ideCadastro` (= id): 503 de 512 mapeados com o arquivo de 2026, sem ambiguidade. Os 9 restantes precisam de casamento por nome e UF.
  - É serviço legado, sem garantia de continuidade (inferência). Guardar cópia do que for coletado.
- Exemplo da página (id 204379, 2025): Plenário 105 dias presentes, 7 ausências justificadas, 9 não justificadas; comissões 44 presenças, 9 justificadas, 50 não justificadas. Ausência justificada em comissão só foi vista nesta página HTML.

## 6. Comissões, cargos, frentes

- `ARQ/orgaosDeputados/csv/orgaosDeputados-L57.csv`: `uriOrgao`, `siglaOrgao`, `nomeOrgao`, `uriDeputado`, `cargo`, `dataInicio`, `dataFim` (vazio = vigente). 13.480 linhas. `cargo`: Titular, Suplente, Presidente, 1º/2º/3º Vice-Presidente, Relator, Coordenador. Inclui a Mesa (`siglaOrgao = MESA`).
- API: `/deputados/{id}/orgaos` (`titulo`, `codTitulo`, datas; sem `dataInicio`/`dataFim` devolveu só 4 itens para um deputado, inferência: recorte atual).
- Mesa: também `ARQ/legislaturasMesas`. Lideranças: `API/legislaturas/{id}/lideres` e `API/partidos/{id}/lideres` (não testados); a página do deputado lista vice-lideranças com datas.
- Frentes: `ARQ/frentes` e `ARQ/frentesDeputados` (`id`, `titulo`, `deputado_.id`, `deputado_.titulo`, datas, que vieram vazias na amostra). Assinar frente é barato: peso baixo ou nulo no índice.

## 7. Discursos

`API/deputados/{id}/discursos?dataInicio=&dataFim=&itens=&pagina=` (também `idLegislatura`). Campos: `dataHoraInicio`, `tipoDiscurso` (ex.: "PELA ORDEM"), `faseEvento`, `sumario`, `transcricao`, `keywords`, `urlTexto`, `urlAudio`, `urlVideo`, `uriEvento`. Não há arquivo em lote na lista oficial: são 513 consultas ou mais por atualização. Sem datas o padrão é uma janela recente (não testado); informe sempre `dataInicio` e `dataFim`. Exemplo: 25 discursos em 2025 (id 204379).

## 8. CEAP

- Lote: `https://www.camara.leg.br/cotas/Ano-{ano}.csv.zip` (2008 a 2026). API: `API/deputados/{id}/despesas?ano=&mes=&itens=100`.
- Campos do lote: `ideCadastro` (= id do deputado), `nuCarteiraParlamentar`, `codLegislatura`, `numSubCota`, `txtDescricao`, `txtFornecedor`, `txtCNPJCPF`, `datEmissao`, `vlrDocumento`, `vlrGlosa`, `vlrLiquido`, `vlrRestituicao`, `numMes`, `numAno`, `ideDocumento`, `urlDocumento`, `cpf` (descartar).
- 937 linhas de 2025 sem `ideCadastro` (lideranças).

Pegadinhas confirmadas:

1. Sinal: em 2025, 170.536 de 170.928 linhas têm `vlrDocumento` positivo e `vlrLiquido` negativo (27 têm ambos negativos; 364 das positivas são "PASSAGEM AÉREA - RPA"). A API repete (`valorDocumento` 750,00, `valorLiquido` -750,00).
2. Lote sem SIGEPA: nem 2025 nem 2026 contêm "SIGEPA". Para o id 204379, março de 2025: lote 25 documentos e R$ 42.389,43; API 38 e R$ 56.801,67. Os 13 extras são "PASSAGEM AÉREA - SIGEPA". O portal mostra R$ 56.801,67, igual à soma de `valorDocumento` da API.

Consequência: para totais corretos, usar a API (513 x 12 consultas por ano) ou lote mais complemento SIGEPA pela API, e reconferir contra a página do deputado.

### Limite mensal por UF

Ato da Mesa 43/2009, Anexo Único, atualizado pelo Ato da Mesa 244, de 20/02/2026 (IPCA de fevereiro de 2023 a dezembro de 2025), em vigor na publicação. Fontes (24/12/2026): https://www2.camara.leg.br/legin/int/atomes/2026/atodamesa-244-20-fevereiro-2026-798720-publicacaooriginal-178157-cd-mesa.html (ato) e https://www.camara.leg.br/cota-parlamentar/ (tabela de valores abaixo).

| UF | R$ | UF | R$ | UF | R$ |
|---|---|---|---|---|---|
| AC | 57.359,87 | MA | 54.537,99 | RJ | 47.267,41 |
| AL | 53.164,36 | MG | 47.645,91 | RN | 55.198,09 |
| AM | 56.151,46 | MS | 52.707,93 | RO | 56.267,90 |
| AP | 55.929,26 | MT | 51.439,83 | RR | 58.474,70 |
| BA | 50.965,29 | PA | 54.624,17 | RS | 53.086,78 |
| CE | 54.879,34 | PB | 54.402,48 | SC | 51.951,42 |
| DF | 41.612,55 | PE | 53.997,81 | SE | 52.248,86 |
| ES | 49.160,15 | PI | 53.195,84 | SP | 48.727,46 |
| GO | 46.979,73 | PR | 50.807,19 | TO | 51.525,80 |

- A versão "atualizada" do Ato 43 no portal de legislação ainda mostra o anexo de 2023 (AC 50.426,26; DF 36.582,46). Esses valores valem para 2025 e até a vigência do Ato 244.
- Há adicional para líderes, vice-líderes e presidentes de comissão (art. 1º, § 1º; redação do Ato 246, de 02/03/2026). O saldo acumula dentro do exercício (art. 13). Comparar gasto anual com o teto anual, não mês a mês.

## 9. Outros dados por deputado

| Dado | Fonte | Forma |
|---|---|---|
| Verba de gabinete | `https://www.camara.leg.br/deputados/{id}/verba-gabinete?ano=` | HTML; teto R$ 165.806,07 (Ato da Mesa 243/2026) |
| Pessoal de gabinete | `.../pessoal-gabinete?ano=` | HTML; quantidade (35 na amostra) |
| Auxílio-moradia e imóvel funcional | página do deputado | HTML; auxílio de R$ 4.253,00 (Ato 03/2015), complemento de até R$ 4.148,80 |
| Missões oficiais | `.../missao-oficial?ano=` | HTML |
| Subsídio | `.../remuneracao?ano=` | R$ 46.366,19 (Decreto Legislativo 172/2022), igual para todos |
| Emendas | https://portaldatransparencia.gov.br/download-de-dados/emendas-parlamentares/UNICO (redireciona para zip da CGU) | 48 MB, Last-Modified 18/12/2026 |
| Funcionários da Câmara | `ARQ/funcionarios/csv/funcionarios.csv` | lotação e cargo; sem salário nas colunas |

Fontes dos tetos: https://especial.camara.leg.br/posse2027/exercicios-do-mandato/ e a página do deputado (24/12/2026). O SIOP não foi consultado.

## 10. Fiscalização

| Instrumento | Sigla e `codTipo` | 2025 | 2026 |
|---|---|---|---|
| Requerimento de informação | RIC 148 | 8223 | 3348 |
| RIC por comissão | REQ 1017 | 283 | 232 |
| Proposta de fiscalização e controle | PFC 138 | 40 | 34 |
| Convocação de ministro em comissão | REQ 523 | 296 | 122 |
| Convocação de ministro no Plenário | REQ 356 | 137 | 21 |
| Audiência pública | REQ 294 | 2617 | 1366 |
| Indicação | INC 133 (mais 1025, à Mesa) | 3180 | 1853 |
| Solicitação ao TCU | SIT 151 | 137 | 72 |
| Comissão externa | REQ 349 | 36 | 16 |

- CPI: REQ 317 (constituição), PRC 400 (criação por resolução); REQ 317 não apareceu em 2025 nem 2026. Atos dentro de CPI: REQ 1018, 1029 a 1032.
- Convocação também pode aparecer como REQ 150 (1 por ano) ou RQC 505.
- Muitos REQ de comissão são aprovados em comissão; a autoria está em proposicoesAutores.

## Não confirmado

- Se o sinal invertido de `vlrLiquido` é defeito passageiro ou mudança de convenção, e desde quando. Só 2025 foi analisado.
- Por que o lote omite SIGEPA e desde quando; a ausência em 2026 foi verificada só por busca do termo.
- Ato da Mesa 281, de 14/12/2026, que o texto do Ato 43 cita ao lado de itens da CEAP: não foi lido.
- Cópia do Ato 243/2026 (verba de gabinete) e Ato 196/2025 quanto aos sublimites por despesa: valores vistos só na página oficial de orientação.
- Significado de `voto` vazio e regra exata do `Artigo 17`.
- Limite de requisições e licença formal da API.
- Teto de `itens` em cada endpoint.
- Cobertura do SitCamaraWS antes de 2023 e dias sem sessão; justificativas em comissão em formato estruturado.
- Colunas do arquivo de emendas e como casar o autor com o id do deputado (inferência: por nome). Portaria de Governança de Dados 226/2025: não lida.
- Endpoints de líderes, mandatos externos, ocupações e códigos de situação do deputado.
