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
