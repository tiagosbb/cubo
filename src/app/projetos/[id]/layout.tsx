import { Casca } from '@/componentes/Casca'
import { obterProjeto } from '@/lib/consultas'
import { formatarData, SIGLA_UNIDADE } from '@/lib/dominio/projeto'
import { exigirSessao } from '@/lib/supabase/servidor'

export default async function Layout({ children, params }: { children: React.ReactNode; params: Promise<{ id: string }> }) {
  const sessao = await exigirSessao()
  const p = await obterProjeto((await params).id)
  return (
    <Casca
      email={sessao.email}
      organizacao={sessao.tenant.nome}
      perfil={sessao.perfil}
      projetoId={p.id}
      topo={
        <>
          <strong>{p.nome}</strong>
          <span aria-hidden="true">/</span>
          <span>Orçamento {p.ano_orcamento}</span>
          <span className="etiqueta roxo">Versão: {p.versoes.find((v) => v.tipo === 'original')?.nome}</span>
          <span className="etiqueta azul">Data-base {formatarData(p.data_base)}</span>
          <span className="etiqueta">{SIGLA_UNIDADE[p.unidade_monetaria]}</span>
        </>
      }
    >
      {children}
    </Casca>
  )
}
