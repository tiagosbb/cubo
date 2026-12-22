import type { Metadata } from 'next'
import Link from 'next/link'
import { AvisarGestores } from '@/componentes/AvisarGestores'
import { FormularioCiclo } from '@/componentes/FormularioCiclo'
import { Marca } from '@/componentes/Marca'
import { cargaVigente, obterCiclo, obterIpca, obterProjeto, resumoOrcamento, ultimosAvisos, versaoOriginal } from '@/lib/consultas'
import { somarMeses } from '@/lib/dominio/ipca'
import { editavel, excede, exibir, paraCentavos, somar, STATUS, variacao, type Status } from '@/lib/dominio/orcamento'
import { formatarData, formatarDataHora, formatarPercentual, SIGLA_UNIDADE } from '@/lib/dominio/projeto'
import { CADASTROS, type Cadastro } from '@/lib/importacao/cadastros'
import { emailConfigurado } from '@/lib/email'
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

  const avisos = podeEditar && ciclo ? await ultimosAvisos(versao.id) : []

  if (!ciclo) {
    const ipca = await obterIpca(id)
    const temIpca = ipca?.data_base === projeto.data_base && ipca.ipca_valores.length >= 12
    const pronto = Boolean(cargas.contas && cargas.centros)
    return (
      <>
        <Cabecalho />
        <div className="colunas">
          <section className="cartao principal">
            <h2>Abrir o ciclo de {projeto.ano_orcamento}</h2>
            <p>
              O orçamento é feito por centro de custo, com as contas de custo e despesa do plano importado, de {mesAno(inicio)} a {mesAno(somarMeses(inicio, 11))}, em reais com centavos.
              O gestor digita os valores ou importa uma planilha.
            </p>
            {podeEditar ? <FormularioCiclo projeto={id} prazo="" limite="10" aberto={false} historico={temIpca && Boolean(cargas.saldos)} temHistorico={temIpca && Boolean(cargas.saldos)} bloqueado={!pronto} /> : <p className="aviso">A controladoria ainda não abriu o ciclo.</p>}
          </section>
          <aside className="cartao lado">
            <h2>Antes de abrir</h2>
            <ul className="pendencias">
              {(['contas', 'centros'] as const).map((c) => (
                <li key={c}><Marca feita={!!cargas[c]} /> <span><Link href={`/projetos/${id}/importacao/${c}`}>{CADASTROS[c].titulo}</Link>{cargas[c] ? '' : ': não importado'}</span></li>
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
  const comHistorico = ciclo.saldos_id !== null
  const emElaboracao = versao.status === 'em_elaboracao'
  const mudou = [
    ...(['contas', 'centros', 'saldos'] as const).filter((c) => (c !== 'saldos' || ciclo.saldos_id) && cargas[c]?.id !== ciclo[`${c}_id`]).map((c) => CADASTROS[c].titulo.toLowerCase()),
    ...(ciclo.inicio === inicio ? [] : ['exercício orçado']),
  ]
  const atrasado = ciclo.prazo < new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' })

  return (
    <>
      <Cabecalho>
        <span className={`etiqueta ${atrasado && emElaboracao ? 'vermelho' : 'amarelo'}`}>Prazo {formatarData(ciclo.prazo)}</span>
        {!emElaboracao && <span className="etiqueta verde">Versão congelada</span>}
      </Cabecalho>
      {podeEditar && mudou.length > 0 && emElaboracao && (
        <p className="aviso atencao">A estrutura mudou depois da abertura do ciclo ({mudou.join(', ')}). Salve as alterações do ciclo, no fim da página, para usar os dados novos.</p>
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
          <span className="dica" style={{ margin: 0 }}>Valores em {SIGLA_UNIDADE[u]}{ciclo.ipca !== null && ` · Proposta = realizado de 12 meses + ${formatarPercentual(ciclo.ipca)}`}</span>
        </div>
        <div className="rolagem">
          <table>
            <thead>
              <tr>
                <th scope="col">Centro de custo</th><th scope="col">Gestor</th><th scope="col" className="num">Contas</th>{comHistorico && <><th scope="col" className="num">Realizado</th><th scope="col" className="num">Proposta</th></>}
                <th scope="col" className="num">Orçado {projeto.ano_orcamento}</th>{comHistorico && <th scope="col" className="num">Var.</th>}<th scope="col">Situação</th>
              </tr>
            </thead>
            <tbody>
              {centros.length === 0 && <tr><td colSpan={8}>Nenhum centro de custo sob sua responsabilidade.</td></tr>}
              {centros.map((c) => (
                <tr key={c.centro}>
                  <td><Link href={`/projetos/${id}/elaboracao/${encodeURIComponent(c.centro)}`}><span className="mono">{c.centro}</span> {c.finalidade}</Link></td>
                  <td>{c.gestor ?? '—'}</td>
                  <td className="num">{c.contas}</td>
                  {comHistorico && <><td className="num">{exibir(c.realizado, u)}</td><td className="num">{exibir(c.proposta, u)}</td></>}
                  <td className="num"><strong>{exibir(c.orcado, u)}</strong></td>
                  {comHistorico && <td className={`num${excede(c.orcado, c.proposta, ciclo.limite_variacao) ? ' acima-limite' : ''}`}>{variacao(c.orcado, c.proposta)}</td>}
                  <td>
                    <span className={`etiqueta ${STATUS[c.status].cor}`}>{STATUS[c.status].nome}</span>
                    {c.sem_justificativa > 0 && <span className="dica">{c.sem_justificativa} a justificar</span>}
                  </td>
                </tr>
              ))}
              <tr>
                <td colSpan={3}><strong>Total</strong></td>
                {comHistorico && <><td className="num"><strong>{exibir(total.realizado, u)}</strong></td><td className="num"><strong>{exibir(total.proposta, u)}</strong></td></>}
                <td className="num"><strong>{exibir(total.orcado, u)}</strong></td>{comHistorico && <td className="num"><strong>{variacao(total.orcado, total.proposta)}</strong></td>}<td />
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      {podeEditar && emElaboracao && (
        <AvisarGestores projeto={id} versao={versao.id} configurado={emailConfigurado()} avisos={avisos}
          centros={centros.filter((c) => editavel(c.status)).map((c) => ({ centro: `${c.centro} ${c.finalidade}`, pessoas: [c.gestor, c.suplente].filter((g): g is string => !!g) }))} />
      )}
      <section className="cartao">
        <h2>Ciclo</h2>
        <p>
          {ciclo.ipca === null || ciclo.ipca_ate === null ? 'Matriz em branco: cada gestor marca as contas e preenche os valores.' : (
            <>
              Proposta corrigida pelo IPCA de {formatarPercentual(ciclo.ipca)}, acumulado nos 12 meses até {mesAno(ciclo.ipca_ate)}
              {ciclo.ipca_ate < somarMeses(ciclo.inicio, -1) && ', o último mês gravado antes do exercício orçado'}.{' '}
              {ciclo.meses_realizados === 12 ? 'O realizado tem os 12 meses.' : `O realizado tem ${ciclo.meses_realizados} de 12 meses; os demais entraram pela média.`}
            </>
          )}
          <span className="dica">Atualizado em {formatarDataHora(ciclo.calculado_em)} por {ciclo.calculado_por_email}.</span>
        </p>
        {podeEditar && emElaboracao && (
          <>
            <FormularioCiclo projeto={id} prazo={ciclo.prazo} limite={ciclo.limite_variacao.toLocaleString('pt-BR')} aberto historico={comHistorico} temHistorico={cargas.saldos !== undefined} />
            <span className="dica" style={{ margin: 0 }}>Ao salvar, os centros não iniciados recomeçam pelo ponto de partida escolhido. Nos demais, os valores já digitados ficam.</span>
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
        <p>Cada gestor preenche a matriz do seu centro de custo, mês a mês, e submete para revisão.</p>
      </div>
      <div className="acoes">{children}</div>
    </div>
  )
}
