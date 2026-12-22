import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Grade, type LinhaGrade } from '@/componentes/Grade'
import { historicoOrcamento, lerTudo, obterCiclo, obterProjeto, versaoOriginal } from '@/lib/consultas'
import { editavel, paraCentavos, STATUS, type Status } from '@/lib/dominio/orcamento'
import { formatarData, formatarDataHora } from '@/lib/dominio/projeto'
import { criarCliente, exigirSessao } from '@/lib/supabase/servidor'

export const metadata: Metadata = { title: 'Elaboração do centro de custo' }

type Centro = { centro: string; finalidade: string; gestor: string | null; suplente: string | null; status: Status }
type Linha = { conta: string; descricao: string; realizado_meses: number[]; realizado: number; proposta: number; meses: number[]; justificativa: string | null }

export default async function Pagina({ params }: { params: Promise<{ id: string; centro: string }> }) {
  const p = await params
  const codigo = decodeURIComponent(p.centro)
  const { podeEditar, email } = await exigirSessao()
  const projeto = await obterProjeto(p.id)
  const versao = versaoOriginal(projeto)
  const ciclo = await obterCiclo(versao.id)
  if (!ciclo) notFound()
  const sb = await criarCliente()
  const { data: centro, error } = await sb.from('orcamento_centros').select('centro, finalidade, gestor, suplente, status')
    .eq('versao_id', versao.id).eq('centro', codigo).maybeSingle<Centro>()
  if (error) throw new Error(error.message)
  if (!centro) notFound()

  const meu = [centro.gestor, centro.suplente].some((g) => g?.toLowerCase() === email.toLowerCase())
  const edita = versao.status === 'em_elaboracao' && editavel(centro.status) && (podeEditar || meu)
  const [linhas, contas, historico] = await Promise.all([
    lerTudo<Linha>((de, ate) => sb.from('orcamento_linhas').select('conta, descricao, realizado_meses, realizado, proposta, meses, justificativa')
      .eq('versao_id', versao.id).eq('centro', codigo).order('conta').range(de, ate).returns<Linha[]>()),
    edita
      ? lerTudo<{ codigo: string; descricao: string }>((de, ate) => sb.from('contas').select('codigo, descricao')
          .eq('importacao_id', ciclo.contas_id).eq('analitica', true).or('grupo.in.(custo,despesa),grupo.is.null').order('codigo').range(de, ate))
      : [],
    historicoOrcamento(versao.id, codigo, 100),
  ])
  const devolucao = centro.status === 'devolvido' || centro.status === 'em_preenchimento' ? historico.find((h) => h.evento === 'devolver') : undefined
  const grade: LinhaGrade[] = linhas.map((l) => ({
    ...l,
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
        projeto={p.id}
        versao={versao.id}
        centro={centro.centro}
        ano={projeto.ano_orcamento}
        inicio={ciclo.inicio}
        limite={ciclo.limite_variacao}
        unidade={projeto.unidade_monetaria}
        linhas={grade}
        contas={contas}
        edita={edita}
      />
    </>
  )
}
