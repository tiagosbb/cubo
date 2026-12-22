import type { Metadata } from 'next'
import Link from 'next/link'
import { desfazerCarga } from '@/app/projetos/acoes'
import { BotaoAcao } from '@/componentes/BotaoAcao'
import { listarCargas } from '@/lib/consultas'
import { formatarDataHora } from '@/lib/dominio/projeto'
import { CADASTROS } from '@/lib/importacao/cadastros'
import { exigirControle } from '@/lib/supabase/servidor'

export const metadata: Metadata = { title: 'Histórico de cargas' }

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const { podeEditar } = await exigirControle(id)
  const cargas = await listarCargas(id)
  const vigentes = new Map<string, number>()
  for (const c of cargas) if (c.status === 'confirmada') vigentes.set(c.cadastro, Math.max(c.versao, vigentes.get(c.cadastro) ?? 0))

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Histórico de cargas</h1>
          <p>Desfazer a carga vigente traz de volta a versão anterior da estrutura. Nada é apagado.</p>
        </div>
        <Link className="botao" href={`/projetos/${id}/importacao/contas`}>Voltar à importação</Link>
      </div>
      {cargas.length === 0 ? <div className="cartao"><p>Nenhuma carga ainda.</p></div> : (
        <div className="rolagem">
          <table>
            <thead>
              <tr>
                <th scope="col">Cadastro</th><th scope="col">Versão</th><th scope="col">Arquivo</th><th scope="col">Enviado</th>
                <th scope="col" className="num">Gravadas</th><th scope="col" className="num">Erros</th><th scope="col">Situação</th><th scope="col"><span className="escondido">Ações</span></th>
              </tr>
            </thead>
            <tbody>
              {cargas.map((c) => {
                const vigente = c.status === 'confirmada' && vigentes.get(c.cadastro) === c.versao
                return (
                  <tr key={c.id}>
                    <td>{CADASTROS[c.cadastro].titulo}</td>
                    <td>{c.versao}</td>
                    <td>{c.arquivo}<span className="dica">aba {c.aba}</span></td>
                    <td>{formatarDataHora(c.criado_em)}<span className="dica">{c.criado_por_email}</span></td>
                    <td className="num">{c.linhas_validas.toLocaleString('pt-BR')} de {c.total_linhas.toLocaleString('pt-BR')}</td>
                    <td className="num">{c.erros}</td>
                    <td>
                      {vigente ? <span className="etiqueta verde">Vigente</span> : c.status === 'desfeita' ? <span className="etiqueta vermelho">Desfeita</span> : <span className="etiqueta">Substituída</span>}
                      {c.desfeita_em && <span className="dica">{formatarDataHora(c.desfeita_em)} · {c.desfeita_por_email}</span>}
                    </td>
                    <td>{vigente && podeEditar && <BotaoAcao acao={desfazerCarga.bind(null, id, c.id)} confirmar="Confirmar">Desfazer</BotaoAcao>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
