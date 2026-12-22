import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Assistente } from '@/componentes/Assistente'
import { Marca } from '@/componentes/Marca'
import { saldo, TabelaRegistros } from '@/componentes/TabelaRegistros'
import { cargaVigente, lerTudo, obterProjeto, resumoSaldos, TABELAS, type ResumoSaldo } from '@/lib/consultas'
import { CADASTROS, ehCadastro, type Cadastro } from '@/lib/importacao/cadastros'
import type { Registro } from '@/lib/importacao/validacao'
import { criarCliente, exigirControle } from '@/lib/supabase/servidor'

export const metadata: Metadata = { title: 'Importação' }

const LINHAS_VISIVEIS = 300

export default async function Pagina({ params }: { params: Promise<{ id: string; cadastro: string }> }) {
  const { id, cadastro } = await params
  if (!ehCadastro(cadastro)) notFound()
  const { podeEditar } = await exigirControle(id)
  const projeto = await obterProjeto(id)
  const vigentes = await Promise.all((Object.keys(CADASTROS) as Cadastro[]).map(async (c) => [c, await cargaVigente(id, c)] as const))
  const vigente = vigentes.find(([c]) => c === cadastro)?.[1]
  const def = CADASTROS[cadastro]

  let registros: Registro[] = []
  let resumo: ResumoSaldo[] = []
  const finalidades = new Map<string, string>()
  if (vigente) {
    const sb = await criarCliente()
    const mensal = cadastro === 'saldos' || cadastro === 'realizado'
    const ordem = mensal ? ['conta', 'centro', 'mes'] : ['codigo']
    const consulta = sb.from(TABELAS[cadastro]).select('*').eq('importacao_id', vigente.id).limit(LINHAS_VISIVEIS)
    const { data, error } = await ordem.reduce((q, coluna) => q.order(coluna), consulta)
    if (error) throw new Error(error.message)
    registros = data
    const centros = vigentes.find(([c]) => c === 'centros')?.[1]
    if (mensal) {
      resumo = await resumoSaldos(vigente.id)
      if (centros)
        for (const c of await lerTudo<{ codigo: string; finalidade: string }>((de, ate) =>
          sb.from('centros_custo').select('codigo, finalidade').eq('importacao_id', centros.id).order('codigo').range(de, ate)))
          finalidades.set(c.codigo, c.finalidade)
    }
  }

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Importação</h1>
          <p>Envie uma planilha Excel ou CSV exportada de qualquer ERP. O sistema reconhece as colunas, valida e mostra os erros antes de gravar.</p>
        </div>
        <div className="acoes">
          <a className="botao" href={`/api/modelos/${cadastro}`} download>Baixar modelo padrão</a>
          <Link className="botao" href={`/projetos/${id}/importacao/historico`}>Ver histórico de cargas</Link>
        </div>
      </div>
      <div className="colunas">
        <nav aria-label="Cadastros" className="cartao cadastros lado">
          {vigentes.map(([c, carga]) => (
            <Link key={c} href={`/projetos/${id}/importacao/${c}`} aria-current={c === cadastro ? 'page' : undefined}>
              <Marca feita={!!carga} />
              <span>
                {CADASTROS[c].titulo}
                <small>{carga ? `Versão ${carga.versao} · ${contar(carga.linhas_validas, c)}` : c === 'saldos' || c === 'cargos' ? 'Opcional' : c === 'realizado' ? 'Durante o ano orçado' : 'Pendente'}</small>
              </span>
            </Link>
          ))}
          {['Contratos dos CCs', 'Outras dimensões'].map((t) => (
            <span className="item" key={t} style={{ color: '#475569' }}><span style={{ width: 16 }} /><span>{t}<small>Em breve</small></span></span>
          ))}
        </nav>
        <div className="principal pilha">
          {podeEditar && (cadastro === 'realizado' || !projeto.versoes.some((v) => v.status === 'congelada')) && (
            <Assistente key={cadastro} projeto={id} cadastro={cadastro} versaoVigente={vigente?.versao ?? null} />
          )}
          {resumo.length > 0 && (
            <section className="cartao">
              <h2>Total por centro de custo</h2>
              <div className="rolagem alta" tabIndex={0}>
                <table>
                  <thead><tr><th scope="col">Centro de custo</th><th scope="col" className="num">Contas</th><th scope="col" className="num">Meses</th><th scope="col" className="num">Total (R$)</th></tr></thead>
                  <tbody>
                    {resumo.map((r) => (
                      <tr key={r.centro}>
                        <td><span className="mono">{r.centro}</span> {finalidades.get(r.centro) ?? '(fora do cadastro vigente)'}</td>
                        <td className="num">{r.contas}</td><td className="num">{r.meses}</td><td className="num">{saldo(r.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {vigente && (
            <section className="cartao">
              <div className="entre">
                <h2>{def.titulo} vigente</h2>
                <span className="etiqueta verde">Versão {vigente.versao} · {contar(vigente.linhas_validas, cadastro)}</span>
              </div>
              <TabelaRegistros cadastro={cadastro} registros={registros} />
              {vigente.linhas_validas > registros.length && <span className="dica">Mostrando as primeiras {registros.length}.</span>}
            </section>
          )}
        </div>
      </div>
    </>
  )
}

function contar(n: number, cadastro: Cadastro) {
  return `${n.toLocaleString('pt-BR')} ${n === 1 ? CADASTROS[cadastro].singular : CADASTROS[cadastro].plural}`
}
