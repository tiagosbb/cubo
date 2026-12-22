import type { Metadata } from 'next'
import Link from 'next/link'
import { Decisao } from '@/componentes/Decisao'
import { historicoOrcamento, obterCiclo, obterProjeto, resumoOrcamento, versaoOriginal, type EventoOrcamento } from '@/lib/consultas'
import { excede, exibir, paraCentavos, STATUS, variacao, type Status } from '@/lib/dominio/orcamento'
import { formatarDataHora, SIGLA_UNIDADE } from '@/lib/dominio/projeto'
import { exigirControle } from '@/lib/supabase/servidor'
import { congelarVersao, revisarCentro } from '../elaboracao/acoes'

export const metadata: Metadata = { title: 'Aprovações' }

const FILTROS: { chave: string; nome: string; status?: Status[] }[] = [
  { chave: 'revisao', nome: 'Aguardando revisão', status: ['submetido'] },
  { chave: 'devolvidos', nome: 'Devolvidos', status: ['devolvido'] },
  { chave: 'aprovados', nome: 'Aprovados', status: ['aprovado'] },
  { chave: 'todos', nome: 'Todos' },
]

const EVENTOS: Record<string, string> = {
  proposta: 'Abriu o ciclo', valores: 'Alterou valores', justificativa: 'Justificou', remover_conta: 'Desmarcou', quadro: 'Informou o quadro de pessoal', folha: 'Valorizou a folha', submeter: 'Submeteu para revisão', devolver: 'Devolveu',
  aprovar: 'Aprovou', congelar: 'Aprovou e congelou a versão', reabrir: 'Reabriu a versão',
  justificar_desvio: 'Justificou um desvio', aceitar_desvio: 'Aceitou a justificativa', devolver_desvio: 'Devolveu a justificativa',
}

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ filtro?: string; cc?: string }> }

export default async function Pagina({ params, searchParams }: Props) {
  const { id } = await params
  const { filtro: pedido, cc } = await searchParams
  const { podeEditar, perfil } = await exigirControle(id)
  const projeto = await obterProjeto(id)
  const versao = versaoOriginal(projeto)
  const ciclo = await obterCiclo(versao.id)
  const cabecalho = (
    <div className="cabecalho">
      <div>
        <h1>Revisão e aprovação</h1>
        <p>A controladoria revisa cada centro de custo submetido. Com todos aprovados, a diretoria aprova a versão, que fica congelada como referência do ano.</p>
      </div>
    </div>
  )
  if (!ciclo)
    return <>{cabecalho}<section className="cartao"><p>O ciclo ainda não foi aberto. Comece pela <Link href={`/projetos/${id}/elaboracao`}>Elaboração</Link>.</p></section></>

  const centros = (await resumoOrcamento(versao.id)).map((c) => ({ ...c, proposta: paraCentavos(c.proposta), orcado: paraCentavos(c.orcado) }))
  const filtro = FILTROS.find((f) => f.chave === pedido) ?? FILTROS[0]
  const lista = centros.filter((c) => !filtro.status || filtro.status.includes(c.status))
  const atual = centros.find((c) => c.centro === cc)
  const historico = await historicoOrcamento(versao.id, atual?.centro ?? null, 50)
  const u = projeto.unidade_monetaria
  const congelada = versao.status === 'congelada'
  const faltam = centros.filter((c) => c.status !== 'aprovado').length

  return (
    <>
      {cabecalho}
      <div className="colunas">
        <section className="principal pilha">
          <nav className="acoes" aria-label="Filtro">
            {FILTROS.map((f) => (
              <Link key={f.chave} href={`?filtro=${f.chave}`} className="botao fatia" aria-current={f === filtro ? 'page' : undefined}>
                {f.nome} {centros.filter((c) => !f.status || f.status.includes(c.status)).length}
              </Link>
            ))}
          </nav>
          <div className="rolagem">
            <table>
              <thead>
                <tr>
                  <th scope="col">Centro de custo</th><th scope="col">Gestor</th><th scope="col" className="num">Proposta</th><th scope="col" className="num">Orçado</th>
                  <th scope="col" className="num">Var.</th><th scope="col">Submetido em</th><th scope="col">Situação</th>
                </tr>
              </thead>
              <tbody>
                {lista.map((c) => (
                  <tr key={c.centro} style={c === atual ? { background: '#eff6ff' } : undefined}>
                    <td><Link href={`?filtro=${filtro.chave}&cc=${encodeURIComponent(c.centro)}`} scroll={false}><span className="mono">{c.centro}</span> {c.finalidade}</Link></td>
                    <td>{c.gestor ?? '—'}</td>
                    <td className="num">{exibir(c.proposta, u)}</td>
                    <td className="num">{exibir(c.orcado, u)}</td>
                    <td className={`num${excede(c.orcado, c.proposta, ciclo.limite_variacao) ? ' acima-limite' : ''}`}>{variacao(c.orcado, c.proposta)}</td>
                    <td>{c.submetido_em ? formatarDataHora(c.submetido_em) : '—'}</td>
                    <td><span className={`etiqueta ${STATUS[c.status].cor}`}>{STATUS[c.status].nome}</span></td>
                  </tr>
                ))}
                {lista.length === 0 && <tr><td colSpan={7}>Nenhum centro de custo nesta situação.</td></tr>}
              </tbody>
            </table>
          </div>
          <span className="dica" style={{ margin: 0 }}>Valores em {SIGLA_UNIDADE[u]}. Aumentos acima de {ciclo.limite_variacao.toLocaleString('pt-BR')}% em vermelho.</span>
        </section>

        <aside className="lado pilha">
          {atual && (
            <section className="cartao">
              <h2>{atual.centro} {atual.finalidade}</h2>
              <div><span className={`etiqueta ${STATUS[atual.status].cor}`}>{STATUS[atual.status].nome}</span></div>
              <p>Orçado {SIGLA_UNIDADE[u]} {exibir(atual.orcado, u)} ({variacao(atual.orcado, atual.proposta)} sobre a proposta)</p>
              <Link className="botao" href={`/projetos/${id}/elaboracao/${encodeURIComponent(atual.centro)}`}>Abrir a grade</Link>
              {podeEditar && !congelada && (atual.status === 'submetido' || atual.status === 'aprovado') && (
                <Decisao
                  key={`${atual.centro}-${atual.status}`}
                  rotulo="Comentário para o gestor"
                  dica="Obrigatório ao devolver."
                  opcoes={[
                    { rotulo: 'Devolver', exigeComentario: true, acao: revisarCentro.bind(null, id, versao.id, atual.centro, false) },
                    ...(atual.status === 'submetido' ? [{ rotulo: 'Aprovar', principal: true, acao: revisarCentro.bind(null, id, versao.id, atual.centro, true) }] : []),
                  ]}
                />
              )}
              <h3>Histórico</h3>
              <Historico eventos={historico} />
            </section>
          )}
          <section className="cartao">
            <h2>Versão {versao.nome}</h2>
            {congelada ? (
              <>
                <p className="aviso ok">Aprovada e congelada. Os valores e a estrutura do projeto não mudam mais.</p>
                {perfil === 'administrador' && (
                  <Decisao rotulo="Motivo para reabrir" opcoes={[{ rotulo: 'Reabrir a versão', exigeComentario: true, acao: congelarVersao.bind(null, id, versao.id, false) }]} />
                )}
              </>
            ) : faltam > 0 ? (
              <p>Falta aprovar {faltam} {faltam === 1 ? 'centro' : 'centros'} de custo para a diretoria poder aprovar a versão.</p>
            ) : perfil === 'administrador' || perfil === 'aprovador' ? (
              <Decisao rotulo="Comentário da aprovação (opcional)" dica="Ao congelar, os valores e as importações ficam travados. Só um administrador pode reabrir."
                opcoes={[{ rotulo: 'Aprovar e congelar', principal: true, acao: congelarVersao.bind(null, id, versao.id, true) }]} />
            ) : <p>Todos os centros de custo foram aprovados. Falta a aprovação da diretoria.</p>}
            {!atual && <Historico eventos={historico} />}
          </section>
        </aside>
      </div>
    </>
  )
}

function Historico({ eventos }: { eventos: EventoOrcamento[] }) {
  if (eventos.length === 0) return <p className="dica">Nenhum evento ainda.</p>
  return (
    <ol className="historico">
      {eventos.map((e) => (
        <li key={e.id}>
          {EVENTOS[e.evento]}{e.conta && <> · conta <span className="mono">{e.conta}</span></>}
          {e.evento === 'justificativa' && typeof e.novo === 'string' && `: ${e.novo}`}
          {e.comentario && `: ${e.comentario}`}
          <small>{e.usuario_email} · {formatarDataHora(e.criado_em)}</small>
        </li>
      ))}
    </ol>
  )
}
