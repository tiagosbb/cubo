import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { BotaoAcao } from '@/componentes/BotaoAcao'
import { Casca } from '@/componentes/Casca'
import { FormularioSimples } from '@/componentes/FormularioSimples'
import { lerTudo } from '@/lib/consultas'
import { formatarDataHora } from '@/lib/dominio/projeto'
import { criarCliente, exigirSessao, PERFIS, type Perfil } from '@/lib/supabase/servidor'
import { convidar, excluirConvite, mudarPerfil, removerUsuario } from './acoes'

export const metadata: Metadata = { title: 'Usuários' }

type Membro = { usuario_id: string; email: string; perfil: Perfil }
type Convite = { email: string; perfil: Perfil; criado_em: string }

const DESCRICOES: [Perfil, string][] = [
  ['gestor', 'preenche e submete só os centros de custo em que é gestor ou suplente'],
  ['rh', 'vê os quadros de pessoal, informa salários e valoriza a folha'],
  ['controladoria', 'importa a estrutura, abre o ciclo e revisa'],
  ['aprovador', 'vê tudo e aprova a versão final'],
  ['consulta', 'só vê'],
]

export default async function Pagina() {
  const sessao = await exigirSessao()
  if (sessao.perfil !== 'administrador') redirect('/')
  const sb = await criarCliente()
  const [membros, convites] = await Promise.all([
    lerTudo<Membro>((de, ate) => sb.from('membros').select('usuario_id, email, perfil').order('email').range(de, ate).returns<Membro[]>()),
    lerTudo<Convite>((de, ate) => sb.from('convites').select('email, perfil, criado_em').order('email').range(de, ate).returns<Convite[]>()),
  ])
  const opcoes = Object.entries(PERFIS).map(([k, n]) => <option key={k} value={k}>{n}</option>)

  return (
    <Casca email={sessao.email} organizacao={sessao.tenant.nome} perfil={sessao.perfil}>
      <div className="cabecalho">
        <div><h1>Usuários</h1><p>Quem acessa {sessao.tenant.nome} e o que cada pessoa pode fazer.</p></div>
      </div>
      <div className="colunas">
        <section className="principal cartao">
          <h2>Pessoas com acesso</h2>
          <div className="rolagem">
            <table>
              <thead><tr><th scope="col">E-mail</th><th scope="col">Perfil</th><th scope="col"><span className="escondido">Ações</span></th></tr></thead>
              <tbody>
                {membros.map((m) => (
                  <tr key={m.usuario_id}>
                    <td>{m.email}</td>
                    {m.email === sessao.email ? <><td>{PERFIS[m.perfil]}</td><td>Você</td></> : (
                      <>
                        <td>
                          <FormularioSimples acao={mudarPerfil.bind(null, m.usuario_id)} botao="Salvar">
                            <select name="perfil" className="entrada" aria-label={`Perfil de ${m.email}`} key={m.perfil} defaultValue={m.perfil}>{opcoes}</select>
                          </FormularioSimples>
                        </td>
                        <td><BotaoAcao acao={removerUsuario.bind(null, m.usuario_id)} confirmar="Confirmar">Tirar acesso</BotaoAcao></td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {convites.length > 0 && (
            <>
              <h2>Convites à espera do primeiro acesso</h2>
              <div className="rolagem">
                <table>
                  <thead><tr><th scope="col">E-mail</th><th scope="col">Perfil</th><th scope="col">Desde</th><th scope="col"><span className="escondido">Ações</span></th></tr></thead>
                  <tbody>
                    {convites.map((c) => (
                      <tr key={c.email}><td>{c.email}</td><td>{PERFIS[c.perfil]}</td><td>{formatarDataHora(c.criado_em)}</td><td><BotaoAcao acao={excluirConvite.bind(null, c.email)} confirmar="Confirmar">Cancelar convite</BotaoAcao></td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
        <aside className="lado cartao">
          <h2>Convidar pessoa</h2>
          <FormularioSimples acao={convidar} botao="Liberar acesso">
            <div className="campo"><label htmlFor="email">E-mail</label><input id="email" name="email" type="email" className="entrada" required /></div>
            <div className="campo"><label htmlFor="perfil">Perfil</label><select id="perfil" name="perfil" className="entrada" defaultValue="rh">{opcoes}</select></div>
          </FormularioSimples>
          <span className="dica" style={{ margin: 0 }}>Os gestores dos centros de custo também são convidados pelo aviso da Elaboração.</span>
          <ul className="historico">{DESCRICOES.map(([p, d]) => <li key={p}><strong>{PERFIS[p]}</strong>: {d}.</li>)}</ul>
        </aside>
      </div>
    </Casca>
  )
}
