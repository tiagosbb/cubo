import type { Metadata } from 'next'
import Link from 'next/link'
import { Societaria } from '@/componentes/Societaria'
import { listarEmpresas, obterProjeto } from '@/lib/consultas'
import { formatarCnpj } from '@/lib/dominio/cnpj'
import { montarOrganograma } from '@/lib/dominio/societaria'
import { exigirControle } from '@/lib/supabase/servidor'

export const metadata: Metadata = { title: 'Estrutura societária' }

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { podeEditar } = await exigirControle(id)
  const projeto = await obterProjeto(id)
  if (projeto.tipo_entidade === 'empresa')
    return (
      <>
        <div className="cabecalho"><div><h1>Estrutura societária</h1></div></div>
        <section className="cartao">
          <h2>Não se aplica a este projeto</h2>
          <p>
            O organograma existe só para grupos empresariais, e este projeto foi aberto como Empresa.
            Se houver controladora e investidas, troque o tipo de entidade para Grupo Empresarial na <Link href={`/projetos/${id}`}>abertura do projeto</Link>.
          </p>
        </section>
      </>
    )
  return (
    <Societaria
      projeto={id}
      empresas={montarOrganograma(await listarEmpresas(id))}
      combinada={projeto.tipo_demonstracao === 'combinada'}
      sugestao={{ nome: projeto.nome, cnpj: formatarCnpj(projeto.cnpj ?? '') }}
      podeEditar={podeEditar && !projeto.versoes.some((v) => v.status === 'congelada')}
    />
  )
}
