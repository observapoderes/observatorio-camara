# Mudanças

## 0.1.4 (24/12/2026)

- A página do código aponta para o espelho público do pacote no GitHub. O pacote do site, com o SHA-256, continua sendo a referência para conferir.

## 0.1.3 (24/12/2026)

- A página do código mostra a data em que a versão saiu, e não a da última montagem do site.
- A publicação do site para se a API não responder, e a instalação só termina com a API no ar.

## 0.1.2 (24/12/2026)

- A cópia de segurança remota tem prazo e usa menos pedidos. Se o serviço recusar, a cópia local fica feita, o erro aparece no registro e o envio é tentado de novo no dia seguinte.
- Guia de operação, com o que fazer para voltar atrás.

## 0.1.1 (24/12/2026)

- A API responde 405 a pedidos que não sejam de leitura. Antes devolvia a mesma resposta da consulta.
- A cópia de segurança do banco usa só o Node, sem depender de outro programa instalado na máquina.
- A instalação traz as dependências que montam o site e não para à espera de resposta.

## 0.1.0 (24/12/2026)

Primeira publicação, em versão preliminar e com a metodologia em revisão.

- Ranking e perfil dos deputados que exerceram o mandato na 57ª Legislatura, com nota de 0 a 100 em cinco dimensões, faixa de posição e as contagens de onde a nota sai.
- Coleta dos dados abertos da Câmara, com cache em disco e intervalo entre pedidos. CPF e motivo de licença são descartados antes de qualquer gravação.
- API pública só de leitura e planilha do ranking em CSV.
- Metodologia v1, com pesos, fórmulas, limites e fontes de cada dimensão, conferida com a fonte oficial em doze deputados (`docs/conferencia-v1.md`).
- Rotina diária que recalcula toda semana e trata a troca de legislatura: a 57ª é congelada em fevereiro de 2027 e a 58ª começa sem nota.
- Código aberto em pacote baixável na página `/codigo/`.

Para voltar atrás na API: `operacao/instalar.sh` com a tag anterior. No site: republicar a versão anterior no painel do Cloudflare Pages.
