'use client'

import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { P, Secao } from '@/components/texto'
import { Botao, Campo, RotuloDeEnvio, Tabela } from '@/components/ui'
import { aprovadaSemSair, type Boletim, chaveGuardadaDoBoletim, conferenciaDaRemessa, type Edicao, type EdicaoComCorpo, fraseDoLote, fraseDoTeto, guardaDaAba, type Inscrito, type ListaDeInscritos, type Lote, paginas, plural, quando, type Resumo, type SemCerteza, SITUACAO_DO_INSCRITO, situacaoDaEdicao, situacaoDoBoletim, soltarChaveDoBoletim, textoDaEdicao } from '@/lib/admin'
import { Confirmar, Painel, Retorno, type Recado, type Sessao } from './Painel'

/**
 * Painel da newsletter: números, inscritos (com a exclusão a pedido), edições guardadas (prévia, veto e envio) e o
 * boletim escrito à mão. O boletim é texto simples: quem monta o HTML é a API. As prévias abrem em quadro isolado
 * (`sandbox` vazio): nada do que está nelas roda script nem alcança o painel.
 */
export default function TelaNewsletter() {
  return (
    <Painel titulo="Newsletter" atual="newsletter">
      {(sessao) => <Conteudo sessao={sessao} />}
    </Painel>
  )
}

type Parte = 'numeros' | 'inscritos' | 'edicoes' | 'boletim'
const SEM_RECADO: Record<Parte, Recado | null> = { numeros: null, inscritos: null, edicoes: null, boletim: null }
const erroDe = (r: { erro: string }): Recado => ({ tipo: 'erro', texto: r.erro })
const QUADRO = { height: 640 } as const

/** Entregas que o provedor não confirmou: quem são, e como registrar no servidor o que foi conferido. */
function AConferir({ remessa, onde, total, itens, fechada }: { remessa: string; onde: string; total: number; itens: SemCerteza[]; fechada: boolean }) {
  return (
    <div className="mt-3">
      <p role="alert" className="campo-erro">
        Precisa de conferência: {plural(total, 'entrega ficou', 'entregas ficaram')} sem certeza {onde}
        {fechada ? '. O envio foi fechado mesmo assim, antes de a conferência ser exigida.' : ', e o envio não é dado como concluído enquanto isso.'} Confira cada
        endereço no provedor e registre o resultado no servidor: <code>newsletter resolver {remessa} &lt;número do inscrito&gt; enviado|falha</code>.
      </p>
      <ul className="apoio mt-1 text-tinta-2">
        {itens.map((i) => (
          <li key={i.inscrito}>
            Inscrito {i.inscrito}: {i.email}
          </li>
        ))}
      </ul>
    </div>
  )
}

function Conteudo({ sessao }: { sessao: Sessao }) {
  const { chamar } = sessao
  const [resumo, setResumo] = useState<Resumo | null>(null)
  const [lista, setLista] = useState<ListaDeInscritos | null>(null)
  const [busca, setBusca] = useState('')
  const [termo, setTermo] = useState('')
  const [edicoes, setEdicoes] = useState<Edicao[] | null>(null)
  const [previa, setPrevia] = useState<EdicaoComCorpo | null>(null)
  const [boletins, setBoletins] = useState<Boletim[] | null>(null)
  const [assunto, setAssunto] = useState('')
  const [texto, setTexto] = useState('')
  const [para, setPara] = useState('')
  const [previaDoBoletim, setPreviaDoBoletim] = useState('')
  const [ocupado, setOcupado] = useState('')
  const [aberto, setAberto] = useState('')
  const [recados, setRecados] = useState(SEM_RECADO)

  const dizer = useCallback((onde: Parte, recado: Recado | null) => setRecados((r) => ({ ...r, [onde]: recado })), [])

  const lerResumo = useCallback(async () => {
    const r = await chamar<Resumo>('/newsletter/resumo')
    if (r.ok) setResumo(r.dados)
    else dizer('numeros', erroDe(r))
  }, [chamar, dizer])

  const lerInscritos = useCallback(async (pagina: number, filtro: string) => {
    const r = await chamar<ListaDeInscritos>(`/newsletter/inscritos?pagina=${pagina}&busca=${encodeURIComponent(filtro)}`)
    if (r.ok) setLista(r.dados)
    else dizer('inscritos', erroDe(r))
  }, [chamar, dizer])

  const lerEdicoes = useCallback(async () => {
    const r = await chamar<{ edicoes: Edicao[] }>('/newsletter/edicoes')
    if (r.ok) setEdicoes(r.dados.edicoes)
    else dizer('edicoes', erroDe(r))
  }, [chamar, dizer])

  const lerBoletins = useCallback(async () => {
    const r = await chamar<{ boletins: Boletim[] }>('/newsletter/boletins')
    if (r.ok) setBoletins(r.dados.boletins)
    else dizer('boletim', erroDe(r))
  }, [chamar, dizer])

  useEffect(() => {
    void lerResumo()
    void lerInscritos(1, '')
    void lerEdicoes()
    void lerBoletins()
  }, [lerResumo, lerInscritos, lerEdicoes, lerBoletins])

  /**
   * Uma ação por vez. A trava é uma referência, não o estado da tela: dois cliques no mesmo instante leem o mesmo
   * estado, e só a referência barra o segundo. O recado da ação fica na parte da tela em que ela está.
   */
  const emCurso = useRef(false)
  const agir = async (chave: string, onde: Parte, fazer: () => Promise<Recado | null>) => {
    if (emCurso.current) return
    emCurso.current = true
    setOcupado(chave)
    dizer(onde, null)
    try {
      const recado = await fazer()
      if (recado) dizer(onde, recado)
    } finally {
      emCurso.current = false
      setOcupado('')
      setAberto('')
    }
  }

  const buscar = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    setTermo(busca.trim())
    dizer('inscritos', null)
    void lerInscritos(1, busca.trim())
  }

  const excluir = (i: Inscrito) => agir(`excluir:${i.id}`, 'inscritos', async () => {
    const r = await chamar(`/newsletter/inscritos/${i.id}`, { metodo: 'DELETE' })
    if (!r.ok) return erroDe(r)
    await Promise.all([lerInscritos(lista?.pagina ?? 1, termo), lerResumo()])
    return { tipo: 'ok', texto: `O registro de ${i.email} foi apagado.` }
  })

  const verEdicao = (e: Edicao) => agir(`previa:${e.edicao}`, 'edicoes', async () => {
    const r = await chamar<EdicaoComCorpo>(`/newsletter/edicoes/${e.edicao}`)
    if (!r.ok) return erroDe(r)
    setPrevia(r.dados)
    return null
  })

  const vetar = (e: Edicao) => agir(`vetar:${e.edicao}`, 'edicoes', async () => {
    const r = await chamar(`/newsletter/edicoes/${e.edicao}/vetar`, { corpo: {} })
    if (!r.ok) return erroDe(r)
    await lerEdicoes()
    return { tipo: 'ok', texto: `A edição ${e.edicao} foi vetada e não será enviada.` }
  })

  const aprovar = (e: Edicao) => agir(`aprovar:${e.edicao}`, 'edicoes', async () => {
    const r = await chamar(`/newsletter/edicoes/${e.edicao}/aprovar`, { corpo: { confirmar: e.edicao } })
    if (!r.ok) return erroDe(r)
    await lerEdicoes()
    return { tipo: 'ok', texto: `A edição ${e.edicao} foi aprovada e sai no envio das 14h, horário de Brasília.` }
  })

  const enviarEdicao = (e: Edicao) => agir(`enviar:${e.edicao}`, 'edicoes', async () => {
    const r = await chamar<Lote>(`/newsletter/edicoes/${e.edicao}/enviar`, { corpo: { confirmar: e.edicao } })
    await Promise.all([lerEdicoes(), lerResumo()])
    return r.ok ? { tipo: 'ok', texto: `Edição ${e.edicao}: ${fraseDoLote(r.dados)}` } : erroDe(r)
  })

  const verBoletim = () => agir('boletim:previa', 'boletim', async () => {
    const r = await chamar<{ html: string }>('/newsletter/boletins/previa', { corpo: { assunto, texto } })
    if (!r.ok) return erroDe(r)
    setPreviaDoBoletim(r.dados.html)
    return null
  })

  const testarBoletim = () => agir('boletim:teste', 'boletim', async () => {
    const r = await chamar('/newsletter/boletins/teste', { corpo: { assunto, texto, para } })
    await lerResumo()
    return r.ok ? { tipo: 'ok', texto: `Teste enviado para ${para.trim()}.` } : erroDe(r)
  })

  /**
   * Chave do pedido de envio do boletim. Fica a mesma enquanto o assunto e o texto não mudam: repetir o pedido (clique
   * dobrado, nova tentativa depois de uma falha de rede) não cria outro boletim, e a API responde que ele já existia.
   * Até o pedido terminar ela fica também na sessão da aba, para valer depois de recarregar a página.
   */
  const chaveDoBoletim = useRef('')
  useEffect(() => {
    chaveDoBoletim.current = ''
  }, [assunto, texto])

  const enviarBoletim = () => agir('boletim:enviar', 'boletim', async () => {
    chaveDoBoletim.current ||= chaveGuardadaDoBoletim(guardaDaAba(), assunto, texto, () => crypto.randomUUID())
    const r = await chamar<Lote>('/newsletter/boletins', { corpo: { assunto, texto, confirmar: true, chave: chaveDoBoletim.current } })
    // Com resposta da API sobre o boletim (criado, já existente ou chave recusada), o pedido terminou. Sem resposta, a chave fica para a nova tentativa.
    const chaveRecusada = !r.ok && r.motivo === 'chave-usada'
    if (r.ok || chaveRecusada) soltarChaveDoBoletim(guardaDaAba())
    if (chaveRecusada) chaveDoBoletim.current = ''
    await Promise.all([lerBoletins(), lerResumo()])
    return r.ok ? { tipo: 'ok', texto: fraseDoLote(r.dados) } : erroDe(r)
  })

  const continuarBoletim = (b: Boletim) => agir(`boletim:${b.id}`, 'boletim', async () => {
    const r = await chamar<Lote>(`/newsletter/boletins/${b.id}/enviar`, { metodo: 'POST' })
    await Promise.all([lerBoletins(), lerResumo()])
    return r.ok ? { tipo: 'ok', texto: fraseDoLote(r.dados) } : erroDe(r)
  })

  const total = lista ? paginas(lista.total, lista.porPagina) : 1
  const ativos = resumo?.ativos ?? 0
  const teto = resumo ? fraseDoTeto(resumo) : null
  const paraQuantos = plural(ativos, 'inscrito ativo', 'inscritos ativos')

  return (
    <>
      <Secao id="numeros" titulo="Números">
        {resumo ? (
          <>
            <P>
              {paraQuantos}, {resumo.pendentes} aguardando confirmação e {plural(resumo.cancelados, 'cancelado', 'cancelados')}.{' '}
              {plural(resumo.edicoes, 'edição guardada', 'edições guardadas')}.
            </P>
            <P>
              A inscrição pública está {resumo.inscricaoLigada ? 'aberta' : 'fechada'}. O envio de e-mail{' '}
              {resumo.envioPronto ? 'está configurado' : 'não está configurado neste servidor'}. Hoje ainda cabem {resumo.saldoDoDia} de{' '}
              {resumo.enviosPorDia} envios de edição e boletim; o saldo volta à meia-noite de Brasília.
            </P>
            {teto && (teto.atingido ? <p role="alert" className="campo-erro mt-2">{teto.texto}</p> : <P>{teto.texto}</P>)}
            {(resumo.confirmacoesFalhasHoje ?? 0) > 0 && (
              <p role="alert" className="campo-erro mt-2">
                Hoje {plural(resumo.confirmacoesFalhasHoje ?? 0, 'e-mail de confirmação não saiu', 'e-mails de confirmação não saíram')}: o provedor recusou. Quem pediu a
                inscrição viu a mensagem de sucesso e não recebeu nada. Confira a chave, a cota e o domínio no provedor.
              </p>
            )}
          </>
        ) : (
          <P>Buscando os números…</P>
        )}
        <Retorno recado={recados.numeros} />
        <p className="mt-3">
          <Botao onClick={() => void lerResumo()}>Atualizar os números</Botao>
        </p>
      </Secao>

      <Secao id="inscritos" titulo="Inscritos">
        <form role="search" aria-label="Busca de inscritos" onSubmit={buscar} className="grid max-w-texto gap-x-3 gap-y-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
          <Campo
            rotulo="Buscar por e-mail"
            type="search"
            name="busca"
            value={busca}
            onChange={(e: ChangeEvent<HTMLInputElement>) => setBusca(e.target.value)}
            ajuda="Para atender a um pedido de exclusão, busque o endereço e use Excluir. O registro é apagado, não só cancelado."
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={200}
          />
          <Botao type="submit" className="sm:mt-[22px]">
            Buscar
          </Botao>
        </form>
        <Retorno recado={recados.inscritos} />
        {lista && lista.inscritos.length === 0 && <P className="mt-4">{termo ? 'Nenhum inscrito com esse endereço.' : 'Ainda não há inscritos.'}</P>}
        {lista && lista.inscritos.length > 0 && (
          <Tabela legenda={`${plural(lista.total, 'inscrito', 'inscritos')}${termo ? ' nesta busca' : ''}`} className="mt-4">
            <thead>
              <tr>
                <th scope="col">E-mail</th>
                <th scope="col">Situação</th>
                <th scope="col" className="hidden sm:table-cell">
                  Desde
                </th>
                <th scope="col">Ação</th>
              </tr>
            </thead>
            <tbody>
              {lista.inscritos.map((i) => (
                <tr key={i.id}>
                  <th scope="row">{i.email}</th>
                  <td>{SITUACAO_DO_INSCRITO[i.status]}</td>
                  <td className="hidden sm:table-cell">{quando(i.confirmadoEm ?? i.criadoEm)}</td>
                  <td>
                    <Confirmar
                      rotulo="Excluir"
                      nome={`Excluir ${i.email}`}
                      pergunta={`Apagar o registro de ${i.email}?`}
                      confirma="Apagar o registro"
                      perigo
                      aberto={aberto === `excluir:${i.id}`}
                      ocupado={ocupado !== ''}
                      aoAbrir={() => setAberto(`excluir:${i.id}`)}
                      aoCancelar={() => setAberto('')}
                      aoConfirmar={() => void excluir(i)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        )}
        {lista && total > 1 && (
          <p className="apoio mt-3 flex flex-wrap items-center gap-3">
            Página {lista.pagina} de {total}
            <Botao onClick={() => void lerInscritos(lista.pagina - 1, termo)} disabled={lista.pagina <= 1}>
              Página anterior
            </Botao>
            <Botao onClick={() => void lerInscritos(lista.pagina + 1, termo)} disabled={lista.pagina >= total}>
              Próxima página
            </Botao>
          </p>
        )}
      </Secao>

      <Secao id="edicoes" titulo="Edições">
        <P>
          A edição do mês anterior chega aqui em prévia, na primeira segunda-feira entre os dias 2 e 8.{' '}
          {resumo?.envio === 'automatico'
            ? 'O envio é automático: ela sai às 14h, horário de Brasília, se não for vetada.'
            : 'O envio é manual: ela só sai às 14h, horário de Brasília, se for aprovada aqui.'}{' '}
          Enviar agora manda um lote na hora aos inscritos ativos; se o limite do dia não cobrir todos, o resto sai no lote seguinte. Vetar impede o
          envio.
        </P>
        <Retorno recado={recados.edicoes} />
        {edicoes && edicoes.length === 0 && <P>Nenhuma edição guardada.</P>}
        {(edicoes ?? []).filter(aprovadaSemSair).map((e) => (
          <p key={e.edicao} role="alert" className="campo-erro mt-2">
            A edição {e.edicao} foi aprovada e não saiu: deixou de ser a do mês anterior, e o envio das 14h não a manda mais. Para mandá-la, use Enviar agora; para
            encerrar, use Vetar.
          </p>
        ))}
        {edicoes && edicoes.length > 0 && (
          <Tabela legenda="Edições guardadas" className="mt-4">
            <thead>
              <tr>
                <th scope="col">Edição</th>
                <th scope="col" className="hidden sm:table-cell">
                  Assunto
                </th>
                <th scope="col">Situação</th>
                <th scope="col" className="hidden sm:table-cell">
                  Texto
                </th>
                <th scope="col" className="num">
                  Enviados
                </th>
                <th scope="col" className="num">
                  Falhas
                </th>
                <th scope="col">Ações</th>
              </tr>
            </thead>
            <tbody>
              {edicoes.map((e) => (
                <tr key={e.edicao}>
                  <th scope="row">{e.edicao}</th>
                  <td className="hidden sm:table-cell">{e.assunto}</td>
                  <td>{situacaoDaEdicao(e)}</td>
                  <td className="hidden sm:table-cell">{textoDaEdicao(e.caminho)}</td>
                  <td className="num">{e.enviados}</td>
                  <td className="num">{e.falhas}</td>
                  <td>
                    <span className="inline-flex flex-wrap items-center gap-2">
                      <Botao onClick={() => void verEdicao(e)} aria-label={`Ver a prévia da edição ${e.edicao}`} aria-disabled={ocupado !== '' || undefined}>
                        Ver a prévia
                      </Botao>
                      {e.status === 'previa' && !e.aprovadaEm && resumo?.envio !== 'automatico' && e.agendavel !== false && (
                        <Confirmar
                          rotulo="Aprovar"
                          nome={`Aprovar ${e.edicao}`}
                          pergunta={`Aprovar a edição ${e.edicao}? Ela sai às 14h, horário de Brasília, para ${paraQuantos}.`}
                          confirma="Aprovar a edição"
                          aberto={aberto === `aprovar:${e.edicao}`}
                          ocupado={ocupado !== ''}
                          aoAbrir={() => setAberto(`aprovar:${e.edicao}`)}
                          aoCancelar={() => setAberto('')}
                          aoConfirmar={() => void aprovar(e)}
                        />
                      )}
                      {(e.status === 'previa' || (e.status === 'enviando' && conferenciaDaRemessa(e) === null)) && (
                        <Confirmar
                          rotulo={e.status === 'previa' ? 'Enviar agora' : 'Enviar o próximo lote'}
                          nome={`${e.status === 'previa' ? 'Enviar agora a edição' : 'Enviar o próximo lote de'} ${e.edicao}`}
                          pergunta={`Enviar a edição ${e.edicao} a ${paraQuantos}?`}
                          confirma="Enviar agora"
                          aberto={aberto === `enviar:${e.edicao}`}
                          ocupado={ocupado !== ''}
                          aoAbrir={() => setAberto(`enviar:${e.edicao}`)}
                          aoCancelar={() => setAberto('')}
                          aoConfirmar={() => void enviarEdicao(e)}
                        />
                      )}
                      {e.status === 'previa' && (
                        <Confirmar
                          rotulo="Vetar"
                          nome={`Vetar ${e.edicao}`}
                          pergunta={`Vetar a edição ${e.edicao}? Ela não será enviada.`}
                          confirma="Vetar a edição"
                          aberto={aberto === `vetar:${e.edicao}`}
                          ocupado={ocupado !== ''}
                          aoAbrir={() => setAberto(`vetar:${e.edicao}`)}
                          aoCancelar={() => setAberto('')}
                          aoConfirmar={() => void vetar(e)}
                        />
                      )}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        )}
        {previa && (
          <div className="mt-6">
            <h3 className="titulo-bloco">Prévia da edição {previa.edicao}</h3>
            <p className="apoio mt-1 text-tinta-2">
              Assunto: {previa.assunto}
              {previa.preheader ? `. Resumo: ${previa.preheader}` : ''}
              {previa.restantes > 0 ? `. ${plural(previa.restantes, 'inscrito ainda não recebeu', 'inscritos ainda não receberam')}.` : ''}
            </p>
            <p className="apoio mt-1 text-tinta-2">
              Texto: {textoDaEdicao(previa.caminho)}
              {previa.modelo ? ` (${previa.modelo})` : ''}
              {previa.aprovadaEm ? `. Aprovada em ${quando(previa.aprovadaEm)}${aprovadaSemSair(previa) ? ', mas não saiu: o envio das 14h não a manda mais' : ''}` : ''}
              {previa.observacao ? `. Registro da montagem: ${previa.observacao}` : ''}
            </p>
            {!previa.temCancelamento && (
              <p role="alert" className="campo-erro mt-2">
                Erro: esta edição não traz o link de cancelamento e não pode ser enviada.
              </p>
            )}
            {previa.semCerteza && previa.semCerteza.length > 0 && (
              <AConferir remessa={`edicao:${previa.edicao}`} onde={`na edição ${previa.edicao}`} total={previa.incertas ?? previa.semCerteza.length} itens={previa.semCerteza} fechada={previa.status !== 'enviando'} />
            )}
            <iframe title={`Prévia da edição ${previa.edicao}`} srcDoc={previa.html} sandbox="" className="mt-3 block w-full border" style={QUADRO} />
          </div>
        )}
      </Secao>

      <Secao id="boletim" titulo="Boletim avulso">
        <P>
          Uma mensagem fora da edição mensal, em texto simples. Linha em branco separa parágrafos, e endereço que começa com https:// vira ligação. O
          cabeçalho, o rodapé e o link de cancelamento de cada inscrito entram sozinhos.
        </P>
        <form aria-label="Boletim avulso" noValidate onSubmit={(e) => { e.preventDefault(); void verBoletim() }} className="mt-4 grid max-w-texto gap-4">
          <Campo rotulo="Assunto" type="text" name="assunto" value={assunto} onChange={(e: ChangeEvent<HTMLInputElement>) => setAssunto(e.target.value)} maxLength={150} required />
          <Campo
            rotulo="Texto"
            controle="textarea"
            name="texto"
            rows={10}
            value={texto}
            onChange={(e: ChangeEvent<HTMLTextAreaElement>) => setTexto(e.target.value)}
            maxLength={20000}
            required
          />
          <p>
            <Botao type="submit" aria-disabled={ocupado !== '' || undefined}>
              <RotuloDeEnvio parado="Ver como fica" enviando="Montando a prévia…" ocupado={ocupado === 'boletim:previa'} />
            </Botao>
          </p>
          <div className="grid gap-x-3 gap-y-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-start">
            <Campo
              rotulo="E-mail para o teste"
              type="email"
              name="para"
              value={para}
              onChange={(e: ChangeEvent<HTMLInputElement>) => setPara(e.target.value)}
              ajuda="O teste sai sem link de cancelamento e conta no limite de envios do dia."
              autoComplete="email"
              inputMode="email"
              autoCapitalize="none"
              spellCheck={false}
              maxLength={200}
            />
            <Botao onClick={() => void testarBoletim()} aria-disabled={ocupado !== '' || undefined} className="sm:mt-[22px]">
              <RotuloDeEnvio parado="Enviar o teste" enviando="Enviando o teste…" ocupado={ocupado === 'boletim:teste'} />
            </Botao>
          </div>
          <p>
            <Confirmar
              rotulo="Enviar a todos os inscritos"
              pergunta={`Enviar este boletim a ${paraQuantos}?`}
              confirma="Enviar agora"
              aberto={aberto === 'boletim:enviar'}
              ocupado={ocupado !== ''}
              aoAbrir={() => setAberto('boletim:enviar')}
              aoCancelar={() => setAberto('')}
              aoConfirmar={() => void enviarBoletim()}
            />
          </p>
        </form>
        <Retorno recado={recados.boletim} />
        {previaDoBoletim && (
          <div className="mt-6">
            <h3 className="titulo-bloco">Como o boletim aparece</h3>
            <iframe title="Prévia do boletim" srcDoc={previaDoBoletim} sandbox="" className="mt-3 block w-full border" style={QUADRO} />
          </div>
        )}
        {boletins && boletins.length > 0 && (
          <Tabela legenda="Boletins enviados pelo painel" className="mt-6">
            <thead>
              <tr>
                <th scope="col">Assunto</th>
                <th scope="col">Situação</th>
                <th scope="col" className="num">
                  Enviados
                </th>
                <th scope="col" className="num">
                  Falhas
                </th>
                <th scope="col" className="hidden sm:table-cell">
                  Criado em
                </th>
                <th scope="col">Ação</th>
              </tr>
            </thead>
            <tbody>
              {boletins.map((b) => (
                <tr key={b.id}>
                  <th scope="row">{b.assunto}</th>
                  <td>{situacaoDoBoletim(b)}</td>
                  <td className="num">{b.enviados}</td>
                  <td className="num">{b.falhas}</td>
                  <td className="hidden sm:table-cell">{quando(b.criadoEm)}</td>
                  <td>
                    {b.status === 'enviando' && conferenciaDaRemessa(b) === null && (
                      <Botao onClick={() => void continuarBoletim(b)} aria-label={`Enviar o próximo lote de ${b.assunto}`} aria-disabled={ocupado !== '' || undefined}>
                        Enviar o próximo lote
                      </Botao>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </Tabela>
        )}
        {(boletins ?? []).map((b) => (b.semCerteza && b.semCerteza.length > 0
          ? <AConferir key={b.id} remessa={`boletim:${b.id}`} onde={`no boletim "${b.assunto}"`} total={b.incertas ?? b.semCerteza.length} itens={b.semCerteza} fechada={b.status !== 'enviando'} />
          : null))}
      </Secao>
    </>
  )
}
