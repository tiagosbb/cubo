import type { Metadata } from 'next'
import Link from 'next/link'
import { Decisao } from '@/componentes/Decisao'
import { FiltroAutomatico } from '@/componentes/FiltroAutomatico'
import { cargaVigente, compararOrcado, listarDesvios, mesesRealizados, obterCiclo, obterProjeto, resumoOrcamento, versaoOriginal, type Visao } from '@/lib/consultas'
import { exibir, paraCentavos, somar, variacao, type Unidade } from '@/lib/dominio/orcamento'
import { formatarData, formatarDataHora, formatarPercentual, SIGLA_UNIDADE } from '@/lib/dominio/projeto'
import { exigirSessao } from '@/lib/supabase/servidor'
import { justificarDesvio, revisarDesvio, type AlvoDesvio } from './acoes'

export const metadata: Metadata = { title: 'Orçado x realizado' }

const VISOES: Record<Visao, { opcao: string; coluna: string; vazio: string }> = {
  conta: { opcao: 'Por conta', coluna: 'Conta', vazio: '' },
  linha: { opcao: 'Por linha gerencial', coluna: 'Linha gerencial', vazio: 'Contas sem linha gerencial' },
  centro: { opcao: 'Por centro de custo', coluna: 'Centro de custo', vazio: '' },
  unidade: { opcao: 'Por unidade de negócio', coluna: 'Unidade de negócio', vazio: 'Centros de custo sem unidade direta' },
}
const SITUACAO = {
  pendente: { nome: 'Aguardando gestor', cor: 'azul' }, enviada: { nome: 'Aguardando controladoria', cor: 'amarelo' },
  aceita: { nome: 'Aceita', cor: 'verde' }, devolvida: { nome: 'Devolvida', cor: 'vermelho' },
}
const DESVIOS_VISIVEIS = 20
const mesAno = (d: string) => formatarData(d).slice(3)

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ mes?: string; visao?: string; cc?: string; desvios?: string }> }

export default async function Pagina({ params, searchParams }: Props) {
  const { id } = await params
  const filtros = await searchParams
  const { podeEditar, email } = await exigirSessao()
  const projeto = await obterProjeto(id)
  const versao = versaoOriginal(projeto)
  const [ciclo, meses, carga] = await Promise.all([obterCiclo(versao.id), mesesRealizados(id), cargaVigente(id, 'realizado')])
  const importar = <Link className="botao p" href={`/projetos/${id}/importacao/realizado`}>Importar realizado</Link>
  const cabecalho = (
    <div className="cabecalho">
      <div>
        <h1>Orçado x realizado</h1>
        <p>{carga ? `Custos e despesas. Realizado importado em ${formatarDataHora(carga.criado_em)}.` : 'Compare custos e despesas por conta, centro de custo, unidade de negócio e período.'}</p>
      </div>
      {ciclo && podeEditar && <div className="acoes">{importar}</div>}
    </div>
  )
  if (!ciclo || meses.length === 0)
    return (
      <>
        {cabecalho}
        <section className="cartao">
          {ciclo
            ? <p>Ainda não há realizado de {projeto.ano_orcamento}. A cada fechamento, importe o movimento do mês por conta e centro de custo.</p>
            : <p>Ainda não há orçamento para comparar. Comece pela <Link href={`/projetos/${id}/elaboracao`}>Elaboração</Link>.</p>}
        </section>
      </>
    )

  const mes = meses.includes(filtros.mes ?? '') ? filtros.mes! : meses[meses.length - 1]
  const visao: Visao = Object.hasOwn(VISOES, filtros.visao ?? '') ? (filtros.visao as Visao) : 'centro'
  const centros = await resumoOrcamento(versao.id)
  const centro = centros.find((c) => c.centro === filtros.cc)
  const [comparacao, todosDesvios] = await Promise.all([compararOrcado(versao.id, mes, visao, centro?.centro ?? null), listarDesvios(versao.id, mes)])
  const linhas = comparacao.map((l) => ({
    chave: l.chave, nome: l.nome,
    mes: { orcado: paraCentavos(l.orcado_mes), realizado: paraCentavos(l.realizado_mes) },
    ano: { orcado: paraCentavos(l.orcado_ano), realizado: paraCentavos(l.realizado_ano) },
  }))
  const totalDe = (p: 'mes' | 'ano') => ({ orcado: somar(linhas.map((l) => l[p].orcado)), realizado: somar(linhas.map((l) => l[p].realizado)) })
  const total = { mes: totalDe('mes'), ano: totalDe('ano') }
  const orcamentoAnual = somar((centro ? [centro] : centros).map((c) => paraCentavos(c.orcado)))
  const desvios = todosDesvios.filter((d) => !centro || d.centro === centro.centro)
  const visiveis = filtros.desvios === 'todos' ? desvios : desvios.slice(0, DESVIOS_VISIVEIS)
  const u = projeto.unidade_monetaria
  const acumulado = mes === ciclo.inicio ? mesAno(mes) : `${mesAno(ciclo.inicio)} a ${mesAno(mes)}`
  const faltam = meses[0] > ciclo.inicio || meses.length < (Number(mes.slice(0, 4)) - Number(ciclo.inicio.slice(0, 4))) * 12 + Number(mes.slice(5, 7)) - Number(ciclo.inicio.slice(5, 7)) + 1

  return (
    <>
      {cabecalho}
      {versao.status !== 'congelada' && <p className="aviso atencao">O orçamento ainda não foi aprovado: a comparação usa os valores em elaboração e pode mudar.</p>}
      {faltam && <p className="aviso atencao">Há meses anteriores a {mesAno(mes)} sem realizado importado. O acumulado soma só os meses importados, contra o orçado de todo o período.</p>}
      <FiltroAutomatico campos={[
        { nome: 'mes', rotulo: 'Mês', valor: mes, opcoes: meses.map((m) => [m, mesAno(m)]) },
        { nome: 'visao', rotulo: 'Visão', valor: visao, opcoes: Object.entries(VISOES).map(([k, v]) => [k, v.opcao]) },
        { nome: 'cc', rotulo: 'Centro de custo', valor: centro?.centro ?? '', opcoes: [['', 'Todos os centros de custo'], ...centros.map((c): [string, string] => [c.centro, `${c.centro} ${c.finalidade}`])] },
      ]} />
      <div className="linha">
        <Indicador titulo={`Realizado em ${mesAno(mes)}`} valor={exibir(total.mes.realizado, u)}>Orçado {exibir(total.mes.orcado, u)} · <Variacao {...total.mes} /></Indicador>
        <Indicador titulo={`Acumulado, ${acumulado}`} valor={exibir(total.ano.realizado, u)}>Orçado {exibir(total.ano.orcado, u)} · <Variacao {...total.ano} /></Indicador>
        <Indicador titulo="Consumido do orçamento do ano" valor={orcamentoAnual > 0 ? formatarPercentual((total.ano.realizado / orcamentoAnual) * 100) : '–'}>Orçamento do ano {exibir(orcamentoAnual, u)}</Indicador>
      </div>
      <div className="colunas">
        <section className="principal pilha">
          <div className="rolagem alta" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th scope="col">{VISOES[visao].coluna}</th>
                  <th scope="col" className="num">Orçado {mesAno(mes)}</th><th scope="col" className="num">Realizado</th><th scope="col" className="num">Diferença</th><th scope="col" className="num">Var.</th>
                  <th scope="col" className="num">Orçado acum.</th><th scope="col" className="num">Realizado acum.</th><th scope="col" className="num">Diferença</th><th scope="col" className="num">Var.</th>
                </tr>
              </thead>
              <tbody>
                {linhas.map((l) => (
                  <tr key={l.chave}>
                    <td>{l.chave === '' ? VISOES[visao].vazio : visao === 'linha' ? l.nome : <><span className="mono">{l.chave}</span> {l.nome}</>}</td>
                    <Comparacao u={u} {...l.mes} /><Comparacao u={u} {...l.ano} />
                  </tr>
                ))}
                <tr><td><strong>Total</strong></td><Comparacao u={u} {...total.mes} forte /><Comparacao u={u} {...total.ano} forte /></tr>
              </tbody>
            </table>
          </div>
          <span className="dica" style={{ margin: 0 }}>Valores em {SIGLA_UNIDADE[u]}. Verde: gastou menos que o orçado. Vermelho: gastou mais. Receitas não entram, porque a elaboração orça só custos e despesas.</span>
        </section>
        <aside className="lado cartao">
          <h2>Desvios a justificar</h2>
          <p>Contas que passaram de {ciclo.limite_variacao.toLocaleString('pt-BR')}% acima do orçado em {mesAno(mes)}, das maiores para as menores.</p>
          {desvios.length === 0 && <p className="aviso ok">Nenhum desvio acima do limite.</p>}
          {visiveis.map((d) => {
            const orcado = paraCentavos(d.orcado)
            const realizado = paraCentavos(d.realizado)
            const alvo: AlvoDesvio = { projeto: id, versao: versao.id, centro: d.centro, conta: d.conta, mes }
            const meu = podeEditar || [d.gestor, d.suplente].some((g) => g?.toLowerCase() === email.toLowerCase())
            return (
              <details key={`${d.centro}|${d.conta}|${d.status}`} className="desvio">
                <summary>
                  <span className="entre"><strong>{d.descricao}</strong><strong className="acima-limite">{variacao(realizado, orcado)}</strong></span>
                  <span className="dica">{d.centro} {d.finalidade} · +{exibir(realizado - orcado, u)}</span>
                  <span className={`etiqueta ${SITUACAO[d.status].cor}`}>{SITUACAO[d.status].nome}</span>
                </summary>
                <p>Conta {d.conta}. Orçado {exibir(orcado, u)}, realizado {exibir(realizado, u)}. Gestor: {d.gestor ?? 'não informado'}.</p>
                {d.justificativa && <p><strong>Justificativa:</strong> {d.justificativa}</p>}
                {d.comentario && <p><strong>Controladoria:</strong> {d.comentario}</p>}
                {meu && (d.status === 'pendente' || d.status === 'devolvida') && (
                  <Decisao rotulo="Causa e ação corretiva" opcoes={[{ rotulo: 'Enviar justificativa', principal: true, exigeComentario: true, acao: justificarDesvio.bind(null, alvo) }]} />
                )}
                {podeEditar && d.status === 'enviada' && (
                  <Decisao rotulo="Comentário" dica="Obrigatório ao devolver." opcoes={[
                    { rotulo: 'Devolver', exigeComentario: true, acao: revisarDesvio.bind(null, alvo, false) },
                    { rotulo: 'Aceitar', principal: true, acao: revisarDesvio.bind(null, alvo, true) },
                  ]} />
                )}
              </details>
            )
          })}
          {desvios.length > visiveis.length && <Link scroll={false} href={`?${new URLSearchParams({ mes, visao, cc: centro?.centro ?? '', desvios: 'todos' })}`}>Ver os {desvios.length.toLocaleString('pt-BR')} desvios</Link>}
        </aside>
      </div>
    </>
  )
}

type Par = { orcado: number; realizado: number }
const cor = ({ orcado, realizado }: Par) => (realizado > orcado ? 'acima-limite' : realizado < orcado ? 'abaixo' : '')

function Variacao(p: Par) {
  return <strong className={cor(p)}>{variacao(p.realizado, p.orcado)}</strong>
}

function Comparacao({ u, forte, ...p }: Par & { u: Unidade; forte?: boolean }) {
  const estilo = forte ? { fontWeight: 700 } : undefined
  return (
    <>
      <td className="num" style={estilo}>{exibir(p.orcado, u)}</td><td className="num" style={estilo}>{exibir(p.realizado, u)}</td>
      <td className={`num ${cor(p)}`}>{exibir(p.realizado - p.orcado, u)}</td><td className={`num ${cor(p)}`}>{variacao(p.realizado, p.orcado)}</td>
    </>
  )
}

function Indicador({ titulo, valor, children }: { titulo: string; valor: string; children: React.ReactNode }) {
  return (
    <div className="contagem" style={{ background: '#fff', border: '1px solid var(--linha)', flex: '1 1 220px' }}>
      {titulo}<b className="titulo">{valor}</b><span>{children}</span>
    </div>
  )
}
