import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { Grade, type LinhaGrade } from '@/componentes/Grade'
import { Quadro } from '@/componentes/Quadro'
import { contasOrcaveis, historicoOrcamento, lerQuadro, linhasDoCentro, listarCargos, obterCiclo, obterProjeto, versaoOriginal } from '@/lib/consultas'
import { editavel, paraCentavos, STATUS, type Status } from '@/lib/dominio/orcamento'
import { formatarData, formatarDataHora } from '@/lib/dominio/projeto'
import { criarCliente, exigirSessao } from '@/lib/supabase/servidor'

export const metadata: Metadata = { title: 'Elaboração do centro de custo' }

type Centro = { centro: string; finalidade: string; gestor: string | null; suplente: string | null; status: Status; folha_pendente: boolean; folha_em: string | null }

export default async function Pagina({ params }: { params: Promise<{ id: string; centro: string }> }) {
  const p = await params
  const codigo = decodeURIComponent(p.centro)
  const { podeEditar, email, perfil } = await exigirSessao()
  const projeto = await obterProjeto(p.id)
  const versao = versaoOriginal(projeto)
  const ciclo = await obterCiclo(versao.id)
  if (!ciclo) notFound()
  const sb = await criarCliente()
  const { data: centro, error } = await sb.from('orcamento_centros').select('centro, finalidade, gestor, suplente, status, folha_pendente, folha_em')
    .eq('versao_id', versao.id).eq('centro', codigo).maybeSingle<Centro>()
  if (error) throw new Error(error.message)
  if (!centro) notFound()

  const meu = [centro.gestor, centro.suplente].some((g) => g?.toLowerCase() === email.toLowerCase())
  if (perfil === 'rh' && !meu) redirect(`/projetos/${p.id}/folha`)
  const edita = versao.status === 'em_elaboracao' && editavel(centro.status) && (podeEditar || meu)
  const [linhas, contas, historico, quadro, cargos] = await Promise.all([
    linhasDoCentro(versao.id, codigo),
    contasOrcaveis(versao.id),
    historicoOrcamento(versao.id, codigo, 100),
    lerQuadro(versao.id, codigo),
    edita ? listarCargos(p.id) : [],
  ])
  const devolucao = centro.status === 'devolvido' || centro.status === 'em_preenchimento' ? historico.find((h) => h.evento === 'devolver') : undefined
  // Vale o nome do plano de contas atual, que pode ter mudado depois que a conta foi marcada.
  const nomes = new Map(contas.map((c) => [c.codigo, c.descricao]))
  const grade: LinhaGrade[] = linhas.map((l) => ({
    ...l,
    descricao: nomes.get(l.conta) ?? l.descricao,
    realizado: paraCentavos(l.realizado), proposta: paraCentavos(l.proposta),
    realizado_meses: l.realizado_meses.map(paraCentavos), meses: l.meses.map(paraCentavos), justificativa: l.justificativa ?? '',
  }))

  return (
    <>
      <div className="cabecalho">
        <div>
          <Link href={`/projetos/${p.id}/elaboracao`}>Todos os centros de custo</Link>
          <h1>{centro.centro} {centro.finalidade}</h1>
          <p>Gestor: {centro.gestor ?? 'não informado'}{centro.suplente && ` · Suplente: ${centro.suplente}`}</p>
        </div>
        <div className="acoes">
          <span className={`etiqueta ${STATUS[centro.status].cor}`}>{STATUS[centro.status].nome}</span>
          <span className="etiqueta amarelo">Prazo {formatarData(ciclo.prazo)}</span>
        </div>
      </div>
      {devolucao && (
        <p className="aviso atencao"><strong>Devolvido por {devolucao.usuario_email} em {formatarDataHora(devolucao.criado_em)}:</strong> {devolucao.comentario}</p>
      )}
      <Grade
        key={centro.folha_em ?? 'sem-folha'}
        projeto={p.id}
        versao={versao.id}
        centro={centro.centro}
        ano={projeto.ano_orcamento}
        inicio={ciclo.inicio}
        limite={ciclo.limite_variacao}
        historico={ciclo.saldos_id !== null}
        linhas={grade}
        contas={contas}
        edita={edita}
      />
      {(quadro.length > 0 || edita) && (
        <Quadro
          projeto={p.id}
          versao={versao.id}
          centro={centro.centro}
          inicio={ciclo.inicio}
          linhas={quadro}
          cargos={cargos}
          edita={edita}
          situacao={quadro.length === 0 ? null : centro.folha_pendente ? 'pendente' : centro.folha_em}
        />
      )}
    </>
  )
}
