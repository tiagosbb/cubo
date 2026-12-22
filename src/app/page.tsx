import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Casca } from '@/componentes/Casca'
import { FormularioSimples } from '@/componentes/FormularioSimples'
import { formatarData } from '@/lib/dominio/projeto'
import { criarCliente, inicioDoPerfil, obterSessao, PERFIS, type Perfil } from '@/lib/supabase/servidor'
import { aceitarConvite, criarOrganizacao } from './acoes'

export default async function Pagina() {
  const sessao = await obterSessao()
  if (!sessao) redirect('/entrar')
  if (!sessao.tenant) {
    const { data: convites, error } = await (await criarCliente()).rpc('meus_convites')
    if (error) throw new Error(error.message)
    return (
      <div className="entrada-pagina">
        <div className="cartao">
          {(convites as { tenant_id: string; organizacao: string; perfil: Perfil }[]).map((c) => (
            <FormularioSimples key={c.tenant_id} acao={aceitarConvite} botao={`Entrar em ${c.organizacao}`}>
              <input type="hidden" name="tenant" value={c.tenant_id} />
              <h1>Você recebeu um convite</h1>
              <p><strong>{c.organizacao}</strong> deu a você o acesso de {PERFIS[c.perfil]}.</p>
            </FormularioSimples>
          ))}
          <h1>{convites.length > 0 ? 'Ou crie outra organização' : 'Sua organização'}</h1>
          <p>Os projetos e dados ficam separados por organização. Você será o administrador dela.</p>
          <FormularioSimples acao={criarOrganizacao} botao="Continuar">
            <div className="campo">
              <label htmlFor="nome">Nome da organização</label>
              <input id="nome" name="nome" className="entrada" maxLength={200} required />
            </div>
          </FormularioSimples>
        </div>
      </div>
    )
  }

  const { data: projetos, error } = await (await criarCliente())
    .from('projetos')
    .select('id, nome, tipo_entidade, ano_orcamento, data_base')
    .order('criado_em', { ascending: false })
    .returns<{ id: string; nome: string; tipo_entidade: string; ano_orcamento: number; data_base: string }[]>()
  if (error) throw new Error(error.message)

  return (
    <Casca email={sessao.email} organizacao={sessao.tenant.nome} perfil={sessao.perfil}>
      <div className="cabecalho">
        <div>
          <h1>Projetos</h1>
          <p>Cada projeto é um ciclo de orçamento anual de uma empresa ou de um grupo.</p>
        </div>
        {sessao.podeEditar && <Link className="botao p" href="/projetos/novo">Abrir projeto</Link>}
      </div>
      {projetos.length === 0 ? (
        <div className="cartao"><p>{sessao.podeEditar ? 'Nenhum projeto ainda. Abra o primeiro para cadastrar a entidade e importar as estruturas.' : 'Nenhum projeto ainda.'}</p></div>
      ) : (
        <div className="rolagem">
          <table>
            <thead><tr><th scope="col">Projeto</th><th scope="col">Entidade</th><th scope="col">Orçamento</th><th scope="col">Data-base</th></tr></thead>
            <tbody>
              {projetos.map((p) => (
                <tr key={p.id}>
                  <td><Link href={inicioDoPerfil(p.id, sessao.perfil)}>{p.nome}</Link></td>
                  <td>{p.tipo_entidade === 'grupo' ? 'Grupo empresarial' : 'Empresa'}</td>
                  <td>{p.ano_orcamento}</td>
                  <td>{formatarData(p.data_base)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Casca>
  )
}
