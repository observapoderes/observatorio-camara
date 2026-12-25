-- Banco das fontes: cópia de trabalho dos dados abertos da Câmara.
-- Pode ser refeito do zero a partir da fonte; o que não se refaz (rankings e arquivo) fica em outro banco.
-- Não guarda CPF nem o motivo de ausência justificada (pode ser licença de saúde).

CREATE TABLE IF NOT EXISTS deputados (
  id INTEGER PRIMARY KEY,
  nome TEXT NOT NULL,
  nome_civil TEXT,
  sexo TEXT,
  partido TEXT,
  uf TEXT,
  url_foto TEXT,
  email TEXT,
  situacao TEXT,
  condicao TEXT,
  em_exercicio INTEGER NOT NULL DEFAULT 0,
  escolaridade TEXT,
  municipio_nascimento TEXT,
  uf_nascimento TEXT,
  gabinete TEXT,
  carteira INTEGER
);

-- Um registro por mudança de situação, como a Câmara publica.
CREATE TABLE IF NOT EXISTS historico (
  deputado_id INTEGER NOT NULL,
  data_hora TEXT NOT NULL,
  situacao TEXT,
  condicao TEXT,
  partido TEXT,
  descricao TEXT
);
CREATE INDEX IF NOT EXISTS idx_historico ON historico(deputado_id, data_hora);

CREATE TABLE IF NOT EXISTS proposicoes (
  id INTEGER PRIMARY KEY,
  arquivo_ano INTEGER NOT NULL,
  sigla TEXT NOT NULL,
  cod_tipo INTEGER,
  numero INTEGER,
  ano INTEGER,
  ementa TEXT,
  apresentacao TEXT,
  principal_id INTEGER,
  anterior_id INTEGER,
  posterior_id INTEGER,
  relator_id INTEGER,
  orgao TEXT,
  situacao_id INTEGER,
  situacao TEXT,
  tramitacao_id INTEGER,
  tramitacao TEXT,
  despacho TEXT,
  apreciacao TEXT,
  status_em TEXT
);
CREATE INDEX IF NOT EXISTS idx_prop_ano ON proposicoes(arquivo_ano);
CREATE INDEX IF NOT EXISTS idx_prop_principal ON proposicoes(principal_id);

CREATE TABLE IF NOT EXISTS autores (
  proposicao_id INTEGER NOT NULL,
  arquivo_ano INTEGER NOT NULL,
  deputado_id INTEGER,
  tipo_autor TEXT,
  nome TEXT,
  ordem INTEGER,
  proponente INTEGER
);
CREATE INDEX IF NOT EXISTS idx_autores_prop ON autores(proposicao_id);
CREATE INDEX IF NOT EXISTS idx_autores_dep ON autores(deputado_id);
CREATE INDEX IF NOT EXISTS idx_autores_ano ON autores(arquivo_ano);

CREATE TABLE IF NOT EXISTS temas (
  proposicao_id INTEGER NOT NULL,
  arquivo_ano INTEGER NOT NULL,
  tema TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_temas_prop ON temas(proposicao_id);
CREATE INDEX IF NOT EXISTS idx_temas_ano ON temas(arquivo_ano);

CREATE TABLE IF NOT EXISTS votacoes (
  id TEXT PRIMARY KEY,
  arquivo_ano INTEGER NOT NULL,
  data TEXT NOT NULL,
  data_hora TEXT,
  orgao_id INTEGER,
  orgao TEXT,
  evento_id INTEGER,
  aprovacao INTEGER,
  sim INTEGER,
  nao INTEGER,
  outros INTEGER,
  descricao TEXT,
  -- Última proposição apresentada antes da votação: no voto de parecer, é o próprio parecer.
  apresentada_id INTEGER,
  apresentada TEXT
);
CREATE INDEX IF NOT EXISTS idx_votacoes_data ON votacoes(data);
CREATE INDEX IF NOT EXISTS idx_votacoes_ano ON votacoes(arquivo_ano);

CREATE TABLE IF NOT EXISTS votos (
  votacao_id TEXT NOT NULL,
  arquivo_ano INTEGER NOT NULL,
  deputado_id INTEGER NOT NULL,
  voto TEXT,
  partido TEXT
);
CREATE INDEX IF NOT EXISTS idx_votos_dep ON votos(deputado_id, votacao_id);
CREATE INDEX IF NOT EXISTS idx_votos_votacao ON votos(votacao_id);
CREATE INDEX IF NOT EXISTS idx_votos_ano ON votos(arquivo_ano);

-- papel: 'objeto' (votada diretamente) ou 'afetada' (proposição atingida pelo resultado).
CREATE TABLE IF NOT EXISTS votacao_proposicoes (
  votacao_id TEXT NOT NULL,
  arquivo_ano INTEGER NOT NULL,
  proposicao_id INTEGER NOT NULL,
  papel TEXT NOT NULL,
  titulo TEXT,
  ementa TEXT
);
CREATE INDEX IF NOT EXISTS idx_vp_votacao ON votacao_proposicoes(votacao_id);
CREATE INDEX IF NOT EXISTS idx_vp_prop ON votacao_proposicoes(proposicao_id);
CREATE INDEX IF NOT EXISTS idx_vp_ano ON votacao_proposicoes(arquivo_ano);

CREATE TABLE IF NOT EXISTS orientacoes (
  votacao_id TEXT NOT NULL,
  arquivo_ano INTEGER NOT NULL,
  bancada TEXT NOT NULL,
  orientacao TEXT
);
CREATE INDEX IF NOT EXISTS idx_orientacoes ON orientacoes(votacao_id);
CREATE INDEX IF NOT EXISTS idx_orientacoes_ano ON orientacoes(arquivo_ano);

CREATE TABLE IF NOT EXISTS eventos (
  id INTEGER PRIMARY KEY,
  arquivo_ano INTEGER NOT NULL,
  inicio TEXT NOT NULL,
  fim TEXT,
  situacao TEXT,
  tipo TEXT,
  descricao TEXT
);
CREATE INDEX IF NOT EXISTS idx_eventos_inicio ON eventos(inicio);
CREATE INDEX IF NOT EXISTS idx_eventos_ano ON eventos(arquivo_ano);

CREATE TABLE IF NOT EXISTS evento_orgaos (
  evento_id INTEGER NOT NULL,
  arquivo_ano INTEGER NOT NULL,
  orgao_id INTEGER NOT NULL,
  orgao TEXT
);
CREATE INDEX IF NOT EXISTS idx_evento_orgaos ON evento_orgaos(evento_id);
CREATE INDEX IF NOT EXISTS idx_evento_orgaos_ano ON evento_orgaos(arquivo_ano);

CREATE TABLE IF NOT EXISTS presencas (
  evento_id INTEGER NOT NULL,
  arquivo_ano INTEGER NOT NULL,
  deputado_id INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_presencas_dep ON presencas(deputado_id, evento_id);
CREATE INDEX IF NOT EXISTS idx_presencas_evento ON presencas(evento_id);
CREATE INDEX IF NOT EXISTS idx_presencas_ano ON presencas(arquivo_ano);

-- Plenário, dia a dia: 'presenca', 'ausencia' ou 'justificada'. O motivo não é guardado.
CREATE TABLE IF NOT EXISTS presenca_plenario (
  data TEXT NOT NULL,
  carteira INTEGER NOT NULL,
  nome TEXT,
  uf TEXT,
  frequencia TEXT NOT NULL,
  deputado_id INTEGER,
  PRIMARY KEY (data, carteira)
);
CREATE INDEX IF NOT EXISTS idx_presenca_plenario_dep ON presenca_plenario(deputado_id, data);

CREATE TABLE IF NOT EXISTS orgaos (
  id INTEGER PRIMARY KEY,
  sigla TEXT,
  nome TEXT,
  cod_tipo INTEGER,
  tipo TEXT
);

CREATE TABLE IF NOT EXISTS membros (
  orgao_id INTEGER NOT NULL,
  orgao TEXT,
  orgao_nome TEXT,
  deputado_id INTEGER NOT NULL,
  cargo TEXT,
  inicio TEXT,
  fim TEXT
);
CREATE INDEX IF NOT EXISTS idx_membros_dep ON membros(deputado_id);
CREATE INDEX IF NOT EXISTS idx_membros_orgao ON membros(orgao_id);

CREATE TABLE IF NOT EXISTS discursos (
  deputado_id INTEGER NOT NULL,
  data_hora TEXT NOT NULL,
  tipo TEXT,
  fase TEXT,
  sumario TEXT,
  url_texto TEXT
);
CREATE INDEX IF NOT EXISTS idx_discursos ON discursos(deputado_id, data_hora);

-- Valores em reais. O gasto é o líquido da fonte com o sinal do documento (VALOR_PAGO em calculo/brutos.ts). CPF de fornecedor é descartado.
CREATE TABLE IF NOT EXISTS despesas (
  deputado_id INTEGER NOT NULL,
  ano INTEGER NOT NULL,
  mes INTEGER NOT NULL,
  tipo TEXT NOT NULL,
  data TEXT,
  fornecedor TEXT,
  cnpj TEXT,
  documento REAL NOT NULL,
  glosa REAL NOT NULL,
  liquido_fonte REAL,
  url TEXT
);
CREATE INDEX IF NOT EXISTS idx_despesas ON despesas(deputado_id, ano, mes);

-- Matérias relatadas que foram apresentadas antes da legislatura e não estão no arquivo em lote.
CREATE TABLE IF NOT EXISTS principais (
  id INTEGER PRIMARY KEY,
  sigla TEXT NOT NULL,
  cod_tipo INTEGER,
  numero INTEGER,
  ano INTEGER,
  ementa TEXT,
  apresentacao TEXT
);

-- Calculado a cada ranking a partir de proposicoes e votacoes: maior etapa alcançada e a prova dela.
CREATE TABLE IF NOT EXISTS andamentos (
  proposicao_id INTEGER PRIMARY KEY,
  etapa INTEGER NOT NULL,
  evidencia_data TEXT,
  evidencia TEXT
);

-- Primeira vez em que a situação oficial provou cada etapa. É a única tabela que a coleta não refaz: a fonte só publica
-- a última situação, e a prova some dela quando vem outro andamento.
CREATE TABLE IF NOT EXISTS situacoes_vistas (
  proposicao_id INTEGER NOT NULL,
  etapa INTEGER NOT NULL,
  status_em TEXT NOT NULL,
  descricao TEXT NOT NULL,
  PRIMARY KEY (proposicao_id, etapa)
);

-- Eventos datados da tramitação oficial (/proposicoes/{id}/tramitacoes), só das propostas em que a apuração com corte
-- anterior ao dia do cálculo precisa deles (calculo/etapas.ts). Fica vazia no banco do site. O campo de situação dessa
-- lista não é histórico (repete a situação atual por órgão) e não é guardado.
CREATE TABLE IF NOT EXISTS tramitacoes (
  proposicao_id INTEGER NOT NULL,
  sequencia INTEGER NOT NULL,
  data_hora TEXT NOT NULL,
  orgao TEXT,
  tipo_id INTEGER,
  tipo TEXT
);
CREATE INDEX IF NOT EXISTS idx_tramitacoes ON tramitacoes(proposicao_id, data_hora);

-- O que foi coletado, quando, e o que a fonte disse sobre a versão.
CREATE TABLE IF NOT EXISTS coletas (
  fonte TEXT NOT NULL,
  chave TEXT NOT NULL,
  url TEXT,
  coletado_em TEXT NOT NULL,
  modificado_em TEXT,
  linhas INTEGER NOT NULL,
  PRIMARY KEY (fonte, chave)
);
