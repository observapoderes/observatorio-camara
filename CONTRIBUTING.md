# Contribuindo

Críticas ao método, correções de dados e relatos técnicos chegam pelo mesmo endereço: `contato@observacamara.org`.

## Crítica ao método

Diga qual peso, fórmula, dimensão ou fonte está em questão, o que mudaria e por quê. Referência estatística ou acadêmica ajuda. O método atual está em `docs/METODOLOGIA.md`.

## Dado errado

Envie:

- nome do deputado e endereço da página;
- o campo e o valor mostrado;
- o valor esperado;
- o link do registro oficial da Câmara.

## Relato técnico

Envie o endereço da página, os passos para repetir, o que aconteceu, o que era esperado, o navegador e o sistema. Problema de acessibilidade entra aqui. Falha de segurança também: não a divulgue antes da correção.

## Padrões do código

- TypeScript estrito, com nomes, mensagens e documentação em português.
- Nenhuma credencial, banco, cache, log ou dado pessoal desnecessário.
- Mudança no índice vem com justificativa em `docs/METODOLOGIA.md`, versão nova e teste.
- `pnpm lint` e `pnpm test` passam antes de propor a mudança.

O projeto trata de fatos públicos com fonte. Propaganda eleitoral, ataque pessoal e desinformação ficam de fora.
