/** Banco de fontes fictício, pequeno o bastante para conferir de cabeça. Nomes e números inventados. */
import { abrirFontes, registrarColeta, type BancoFontes } from '../src/fontes/banco'
import { FONTES_EXIGIDAS } from '../src/rankings/calcular'

export interface Ficticio { id: number; nome: string; partido: string; uf: string; de?: string; ate?: string }

/** `n` deputados, cada um com o seu volume de tudo: o de número i apresenta i projetos, falta a i sessões e assim por diante. */
export function bancoFicticio(n = 12, o: { inicio?: string; ano?: number } = {}): BancoFontes {
  const inicio = o.inicio ?? '2023-02-01'
  const ano = o.ano ?? 2023
  const db = abrirFontes(':memory:')
  const dia = (k: number) => new Date(Date.parse(`${ano}-03-01T12:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10)
  const run = (sql: string, ...a: unknown[]) => db.prepare(sql).run(...a)
  db.transaction(() => {
    for (let i = 1; i <= n; i++) {
      run(`INSERT INTO deputados (id, nome, nome_civil, partido, uf, condicao, em_exercicio, email) VALUES (?, ?, ?, ?, ?, 'Titular', 1, ?)`, i, `Deputado ${String(i).padStart(2, '0')}`, `Nome Civil ${i}`, `P${i % 3}`, i % 2 ? 'SP' : 'AC', `dep${i}@exemplo.test`)
      run(`INSERT INTO historico (deputado_id, data_hora, situacao, condicao, partido, descricao) VALUES (?, ?, 'Exercício', 'Titular', ?, 'Entrada')`, i, `${inicio}T00:00`, `P${i % 3}`)
      for (let k = 0; k < i; k++) {
        const id = i * 1000 + k
        run(`INSERT INTO proposicoes (id, arquivo_ano, sigla, cod_tipo, numero, ano, ementa, apresentacao, situacao_id, situacao, status_em) VALUES (?, ?, 'PL', 139, ?, ?, ?, ?, ?, ?, ?)`,
          id, ano, id, ano, `Projeto ${id}`, `${dia(k)}T10:00`, k === 0 ? 1140 : null, k === 0 ? 'Transformado em Norma Jurídica' : 'Aguardando Parecer', `${dia(k + 1)}T10:00`)
        run(`INSERT INTO autores (proposicao_id, arquivo_ano, deputado_id, tipo_autor, nome, ordem, proponente) VALUES (?, ?, ?, 'Deputado(a)', ?, 1, 1)`, id, ano, i, `Deputado ${i}`)
        run(`INSERT INTO proposicoes (id, arquivo_ano, sigla, cod_tipo, numero, ano, ementa, apresentacao) VALUES (?, ?, 'RIC', 148, ?, ?, 'Pede informação', ?)`, 100_000 + id, ano, id, ano, `${dia(k)}T11:00`)
        run(`INSERT INTO autores (proposicao_id, arquivo_ano, deputado_id, ordem, proponente) VALUES (?, ?, ?, 1, 1)`, 100_000 + id, ano, i)
      }
      // Um parecer sobre matéria do lote e outro sobre matéria antiga; o terceiro, sobre requerimento, não conta.
      for (const [k, principal] of [[0, 1000], [1, 77], [2, 101_000]] as const) {
        if (k === 1 && i % 2 === 0) continue // só os ímpares relatam a matéria antiga
        const id = 500_000 + i * 10 + k
        run(`INSERT INTO proposicoes (id, arquivo_ano, sigla, ementa, apresentacao, principal_id) VALUES (?, ?, 'PRL', 'Parecer', ?, ?)`, id, ano, `${dia(3 + k)}T09:00`, principal)
        run(`INSERT INTO autores (proposicao_id, arquivo_ano, deputado_id, ordem, proponente) VALUES (?, ?, ?, 1, 1)`, id, ano, i)
      }
      for (let k = 0; k < 20; k++) {
        const f = k < i ? (k === 0 ? 'justificada' : 'ausencia') : 'presenca'
        run(`INSERT INTO presenca_plenario (data, carteira, nome, uf, frequencia, deputado_id) VALUES (?, ?, ?, 'SP', ?, ?)`, dia(k), i, `Deputado ${i}`, f, i)
        if (f === 'presenca') run(`INSERT INTO votos (votacao_id, arquivo_ano, deputado_id, voto, partido) VALUES (?, ?, ?, ?, 'P')`, `v-${k}`, ano, i, k === 19 ? 'Artigo 17' : k === 18 ? '' : 'Sim')
      }
      for (let m = 3; m <= 6; m++) {
        run(`INSERT INTO despesas (deputado_id, ano, mes, tipo, data, fornecedor, cnpj, documento, glosa, url) VALUES (?, ?, ?, 'PASSAGEM AÉREA - SIGEPA', ?, 'Companhia Fictícia', '00000000000191', ?, 10, 'https://www.camara.leg.br/nota.pdf')`, i, ano, m, `${ano}-0${m}-10`, i * 1000)
      }
      run(`INSERT INTO discursos (deputado_id, data_hora, tipo, fase, sumario, url_texto) VALUES (?, ?, 'BREVES COMUNICAÇÕES', 'Expediente', 'Resumo', 'https://exemplo.test/fora-da-camara')`, i, `${dia(2)}T15:00`)
      run(`INSERT INTO membros (orgao_id, orgao, orgao_nome, deputado_id, cargo, inicio) VALUES (900, 'CFIC', 'Comissão Fictícia', ?, ?, ?)`, i, i === 1 ? 'Presidente' : 'Titular', `${inicio}T00:00`)
      for (let k = 0; k < 6; k++) if (k >= i % 6) run(`INSERT INTO presencas (evento_id, arquivo_ano, deputado_id) VALUES (?, ?, ?)`, 700 + k, ano, i)
    }
    run(`INSERT INTO principais (id, sigla, cod_tipo, numero, ano, ementa) VALUES (77, 'PL', 139, 77, 2019, 'Projeto antigo')`)
    run(`INSERT INTO orgaos (id, sigla, nome, tipo) VALUES (900, 'CFIC', 'Comissão Fictícia', 'Comissão Permanente')`)
    for (let k = 0; k < 6; k++) {
      run(`INSERT INTO eventos (id, arquivo_ano, inicio, situacao, tipo) VALUES (?, ?, ?, 'Encerrada', 'Reunião Deliberativa')`, 700 + k, ano, `${dia(25 + k)}T10:00`)
      run(`INSERT INTO evento_orgaos (evento_id, arquivo_ano, orgao_id) VALUES (?, ?, 900)`, 700 + k, ano)
      run(`INSERT INTO presencas (evento_id, arquivo_ano, deputado_id) VALUES (?, ?, 9999)`, 700 + k, ano)
    }
    for (let k = 0; k < 20; k++) {
      run(`INSERT INTO votacoes (id, arquivo_ano, data, data_hora, orgao_id, orgao, evento_id, aprovacao, descricao) VALUES (?, ?, ?, ?, 180, 'PLEN', 55, 1, 'Votação fictícia')`, `v-${k}`, ano, dia(k), `${dia(k)}T18:00`)
      run(`INSERT INTO votacao_proposicoes (votacao_id, arquivo_ano, proposicao_id, papel) VALUES (?, ?, 1000, 'objeto')`, `v-${k}`, ano)
    }
    for (let i = 1; i <= n; i++) {
      registrarColeta(db, { fonte: 'discursos', chave: String(i), linhas: 1 })
      for (let a = ano; a <= ano + 4; a++) registrarColeta(db, { fonte: 'despesas', chave: `${i}:${a}`, linhas: a === ano ? 4 : 0 })
    }
    for (const fonte of FONTES_EXIGIDAS) registrarColeta(db, { fonte, chave: 'teste', url: 'https://exemplo.test', linhas: 1 })
  })()
  return db
}
