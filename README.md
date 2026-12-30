# Observatório da Câmara

Acompanhamento da atividade dos deputados federais com dados abertos da Câmara dos Deputados. O site publica o IDDep (Índice de Desempenho dos Deputados), de 0 a 100, com as contagens que formam cada nota, a fonte e a data da coleta.

- Site: https://observacamara.org
- API pública: https://api.observacamara.org
- Método: [docs/METODOLOGIA.md](docs/METODOLOGIA.md)
- Contato: contato@observacamara.org

Projeto independente, sem vínculo com a Câmara dos Deputados, partidos ou mandatos. A nota resume atividade registrada em dados oficiais. Ela não mede mérito, honestidade nem posição política, e não é recomendação de voto. **A metodologia está na versão 1, preliminar e em revisão.**

O código nasceu do [Observatório do Senado](https://observasenado.org), do mesmo projeto.

## Como é feito

| Parte | Pasta | O que faz |
|---|---|---|
| Coleta | `apps/api/src/fontes` | Baixa arquivos em lote e consulta a API e o serviço de presença da Câmara, com cache em disco e intervalo entre pedidos |
| Cálculo | `apps/api/src/calculo` | Das contagens à nota: exercício, etapas da tramitação, limites da cota, percentis, faixa de posição |
| Rankings | `apps/api/src/rankings` | Grava cada cálculo com SHA-256, monta a planilha e congela a legislatura encerrada |
| API | `apps/api/src/api` | Ranking, perfil e listas, só leitura |
| Site | `apps/web` | Next.js com exportação estática, uma página por deputado |

São dois tipos de banco SQLite. `fontes-L57.db` guarda o que veio da Câmara na 57ª Legislatura e pode ser refeito. `rankings.db` guarda os números publicados e precisa de cópia de segurança.

## Rodar

Node 22 e pnpm 10.

```bash
pnpm install
export DADOS_DIR=/caminho/para/uma/pasta   # banco e cache, cerca de 2 GB
pnpm coletar                               # a primeira coleta leva algumas horas; pode ser interrompida e repetida
pnpm calcular
pnpm api                                   # http://127.0.0.1:3022
NEXT_PUBLIC_API_URL=http://127.0.0.1:3022 pnpm dev:web
```

Testes e conferência de tipos:

```bash
pnpm lint
pnpm test
pnpm --filter web test:e2e                 # sobe uma API fictícia e o site montado
```

`RELOGIO_SIMULADO` (só fora de produção) faz a API e o cálculo rodarem como se fosse outra data, para ensaiar a troca de legislatura.

## Configuração

| Variável | Onde | Padrão |
|---|---|---|
| `DADOS_DIR` | API e coleta | obrigatória |
| `PORT`, `HOST` | API | `3022`, `127.0.0.1` |
| `INDICE_SIGLA`, `INDICE_NOME`, `SITE_URL`, `API_URL` | API | nome e endereços do projeto |
| `NEWSLETTER_LIGADA`, `NEWSLETTER_SEGREDO_ARQUIVO`, `NEWSLETTER_BANCO`, `NEWSLETTER_TETO_DIARIO`, `NEWSLETTER_REDE_DIARIO` | API | newsletter desligada; ver `docs/operacao.md` |
| `ADMIN_SEGREDO_ARQUIVO`, `PASSKEY_ORIGENS`, `PASSKEY_RP_ID`, `NEWSLETTER_ENVIOS_POR_DIA` | API | painel de administração desligado; ver `docs/operacao.md` |
| `NEWSLETTER_ENVIO`, `ADMIN_EMAIL` | API | edição mensal com envio manual e sem prévia por e-mail; ver `docs/operacao.md` |
| `NEXT_PUBLIC_API_URL` | site | obrigatória no build |
| `NEXT_PUBLIC_INDICE_SIGLA`, `NEXT_PUBLIC_INDICE_NOME`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_EMAIL` | site | nome e endereços do projeto |
| `NEXT_PUBLIC_DONATION_WALLETS_JSON` | site | lista JSON dos endereços de contribuição; sem ela, `/apoie/` avisa que o canal está em configuração |
| `NEXT_PUBLIC_PRELIMINAR` | site | `1` liga o aviso de versão preliminar. O padrão é desligado |

A montagem do texto da edição da newsletter tem variáveis próprias, descritas em `docs/operacao.md`.

## Licença

Código sob licença MIT ([LICENSE](LICENSE)). Os dados são da Câmara dos Deputados, publicados como dados abertos. As fotos têm crédito e licença próprios, listados na página de créditos do site.
