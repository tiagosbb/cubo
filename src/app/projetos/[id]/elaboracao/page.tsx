import type { Metadata } from 'next'
import Link from 'next/link'
import { FormularioCiclo } from '@/componentes/FormularioCiclo'
import { Marca } from '@/componentes/Marca'
import { cargaVigente, obterCiclo, obterIpca, obterProjeto, resumoOrcamento, versaoOriginal } from '@/lib/consultas'
import { somarMeses } from '@/lib/dominio/ipca'
import { excede, exibir, paraCentavos, somar, STATUS, variacao, type Status } from '@/lib/dominio/orcamento'
import { formatarData, formatarDataHora, formatarPercentual, SIGLA_UNIDADE } from '@/lib/dominio/projeto'
import { CADASTROS, type Cadastro } from '@/lib/importacao/cadastros'
import { exigirSessao } from '@/lib/supabase/servidor'

export const metadata: Metadata = { title: 'Elaboração' }

const mesAno = (d: string) => formatarData(d).slice(3)

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { podeEditar } = await exigirSessao()
  const projeto = await obterProjeto(id)
  const versao = versaoOriginal(projeto)
  const ciclo = await obterCiclo(versao.id)
  const cargas = Object.fromEntries(await Promise.all((['contas', 'centros', 'saldos'] as Cadastro[]).map(async (c) => [c, await cargaVigente(id, c)] as const)))
  const inicio = `${projeto.ano_orcamento}-${String(projeto.inicio_exercicio).padStart(2, '0')}-01`

  if (!ciclo) {
    const ipca = await obterIpca(id)
    const temIpca = ipca?.data_base === projeto.data_base && ipca.ipca_valores.length >= 12
    const pronto = temIpca && Object.values(cargas).every(Boolean)
    return (
      <>
        <Cabecalho />
        <div className="colunas">
          <section className="cartao principal">
            <h2>Abrir o ciclo de {projeto.ano_orcamento}</h2>
            <p>
              Para cada centro de custo e conta de custo ou despesa, a proposta é o realizado dos 12 meses anteriores ({mesAno(somarMeses(inicio, -12))} a {mesAno(somarMeses(inicio, -1))}) corrigido pelo IPCA acumulado.
              Se faltarem meses no realizado, eles entram pela média dos importados.
            </p>
            {podeEditar ? <FormularioCiclo projeto={id} prazo="" limite="10" aberto={false} bloqueado={!pronto} /> : <p className="aviso">A controladoria ainda não abriu o ciclo.</p>}
          </section>
          <aside className="cartao lado">
            <h2>Antes de abrir</h2>
            <ul className="pendencias">
              <li><Marca feita={temIpca} /> <span><Link href={`/projetos/${id}`}>IPCA</Link>{temIpca ? ' gravado' : ': busque na abertura do projeto'}</span></li>
              {Object.entries(cargas).map(([c, carga]) => (
                <li key={c}><Marca feita={!!carga} /> <span><Link href={`/projetos/${id}/importacao/${c}`}>{CADASTROS[c as Cadastro].titulo}</Link>{carga ? '' : ': não importado'}</span></li>
              ))}
            </ul>
          </aside>
        </div>
      </>
    )
  }

  const centros = (await resumoOrcamento(versao.id)).map((c) => ({ ...c, realizado: paraCentavos(c.realizado), proposta: paraCentavos(c.proposta), orcado: paraCentavos(c.orcado) }))
  const total = { realizado: somar(centros.map((c) => c.realizado)), proposta: somar(centros.map((c) => c.proposta)), orcado: somar(centros.map((c) => c.orcado)) }
  const u = projeto.unidade_monetaria
  const emElaboracao = versao.status === 'em_elaboracao'
  const mudou = [
    ...(['contas', 'centros', 'saldos'] as const).filter((c) => cargas[c]?.id !== ciclo[`${c}_id`]).map((c) => CADASTROS[c].titulo.toLowerCase()),
    ...(ciclo.inicio === inicio ? [] : ['exercício orçado']),
  ]
  const atrasado = ciclo.prazo < new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })

  return (
    <>
      <Cabecalho>
        <span className={`etiqueta ${atrasado && emElaboracao ? 'vermelho' : 'amarelo'}`}>Prazo {formatarData(ciclo.prazo)}</span>
        {!emElaboracao && <span className="etiqueta verde">Versão congelada</span>}
      </Cabecalho>
      {mudou.length > 0 && emElaboracao && (
        <p className="aviso atencao">A estrutura mudou depois da proposta ({mudou.join(', ')}). Refaça a proposta para usar os dados novos.</p>
      )}
      <div className="linha">
        {(Object.keys(STATUS) as Status[]).map((s) => (
          <div key={s} className="contagem" style={{ background: '#fff', border: '1px solid var(--linha)', flex: '1 1 130px' }}>
            <b className="titulo">{centros.filter((c) => c.status === s).length}</b>{STATUS[s].nome}
          </div>
        ))}
      </div>
      <section className="cartao">
        <div className="entre">
          <h2>Centros de custo</h2>
          <span className="dica" style={{ margin: 0 }}>Valores em {SIGLA_UNIDADE[u]} · Proposta = realizado de 12 meses + {formatarPercentual(ciclo.ipca)}</span>
        </div>
        <div className="rolagem">
          <table>
            <thead>
              <tr>
                <th scope="col">Centro de custo</th><th scope="col">Gestor</th><th scope="col" className="num">Contas</th><th scope="col" className="num">Realizado</th>
                <th scope="col" className="num">Proposta</th><th scope="col" className="num">Orçado {projeto.ano_orcamento}</th><th scope="col" className="num">Var.</th><th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {centros.map((c) => (
                <tr key={c.centro}>
                  <td><Link href={`/projetos/${id}/elaboracao/${encodeURIComponent(c.centro)}`}><span className="mono">{c.centro}</span> {c.finalidade}</Link></td>
                  <td>{c.gestor ?? '—'}</td>
                  <td className="num">{c.contas}</td>
                  <td className="num">{exibir(c.realizado, u)}</td>
                  <td className="num">{exibir(c.proposta, u)}</td>
                  <td className="num"><strong>{exibir(c.orcado, u)}</strong></td>
                  <td className={`num${excede(c.orcado, c.proposta, ciclo.limite_variacao) ? ' acima-limite' : ''}`}>{variacao(c.orcado, c.proposta)}</td>
                  <td>
                    <span className={`etiqueta ${STATUS[c.status].cor}`}>{STATUS[c.status].nome}</span>
                    {c.sem_justificativa > 0 && <span className="dica">{c.sem_justificativa} a justificar</span>}
                  </td>
                </tr>
              ))}
              <tr>
                <td colSpan={3}><strong>Total</strong></td>
                <td className="num"><strong>{exibir(total.realizado, u)}</strong></td><td className="num"><strong>{exibir(total.proposta, u)}</strong></td>
                <td className="num"><strong>{exibir(total.orcado, u)}</strong></td><td className="num"><strong>{variacao(total.orcado, total.proposta)}</strong></td><td />
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section className="cartao">
        <h2>Premissas da proposta</h2>
        <p>
          IPCA de {formatarPercentual(ciclo.ipca)}, acumulado nos 12 meses até {mesAno(ciclo.ipca_ate)}
          {ciclo.ipca_ate < somarMeses(ciclo.inicio, -1) && ', o último mês gravado antes do exercício orçado'}.{' '}
          {ciclo.meses_realizados === 12 ? 'O realizado tem os 12 meses.' : `O realizado tem ${ciclo.meses_realizados} de 12 meses; os demais entraram pela média.`}
          <span className="dica">Calculado em {formatarDataHora(ciclo.calculado_em)} por {ciclo.calculado_por_email}.</span>
        </p>
        {podeEditar && emElaboracao && (
          <>
            <FormularioCiclo projeto={id} prazo={ciclo.prazo} limite={ciclo.limite_variacao.toLocaleString('pt-BR')} aberto />
            <span className="dica" style={{ margin: 0 }}>Os centros não iniciados recebem a proposta nova. Nos demais, muda só a referência: os valores já digitados ficam.</span>
          </>
        )}
      </section>
    </>
  )
}

function Cabecalho({ children }: { children?: React.ReactNode }) {
  return (
    <div className="cabecalho">
      <div>
        <h1>Elaboração</h1>
        <p>O orçamento de cada centro de custo parte do realizado corrigido pelo IPCA. O gestor ajusta, justifica os aumentos e submete.</p>
      </div>
      <div className="acoes">{children}</div>
    </div>
  )
}
