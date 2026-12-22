import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { Casca } from '@/componentes/Casca'
import { FormularioProjeto } from '@/componentes/FormularioProjeto'
import { exigirSessao } from '@/lib/supabase/servidor'

export const metadata: Metadata = { title: 'Abertura de projeto' }

export default async function Pagina() {
  const sessao = await exigirSessao()
  if (!sessao.podeEditar) redirect('/')
  return (
    <Casca email={sessao.email} organizacao={sessao.tenant.nome} perfil={sessao.perfil}>
      <FormularioProjeto>
        <section className="cartao escuro">
          <h2>Ao salvar</h2>
          <ol>
            <li>Busca e grava o IPCA mensal dos 120 meses até a data-base (série 433 do Banco Central).</li>
            <li>Cria a versão Orçamento original como rascunho.</li>
            <li>Libera a importação do plano de contas, dos centros de custo e das unidades de negócio.</li>
          </ol>
        </section>
      </FormularioProjeto>
    </Casca>
  )
}
