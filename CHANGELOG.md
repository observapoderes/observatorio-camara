# Mudanças

## 0.5.0 (26/12/2026)

- Selo de integridade do certificado: um HMAC-SHA256 sobre o código, o SHA-256 do PDF e os dados gravados na emissão, com um segredo que fica em arquivo fora do banco (`CERT_SEGREDO_ARQUIVO`, permissão 600). Com o selo ligado, registro mudado no banco sem o segredo deixa de conferir. Sem a variável, emissão e consulta seguem como antes.
- A consulta de certificado ganha a situação "adulterado": `GET /api/premio/certificado/:codigo` responde `"situacao": "adulterado"` e `/premiacao/verificar/` mostra "Registro adulterado" no lugar da ficha. A consulta passa a mostrar também o SHA-256 da apuração da edição.
- `premio selar` grava o selo nos certificados emitidos sem ele, sem mudar PDF, código, dados nem a apuração; `premio estado` termina com a situação do selo. A ordem para ligar o selo numa edição já emitida está no guia de operação.
- `premio minuta` gera, com a edição ainda apurada, um PDF por categoria com os dados que a aprovação gravaria, o código `OC57-00000000` e a marca "MINUTA, SEM VALIDADE", para ler nome, cargo e categoria antes de aprovar. Não grava no banco, e a consulta não encontra o código de zeros.
- `premio certificado --formato=grafica` gera o certificado para impressão: A4 paisagem com 3 mm de sangria, marcas de corte e cores em CMYK. O arquivo não é PDF/X e as tintas não passaram por prova de cor. `--formato=conferencia` gera uma folha de uso interno com os itens de segurança ampliados e os dois SHA-256. Os dois ficam fora do pacote público de código, como a arte.
- O banco ganha a coluna `selo` em `premio_certificados`, criada na primeira abertura em escrita. Certificado emitido não muda.
- A metodologia descreve o tratamento de quem não estava em exercício na data oficial e o selo de integridade.

Para voltar atrás: tire `CERT_SEGREDO_ARQUIVO` do ambiente da API e reinicie-a, e a consulta volta a responder sem selo; os selos gravados ficam no banco e a versão anterior ignora a coluna. API e site voltam à versão anterior como nas outras versões.

## 0.4.0 (26/12/2026)

- Certificado do prêmio refeito em gravura sobre papel branco, na ideia do certificado do Observatório do Senado. O plenário inteiro ocupa a direita e gira até o raio do estado premiado apontar para o nome; as cadeiras escuras mostram o âmbito do prêmio e a bancada premiada leva a única cor quente da folha. O QR, o código e o endereço de conferência ficam no centro. A coluna de texto diz a nota, o número de concorrentes, o período apurado e a versão da metodologia, e que o prêmio mede atividade registrada, não mérito.
- No certificado, quem não estava em exercício na data oficial do prêmio passa a ter tratamento, lido do histórico de situação que a Câmara publica: "Deputado entre 2023 e 2025" para quem teve o mandato encerrado e "Deputado licenciado" para quem segue com o mandato. Abaixo do nome vão o partido e o estado. A página do prêmio e o e-mail não mudam.
- A linha de cargo gravada na emissão de quem não estava em exercício mas segue com o mandato passa a "Deputado Federal licenciado" (ou "afastado"), com o estado e o partido; antes saía "Exerceu o mandato", no passado, como a de quem teve o mandato encerrado.
- Os certificados da 57ª Legislatura são reemitidos no desenho novo, com códigos novos, antes do envio aos gabinetes. Os códigos anteriores deixam de existir; nenhum tinha sido enviado.
- Pacote público de código: a arte do certificado fica fora dele. O pacote continua a calcular e a apurar; sem a arte, `premio aprovar` para com aviso, antes de gravar, e não emite certificado. O que o resto do código usa do certificado (linha de cargo, endereço de verificação, nome do arquivo) passou a `apps/api/src/premio/certificado-dados.ts`, que é público.
- O gerador do pacote recusa arquivo público que descreva a arte de segurança do certificado.
- Cada certificado em PDF passa de cerca de 62 kB para cerca de 300 kB (entre 280 e 340 kB, conforme o código).

Para voltar atrás: API e site voltam à versão anterior como nas outras versões, e o desenho anterior do certificado volta com ela. Certificado já enviado não muda.

## 0.3.0 (26/12/2026)

- Endereço próprio: o site passa a `https://observacamara.org` e a API a `https://api.observacamara.org`. Os endereços anteriores, `camara.observasenado.org` e `api-camara.observasenado.org`, seguem respondendo durante a transição.
- O certificado do prêmio traz, impresso e no QR, `observacamara.org/premiacao/verificar/`. Esse endereço é fixo no código e não acompanha a configuração do ambiente: certificado emitido não se reimprime.
- API: `SITE_URL`, `API_URL`, `EMAIL_REMETENTE` e `EMAIL_RESPOSTA` têm o domínio novo como padrão. `ORIGENS_EXTRAS` recebe origens adicionais que podem ler a API pelo navegador, separadas por vírgula.
- Site: endereço, API pública e contato vêm de `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_API_PUBLICA` e `NEXT_PUBLIC_EMAIL`, com o domínio novo como padrão. Sitemap, `robots.txt`, política de conteúdo e pacote da marca acompanham.
- A auditoria da saída pública aceita as caixas do projeto nos dois domínios (`@observacamara.org` e `@observasenado.org`) e recusa domínio parecido, subdomínio e sufixo a mais.

Para voltar atrás: API e site voltam à versão anterior como nas outras versões; os endereços anteriores não foram desligados.

## 0.2.0 (25/12/2026)

- Prêmio Observatório da Câmara: a página `/premiacao/` traz as regras, as ressalvas e o resultado da legislatura. O resultado é lido da API e aparece ou some com a divulgação, sem nova publicação do site.
- Consulta de certificado em `/premiacao/verificar/`: diz se o código é válido, revogado ou inexistente e mostra o SHA-256 do PDF. O QR do certificado abre a consulta. Certificado revogado também aparece em `/premiacao/`, na categoria, com a data e o motivo; o resultado publicado não é refeito.
- API: `GET /api/premio`, que responde 404 enquanto o resultado não foi divulgado, e `GET /api/premio/certificado/:codigo`.
- Apuração, aprovação, divulgação, recolhimento e revogação pela linha de comando, sempre à mão. Os passos estão no guia de operação. A apuração pode sair de uma coleta guardada (`premio apurar --fontes=<arquivo.db>`); o nome e o SHA-256 do arquivo ficam gravados na edição.
- O certificado traz o cargo de quem estava em exercício na data oficial e, para quem não estava, diz que exerceu o mandato na legislatura.
- A metodologia ganhou a seção do prêmio, e a página `/metodologia/` aponta para ele.
- Apuração do prêmio: quando a situação publicada de uma proposta tem data posterior à data oficial, a etapa vem de evento datado da tramitação oficial (norma, etapa 4; fim do prazo de recurso na Mesa, etapa 2). Antes, qualquer andamento depois da data oficial apagava a prova da situação, mesmo a de norma antiga. O ranking do site não muda.
- Envio dos certificados por e-mail ao endereço institucional de cada gabinete premiado, pela linha de comando: lista e prévia sem rede, prova a um endereço de teste e envio oficial com confirmação do número de destinatários. Quem não tem endereço publicado pela Câmara não recebe mensagem e pode pedir o arquivo pelo contato. Envio sem resposta clara do provedor fica marcado como incerto e não se repete sozinho.
- A página de privacidade descreve os campos de busca, a conferência de certificado e o e-mail enviado aos gabinetes premiados.

Para voltar atrás: `pnpm --filter api premio recolher` tira o resultado do ar sem publicar nada; API e site voltam à versão anterior como nas outras versões.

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
