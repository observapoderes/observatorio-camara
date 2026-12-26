-- Rankings calculados e arquivo das legislaturas encerradas. É o banco que tem backup:
-- os números publicados não se refazem depois que a fonte muda.

CREATE TABLE IF NOT EXISTS rankings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  legislatura INTEGER NOT NULL,
  calculado_em TEXT NOT NULL,
  dados_ate TEXT NOT NULL,
  metodologia TEXT NOT NULL,
  fase TEXT NOT NULL,
  publica_nota INTEGER NOT NULL,
  meses_min_posicao INTEGER,
  total INTEGER NOT NULL,
  com_posicao INTEGER NOT NULL,
  -- SHA-256 do conteúdo sem a data do cálculo: dois cálculos com o mesmo dado têm o mesmo hash.
  sha256 TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rankings ON rankings(legislatura, calculado_em DESC);

CREATE TABLE IF NOT EXISTS ranking_linhas (
  ranking_id INTEGER NOT NULL REFERENCES rankings(id) ON DELETE CASCADE,
  deputado_id INTEGER NOT NULL,
  posicao INTEGER,
  nota REAL,
  -- Linha pública do ranking e detalhe do perfil, como a API os devolve (src/contrato.ts).
  linha TEXT NOT NULL,
  detalhe TEXT NOT NULL,
  PRIMARY KEY (ranking_id, deputado_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS legislaturas (
  numero INTEGER PRIMARY KEY,
  status TEXT NOT NULL CHECK (status IN ('fechando', 'encerrada')),
  -- Cálculos feitos depois do fim da legislatura: [{ dia, sha256 }].
  coletas TEXT NOT NULL DEFAULT '[]',
  ranking_id INTEGER REFERENCES rankings(id),
  ranking_sha256 TEXT,
  csv_sha256 TEXT,
  fechada_em TEXT,
  motivo TEXT
);

CREATE TABLE IF NOT EXISTS arquivos (
  legislatura INTEGER NOT NULL,
  chave TEXT NOT NULL,
  conteudo TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  gravado_em TEXT NOT NULL,
  PRIMARY KEY (legislatura, chave)
);

-- Prêmio da legislatura. A apuração (src/premio/edicoes.ts) fica inteira em JSON e não muda depois de aprovada.
-- Nas tabelas do prêmio a coluna grande vem por último, para a leitura de estado e datas não passar pelo JSON nem pelo PDF.
CREATE TABLE IF NOT EXISTS premio_edicoes (
  id TEXT PRIMARY KEY,
  legislatura INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('apurada', 'aprovada', 'divulgada')),
  -- SHA-256 das categorias e da população, sem a data da apuração.
  sha256 TEXT NOT NULL,
  apurada_em TEXT NOT NULL,
  aprovada_em TEXT,
  divulgada_em TEXT,
  apuracao TEXT NOT NULL,
  CHECK ((status = 'apurada') = (aprovada_em IS NULL)),
  CHECK ((status = 'divulgada') = (divulgada_em IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_premio_divulgada ON premio_edicoes(legislatura) WHERE status = 'divulgada';

-- Certificado emitido não se apaga nem se altera: o errado é revogado, com motivo público.
CREATE TABLE IF NOT EXISTS premio_certificados (
  codigo TEXT PRIMARY KEY,
  edicao_id TEXT NOT NULL REFERENCES premio_edicoes(id),
  categoria_id TEXT NOT NULL,
  deputado_id INTEGER NOT NULL,
  -- 1 no certificado da categoria; 2 e 3 só no Grande Prêmio. É o `premiado.lugar` de `dados`.
  lugar INTEGER NOT NULL DEFAULT 1 CHECK (lugar IN (1, 2, 3)),
  pdf_sha256 TEXT NOT NULL,
  emitido_em TEXT NOT NULL,
  revogado_em TEXT,
  motivo TEXT,
  -- Selo de integridade (src/premio/selo.ts); nulo em certificado emitido sem o segredo.
  selo TEXT,
  -- DadosCertificado (src/premio/tipos.ts): o que o PDF mostra.
  dados TEXT NOT NULL,
  pdf BLOB NOT NULL,
  CHECK ((revogado_em IS NULL) = (motivo IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_premio_certificado_valido ON premio_certificados(edicao_id, categoria_id, lugar) WHERE revogado_em IS NULL;

-- E-mails aos gabinetes. A linha entra como 'enviando' antes do pedido ao provedor e depois vira 'aceito' ou 'falhou'.
CREATE TABLE IF NOT EXISTS premio_envios (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  edicao_id TEXT NOT NULL REFERENCES premio_edicoes(id),
  deputado_id INTEGER NOT NULL,
  destinatario TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('prova', 'oficial')),
  -- 'vencedores' leva os certificados de primeiro lugar; 'podio', os de segundo e terceiro do Grande Prêmio.
  remessa TEXT NOT NULL DEFAULT 'vencedores' CHECK (remessa IN ('vencedores', 'podio')),
  status TEXT NOT NULL CHECK (status IN ('enviando', 'aceito', 'falhou')),
  provedor_id TEXT,
  erro TEXT,
  iniciado_em TEXT NOT NULL,
  concluido_em TEXT
);
-- Um envio oficial por edição, deputado e remessa. O 'enviando' também ocupa a vaga: envio sem resposta não se repete sem alguém conferir.
CREATE UNIQUE INDEX IF NOT EXISTS idx_premio_envio_oficial ON premio_envios(edicao_id, deputado_id, remessa) WHERE tipo = 'oficial' AND status IN ('enviando', 'aceito');
