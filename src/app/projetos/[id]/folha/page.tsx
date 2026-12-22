import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Folha } from '@/componentes/Folha'
import { contasOrcaveis, lerFolha, lerQuadro, lerTudo, listarCargos, obterCiclo, obterProjeto, versaoOriginal } from '@/lib/consultas'
import { exibir, mesesDoExercicio, paraCentavos, somar, STATUS, type Status } from '@/lib/dominio/orcamento'
import { formatarDataHora } from '@/lib/dominio/projeto'
import { criarCliente, exigirSessao, inicioDoPerfil } from '@/lib/supabase/servidor'

export const metadata: Metadata = { title: 'Folha' }

type Centro = { centro: string; finalidade: string; status: Status; folha_pendente: boolean; folha_em: string | null }

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { veSalarios, podeEditar, perfil } = await exigirSessao()
  if (!veSalarios) redirect(inicioDoPerfil(id, perfil))
  const versao = versaoOriginal(await obterProjeto(id))
  const [ciclo, cargos] = await Promise.all([obterCiclo(versao.id), listarCargos(id)])
  const cabecalho = (
    <div className="cabecalho">
      <div>
        <h1>Folha de pagamento</h1>
        <p>Os gestores informam a quantidade de pessoas por cargo. O RH/DP informa salários, benefícios e encargos, e o custo entra na matriz de cada centro de custo.</p>
      </div>
    </div>
  )
  if (!ciclo || cargos.length === 0)
    return (
      <>
        {cabecalho}
        <section className="cartao">
          <p>
            {cargos.length === 0 && <>Os cargos ainda não foram importados. {podeEditar ? <Link href={`/projetos/${id}/importacao/cargos`}>Importar cargos</Link> : 'Peça à controladoria.'} </>}
            {!ciclo && <>O ciclo ainda não foi aberto{podeEditar && <>: <Link href={`/projetos/${id}/elaboracao`}>abrir na Elaboração</Link></>}.</>}
          </p>
        </section>
      </>
    )

  const sb = await criarCliente()
  const [quadro, folha, contas, centros, custos] = await Promise.all([
    lerQuadro(versao.id),
    lerFolha(versao.id),
    contasOrcaveis(versao.id),
    lerTudo<Centro>((de, ate) => sb.from('orcamento_centros').select('centro, finalidade, status, folha_pendente, folha_em').eq('versao_id', versao.id).order('centro').range(de, ate).returns<Centro[]>()),
    lerTudo<{ centro: string; orcado: number }>((de, ate) => sb.from('orcamento_linhas').select('centro, orcado').eq('versao_id', versao.id).eq('folha', true).order('centro').order('conta').range(de, ate).returns<{ centro: string; orcado: number }[]>()),
  ])
  const pessoas = new Map<string, number>()
  for (const q of quadro) pessoas.set(q.cargo, (pessoas.get(q.cargo) ?? 0) + Math.max(...q.quantidades))
  // Cargos usados nos quadros primeiro; os que saíram do cadastro continuam na lista enquanto houver gente neles.
  const nomes = new Map([...quadro.map((q) => [q.cargo, q.nome] as const), ...cargos.map((c) => [c.codigo, c.nome] as const)])
  const valores = new Map(folha.valores.map((v) => [v.cargo, v]))
  const lista = [...nomes]
    .map(([cargo, nome]) => ({ cargo, nome, pessoas: pessoas.get(cargo) ?? 0, salario: valores.has(cargo) ? paraCentavos(valores.get(cargo)!.salario) : null, beneficios: paraCentavos(valores.get(cargo)?.beneficios ?? 0) }))
    .sort((a, b) => Number(b.pessoas > 0) - Number(a.pessoas > 0) || a.nome.localeCompare(b.nome, 'pt-BR'))
  const comQuadro = centros.filter((c) => quadro.some((q) => q.centro === c.centro))
  const custo = (centro: string) => somar(custos.filter((c) => c.centro === centro).map((c) => paraCentavos(c.orcado)))
  const ultimo = (centro: string) => somar(quadro.filter((q) => q.centro === centro).map((q) => q.quantidades[11]))

  return (
    <>
      {cabecalho}
      <Folha projeto={id} versao={versao.id} meses={mesesDoExercicio(ciclo.inicio)} cargos={lista} parametros={folha.parametros} contas={contas} edita={versao.status === 'em_elaboracao'} />
      <section className="cartao">
        <h2>Folha por centro de custo</h2>
        {comQuadro.length === 0 ? <p>Nenhum gestor informou o quadro de pessoal ainda.</p> : (
          <div className="rolagem">
            <table>
              <thead><tr><th scope="col">Centro de custo</th><th scope="col" className="num">Pessoas no fim do ano</th><th scope="col" className="num">Custo no ano (R$)</th><th scope="col">Matriz</th><th scope="col">Folha</th></tr></thead>
              <tbody>
                {comQuadro.map((c) => (
                  <tr key={c.centro}>
                    <td><span className="mono">{c.centro}</span> {c.finalidade}</td>
                    <td className="num">{ultimo(c.centro).toLocaleString('pt-BR')}</td>
                    <td className="num">{exibir(custo(c.centro), 'reais')}</td>
                    <td><span className={`etiqueta ${STATUS[c.status].cor}`}>{STATUS[c.status].nome}</span></td>
                    <td>{c.folha_pendente ? <span className="etiqueta amarelo">A valorizar</span> : <><span className="etiqueta verde">Valorizada</span>{c.folha_em && <span className="dica">{formatarDataHora(c.folha_em)}</span>}</>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
