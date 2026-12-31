# Mudanças

## 0.9.2 (31/12/2026)

- Certificados do prêmio: `premio-envio avulso --deputado=ID --para=ENDERECO` envia a quem não tem e-mail publicado pela Câmara, em endereço público que a própria pessoa ou o órgão dela divulga. Um por vez, registrado como envio oficial; recusa quem tem endereço da Câmara, quem já recebeu e quem tem resultado incerto.
- Site: as páginas do prêmio, da conferência e da privacidade dizem que esse endereço pode ser usado.

Para voltar atrás: API e site voltam à versão anterior como nas outras versões. E-mail enviado não volta.

## 0.9.1 (31/12/2026)

- Site: o rodapé traz o crédito "Mantido pelo Observatório dos Poderes", com a marca, e o link para o Instagram do Observatório. `/sobre/` ganha a seção "Quem mantém", e `/contato/`, a seção "Redes sociais".
- Site: `/codigo/` leva ao GitHub, no repositório público do Observatório dos Poderes. O pacote com SHA-256 continua no site; a lista de arquivos sai, e os endereços antigos de arquivo redirecionam (`public/_redirects`). Os documentos de `docs/` mantêm página própria.

Para voltar atrás: o site volta à versão anterior como nas outras versões. Nada muda na API nem no banco.

## 0.9.0 (30/12/2026)

- Site: página `/apoie/`, com o endereço de bitcoin que recebe contribuições, o passo a passo por instituição, a política de contribuições e as perguntas comuns, e página `/transparencia/`, com o endereço, as categorias de despesa e a independência de quem contribui. O endereço vem de `NEXT_PUBLIC_DONATION_WALLETS_JSON` no build; sem ela, as duas páginas dizem que o canal está em configuração.
- Site: `/metodologia/historico/` reúne as mudanças do cálculo e do prêmio, com data, motivo e efeito.
- Prêmio: tabela de premiados por partido e planilha com a nota de cada deputado avaliado, em `GET /api/premio.csv`. A planilha é gravada por `premio planilha`, que refaz a conta e só grava se o SHA-256 for o da apuração.
- Site: o prêmio passa para o menu principal, a página inicial termina com a inscrição na newsletter, e o rodapé ganha Apoie, Transparência financeira e Histórico de correções. Sobre, metodologia, contato, privacidade e termos explicam o apoio voluntário.
- Newsletter: o rodapé da edição leva às páginas de apoio e de transparência financeira.

Para voltar atrás: API e site voltam à versão anterior como nas outras versões. A planilha gravada fica no banco sem uso, e a versão anterior não a lê. Para tirar só o endereço do ar, esvazie a variável e publique o site.

## 0.8.0 (29/12/2026)

- Certificado do prêmio: `GET /api/premio/certificado/{codigo}/pdf` entrega o PDF emitido, byte a byte, a quem tem o código. Só responde para certificado válido de edição divulgada; revogado, adulterado ou desconhecido dá 404.
- Site: a conferência de certificado válido ganha o botão "Baixar o certificado (PDF)".

Para voltar atrás: API e site voltam à versão anterior como nas outras versões. Nada muda no banco nem nos certificados.

## 0.7.0 (26/12/2026)

- Prêmio: o segundo e o terceiro lugares do Grande Prêmio também recebem certificado, com o lugar escrito nele. `premio podio` os emite numa edição já aprovada ou divulgada, com código e selo como os demais, sem mudar a apuração nem os certificados existentes; rodar de novo não emite outros.
- E-mail do prêmio: `premio-envio` ganha `--remessa=podio`, com fila, registro e chave de idempotência próprios. Sem a opção, tudo continua a tratar só dos primeiros lugares. Quem já recebeu a primeira mensagem lê na segunda que ela complementa a anterior.
- A consulta de certificado mostra o lugar (`lugar` em `/api/premio/certificado/{codigo}`), e a lista de revogados diz de qual lugar é o certificado (`lugar` em `revogados` de `/api/premio`).
- Site: as páginas do prêmio, da conferência e da privacidade dizem quem recebe certificado e quantas mensagens o gabinete recebe.
- O banco ganha as colunas `lugar`, em `premio_certificados`, e `remessa`, em `premio_envios`, criadas na primeira abertura em escrita. Certificado emitido e envio registrado não mudam.

Para voltar atrás: API e site voltam à versão anterior como nas outras versões, e ela abre o banco já mudado. Certificado emitido se corrige com `premio revogar`. Com a versão anterior, não envie e-mail do prêmio: ela não distingue as duas remessas.

## 0.6.2 (26/12/2026)

- Newsletter, envio em lote: remessa com entrega sem certeza não é mais dada como enviada. Edição e boletim ficam em envio, o painel lista as entregas a conferir, inclusive em remessa já fechada, e o envio das 14h termina com erro até alguém conferir no painel do provedor e registrar o resultado com `newsletter resolver`. A entrega é gravada antes do pedido ao provedor, para uma queda do processo não virar segundo e-mail.
- `newsletter reabrir` devolve a envio uma remessa já fechada, com `--so-falhas` para repetir só quem ficou sem receber, e não alcança quem confirmou a inscrição depois do primeiro fecho. Remessa que fecha com tentativas esgotadas diz quantos ficaram sem receber. `reabrir` e `resolver` esperam o lote em curso terminar.
- Um lote por vez entre o painel e o envio agendado, com trava no banco de inscritos. Três falhas seguidas encerram o lote. O saldo de envios do dia volta à meia-noite de Brasília. A pausa entre envios passa a 250 ms.
- Edição: o painel só deixa aprovar a edição do mês anterior. Edição aprovada que não saiu dentro do mês aparece no painel como "Aprovada, mas não saiu" e faz o envio das 14h terminar com erro, em vez de sumir. A prévia que falhou é tentada de novo às 14h.
- Boletim: a mesma chave de pedido com outro assunto ou texto é recusada, e o resto de um boletim em envio sai só pelo botão do painel.
- Inscrição: o teto do dia conta todo pedido, de modo que a resposta não distingue quem já é inscrito, e o painel mostra a conta do dia e avisa quando o teto fecha o formulário.
- Site: o aviso de versão preliminar fica desligado por padrão (`NEXT_PUBLIC_PRELIMINAR=1` liga). As páginas do prêmio e da metodologia dizem só a versão da metodologia.
- Banco de inscritos: duas migrações aplicadas ao abrir, a tabela de travas e o instante do primeiro fecho de cada remessa.

Para voltar atrás: API e site voltam à versão anterior como nas outras versões. O banco de inscritos já migrado não volta ao formato anterior; guarde a cópia feita pelo backup antes de instalar a versão anterior sobre ele.

## 0.6.1 (26/12/2026)

- Certificado do prêmio: a linha da nota passa a "Nota pela versão 1 da metodologia", sem a palavra "preliminar". O certificado diz qual versão calculou a nota e não a qualifica.
- E-mail do prêmio: a saudação usa a forma oficial de tratamento ("Excelentíssima Senhora Deputada", "Excelentíssimo Senhor Deputado"), tirada do tratamento que a emissão gravou; para mandato encerrado sai sem o cargo, e quando o registro não permite decidir o e-mail volta a "Ao gabinete de". O texto comunica o primeiro lugar e o período medido, diz que o resultado vem só dos dados abertos da Câmara, aponta a metodologia, o código-fonte e a página de consulta do certificado, e fecha com "Respeitosamente".
- Os certificados da 57ª Legislatura são reemitidos com o texto novo, com códigos novos, antes do envio aos gabinetes; os códigos anteriores deixam de existir e nenhum tinha sido enviado.

Para voltar atrás: API e site voltam à versão anterior como nas outras versões. Certificado reemitido não volta ao texto anterior.

## 0.6.0 (26/12/2026)

- Newsletter mensal por e-mail. A inscrição fica em `/newsletter/`, vale só depois da confirmação por link, e todo e-mail traz o link de cancelamento. Nasce desligada: sem `NEWSLETTER_LIGADA`, a API recusa a inscrição sem gravar o endereço e o formulário avisa que ela ainda não abriu. O envio em lote ainda passa por correções antes de a inscrição abrir.
- A edição cobre o mês anterior e é montada dos bancos do projeto: votações nominais do Plenário por proposição, proposições apresentadas, ranking, movimentações do exercício do mandato e cota parlamentar. Cada bloco traz a fonte e a data da coleta. Um comentário curto, opcional, só entra se passar pela conferência contra os números e os nomes da edição; sem ele, a edição sai só com os blocos.
- Agenda da edição: prévia na primeira segunda-feira entre os dias 2 e 8, às 9h, e envio às 14h. No modo padrão (`NEWSLETTER_ENVIO=manual`) a edição só sai se for aprovada no painel; em `automatico`, sai se não for vetada. A remessa vai em lotes (`NEWSLETTER_ENVIOS_POR_DIA`, padrão 30) e continua no dia seguinte sem repetir destinatário.
- Painel de administração em `/admin/`, com senha guardada em arquivo e passkey, sessão de 12 horas e bloqueio depois de erros seguidos de entrada. Mostra os inscritos, a edição do mês (prévia, aprovar, vetar, enviar) e o boletim avulso, com chave de pedido contra envio repetido.
- Proteções da inscrição: limite por endereço e por rede, por hora e por dia (`NEWSLETTER_REDE_DIARIO`, padrão 8, e `NEWSLETTER_TETO_DIARIO`, padrão 40), a mesma resposta para endereço novo e já inscrito, e endereço apagado a pedido sem resto no arquivo do banco.
- Privacidade: a política descreve o que a newsletter guarda, os prazos, o registro de entregas e as cópias de segurança do banco de inscritos, que ficam só na máquina do projeto por 14 dias. Os e-mails carregam a marca a partir do site, e o projeto não registra abertura nem clique.
- Os e-mails do projeto, da newsletter e do prêmio, passam a trazer a marca na faixa do topo, com o nome em texto para quem bloqueia imagem.
- Certificado do prêmio: a frase da nota passa a "O prêmio mede a atividade registrada nos dados abertos" e sai a linha de ausência de vínculo no fecho. O e-mail do prêmio acompanha. Os certificados da 57ª Legislatura são reemitidos com o texto novo, com códigos novos, antes do envio aos gabinetes; os códigos anteriores deixam de existir e nenhum tinha sido enviado.
- Operação: `operacao/edicao.sh` e os timers `observacamara-edicao-previa` e `observacamara-edicao-envio`, instalados com a versão. Sem a newsletter configurada, os dois só deixam uma linha no registro. A rotina semanal apaga pedidos de inscrição vencidos, e o comando `newsletter reabrir` devolve à fila uma remessa interrompida sem ninguém ter recebido.
- Pacote público de código: a montagem do texto da edição fica fora dele, como a arte do certificado. O pacote continua a calcular e a apurar.

Para voltar atrás: sem `NEWSLETTER_LIGADA` a inscrição não abre, e sem `ADMIN_SEGREDO_ARQUIVO` o painel não entra. Os timers da edição saem com `systemctl --user disable --now observacamara-edicao-previa.timer observacamara-edicao-envio.timer`. API e site voltam à versão anterior como nas outras versões; o banco de inscritos fica onde está e a versão anterior não o abre. Certificado reemitido não volta ao texto anterior.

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
