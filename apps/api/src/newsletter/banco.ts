/**
 * Banco da newsletter: inscritos, edições e eventos de limite. É um arquivo próprio, separado do banco de rankings:
 * aqui há dado pessoal (o endereço de e-mail), e o de rankings é dado público, com outra regra de cópia.
 * Nenhuma tabela guarda IP nem navegador de quem se inscreve.
 */
import Database from 'better-sqlite3'
import { chmodSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

export type BancoNewsletter = Database.Database

export type SituacaoInscrito = 'pendente' | 'ativo' | 'cancelado'
/**
 * previa     gerada, à espera do envio
 * enviando   envio em curso (trava contra envio em dobro)
 * enviada    saiu para os inscritos
 * vetada     vetada pelo link do e-mail de prévia; não sai no envio automático
 * descartada prévia antiga, sem envio
 */
export type SituacaoEdicao = 'previa' | 'enviando' | 'enviada' | 'vetada' | 'descartada'

/** Uma entrada por versão do esquema. Nunca edite uma entrada já publicada: acrescente outra. */
const MIGRACOES: readonly string[] = [
  `
CREATE TABLE inscritos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pendente' CHECK (status IN ('pendente', 'ativo', 'cancelado')),
  -- Pendente: o token do link de confirmação. Depois de confirmada: o do link de cancelamento.
  token TEXT NOT NULL UNIQUE,
  criado_em TEXT NOT NULL,
  confirmado_em TEXT,
  cancelado_em TEXT,
  confirmacao_enviada_em TEXT
);
CREATE INDEX idx_inscritos_status ON inscritos(status);

CREATE TABLE edicoes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  -- O mês de que a edição trata, AAAA-MM: uma edição por mês.
  edicao TEXT NOT NULL UNIQUE,
  assunto TEXT NOT NULL,
  preheader TEXT,
  html TEXT NOT NULL,
  markdown TEXT NOT NULL,
  tokens_entrada INTEGER,
  tokens_saida INTEGER,
  modelo TEXT,
  status TEXT NOT NULL DEFAULT 'previa' CHECK (status IN ('previa', 'enviando', 'enviada', 'vetada', 'descartada')),
  enviados INTEGER NOT NULL DEFAULT 0,
  falhas INTEGER NOT NULL DEFAULT 0,
  gerada_em TEXT NOT NULL,
  previa_enviada_em TEXT,
  enviada_em TEXT,
  vetada_em TEXT
);
CREATE INDEX idx_edicoes_status ON edicoes(status);

-- O balde é um pseudônimo (HMAC) da rede ou do e-mail, nunca o valor. "em" é o instante em milissegundos.
CREATE TABLE limite_eventos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  balde TEXT NOT NULL,
  em INTEGER NOT NULL
);
CREATE INDEX idx_limite_balde_em ON limite_eventos(balde, em);
CREATE INDEX idx_limite_em ON limite_eventos(em);
`,
  // 2: painel de administração (passkeys, sessões só com o resumo do token, desafios de uso único; datas em milissegundos),
  // boletins escritos no painel e o resultado de cada envio por inscrito.
  `
CREATE TABLE admin_passkeys (
  id TEXT PRIMARY KEY,
  chave_publica TEXT NOT NULL,
  contador INTEGER NOT NULL DEFAULT 0,
  transportes TEXT NOT NULL DEFAULT '[]',
  sincronizavel INTEGER NOT NULL DEFAULT 0,
  sincronizada INTEGER NOT NULL DEFAULT 0,
  apelido TEXT NOT NULL,
  criada_em INTEGER NOT NULL,
  usada_em INTEGER
);
CREATE TABLE admin_sessoes (
  token_hash TEXT PRIMARY KEY,
  passkey_id TEXT,
  criada_em INTEGER NOT NULL,
  vence_em INTEGER NOT NULL
);
CREATE INDEX idx_admin_sessoes_vence ON admin_sessoes(vence_em);
CREATE TABLE admin_desafios (
  id_hash TEXT PRIMARY KEY,
  tipo TEXT NOT NULL,
  vinculo TEXT NOT NULL DEFAULT '',
  desafio TEXT NOT NULL,
  vence_em INTEGER NOT NULL
);
CREATE INDEX idx_admin_desafios_vence ON admin_desafios(vence_em);
CREATE TABLE boletins (
  id INTEGER PRIMARY KEY,
  assunto TEXT NOT NULL,
  texto TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'enviando' CHECK (status IN ('enviando', 'enviado')),
  enviados INTEGER NOT NULL DEFAULT 0,
  falhas INTEGER NOT NULL DEFAULT 0,
  criado_em TEXT NOT NULL,
  enviado_em TEXT
);
CREATE TABLE entregas (
  remessa TEXT NOT NULL,
  inscrito_id INTEGER NOT NULL,
  situacao TEXT NOT NULL CHECK (situacao IN ('enviado', 'falha')),
  tentativas INTEGER NOT NULL DEFAULT 1,
  em TEXT NOT NULL,
  PRIMARY KEY (remessa, inscrito_id)
) WITHOUT ROWID;
CREATE INDEX idx_entregas_inscrito ON entregas(inscrito_id);
`,
  // Edição mensal: o caminho que escreveu o texto, o que foi recusado antes dele e a aprovação do modo manual.
  `
ALTER TABLE edicoes ADD COLUMN caminho TEXT;
ALTER TABLE edicoes ADD COLUMN observacao TEXT;
ALTER TABLE edicoes ADD COLUMN aprovada_em TEXT;
`,
  // 4: entrega sem certeza ("incerta": o provedor não respondeu com certeza, e ela não é tentada de novo sozinha) e a
  // chave de pedido do boletim, que impede o mesmo pedido de criar e enviar dois.
  `
CREATE TABLE entregas_nova (
  remessa TEXT NOT NULL,
  inscrito_id INTEGER NOT NULL,
  situacao TEXT NOT NULL CHECK (situacao IN ('enviado', 'falha', 'incerta')),
  tentativas INTEGER NOT NULL DEFAULT 1,
  em TEXT NOT NULL,
  PRIMARY KEY (remessa, inscrito_id)
) WITHOUT ROWID;
INSERT INTO entregas_nova (remessa, inscrito_id, situacao, tentativas, em) SELECT remessa, inscrito_id, situacao, tentativas, em FROM entregas;
DROP TABLE entregas;
ALTER TABLE entregas_nova RENAME TO entregas;
CREATE INDEX idx_entregas_inscrito ON entregas(inscrito_id);
ALTER TABLE boletins ADD COLUMN chave TEXT;
CREATE UNIQUE INDEX idx_boletins_chave ON boletins(chave) WHERE chave IS NOT NULL;
`,
  // 5: trava do envio. O painel e o comando agendado são processos diferentes, e só um deles manda lote por vez.
  `
CREATE TABLE travas (
  nome TEXT PRIMARY KEY,
  dono TEXT NOT NULL,
  vence_em INTEGER NOT NULL
) WITHOUT ROWID;
`,
  // 6: instante do primeiro fecho de cada remessa. Reaberta, ela não alcança quem confirmou a inscrição depois dele.
  `
ALTER TABLE edicoes ADD COLUMN primeiro_fecho_em TEXT;
ALTER TABLE boletins ADD COLUMN primeiro_fecho_em TEXT;
UPDATE edicoes SET primeiro_fecho_em = enviada_em WHERE enviada_em IS NOT NULL;
UPDATE boletins SET primeiro_fecho_em = enviado_em WHERE enviado_em IS NOT NULL;
`,
]

/** Leva o banco até a última versão do esquema. Rodar de novo não muda nada. */
function migrar(db: BancoNewsletter): void {
  db.transaction(() => {
    const versao = db.pragma('user_version', { simple: true }) as number
    for (let v = versao; v < MIGRACOES.length; v++) db.exec(MIGRACOES[v]!)
    if (versao < MIGRACOES.length) db.pragma(`user_version = ${MIGRACOES.length}`)
  }).immediate()
}

/** Abre e completa o esquema. Vale para a API e para os comandos. */
export function abrirNewsletter(caminho: string, opcoes: { somenteLeitura?: boolean } = {}): BancoNewsletter {
  if (opcoes.somenteLeitura) {
    const db = new Database(caminho, { readonly: true, fileMustExist: true })
    db.pragma('busy_timeout = 5000')
    return db
  }
  const emArquivo = caminho !== ':memory:'
  if (emArquivo) mkdirSync(dirname(caminho), { recursive: true })
  const db = new Database(caminho)
  // Só o dono lê o arquivo. Vem antes do WAL, que nasce com a permissão que o banco tiver nessa hora.
  if (emArquivo) chmodSync(caminho, 0o600)
  db.pragma('journal_mode = WAL')
  db.pragma('synchronous = NORMAL')
  db.pragma('busy_timeout = 10000')
  // O que é apagado é sobrescrito no arquivo, e não só marcado como livre: endereço excluído não fica legível nos bytes.
  db.pragma('secure_delete = ON')
  migrar(db)
  return db
}

/** Quanto o checkpoint espera por outra conexão antes de desistir. */
const ESPERA_DO_CHECKPOINT_MS = 250

/**
 * Depois de apagar dado pessoal: leva o arquivo de escrita adiantada (WAL) para o banco e o zera. O banco já
 * sobrescreve o que foi apagado; sem este passo, o endereço continuaria legível no WAL até o checkpoint seguinte.
 * Com outra conexão lendo, o checkpoint fica parcial e o próximo o completa.
 */
export function semRastro(db: BancoNewsletter): boolean {
  // Com outra conexão lendo (uma cópia, um comando), o checkpoint não termina: ele desiste logo, para não prender o
  // pedido pela espera normal do banco, e a limpeza diária o repete. Devolve se o arquivo ficou limpo.
  const espera = db.pragma('busy_timeout', { simple: true }) as number
  try {
    db.pragma(`busy_timeout = ${ESPERA_DO_CHECKPOINT_MS}`)
    const [r] = db.pragma('wal_checkpoint(TRUNCATE)') as { busy: number }[]
    return r?.busy === 0
  } catch {
    return false
  } finally {
    db.pragma(`busy_timeout = ${espera}`)
  }
}

/** Instante em texto, no formato que o banco guarda e compara em ordem alfabética. */
export const instante = (ms: number): string => new Date(ms).toISOString()
