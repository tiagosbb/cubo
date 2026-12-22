import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { Assistente } from '@/componentes/Assistente'
import { Marca } from '@/componentes/Marca'
import { TabelaRegistros } from '@/componentes/TabelaRegistros'
import { cargaVigente, obterProjeto } from '@/lib/consultas'
import { CADASTROS, ehCadastro, type Cadastro } from '@/lib/importacao/cadastros'
import type { Registro } from '@/lib/importacao/validacao'
import { criarCliente, exigirSessao } from '@/lib/supabase/servidor'

export const metadata: Metadata = { title: 'Importação' }

const TABELAS = { contas: 'contas', centros: 'centros_custo', unidades: 'unidades_negocio' } as const
const LINHAS_VISIVEIS = 300

export default async function Pagina({ params }: { params: Promise<{ id: string; cadastro: string }> }) {
  const { id, cadastro } = await params
  if (!ehCadastro(cadastro)) notFound()
  const { podeEditar } = await exigirSessao()
  const projeto = await obterProjeto(id)
  const vigentes = await Promise.all((Object.keys(CADASTROS) as Cadastro[]).map(async (c) => [c, await cargaVigente(id, c)] as const))
  const vigente = vigentes.find(([c]) => c === cadastro)?.[1]
  const def = CADASTROS[cadastro]

  let registros: Registro[] = []
  if (vigente) {
    const { data, error } = await (await criarCliente())
      .from(TABELAS[cadastro]).select('*').eq('importacao_id', vigente.id).order('codigo').limit(LINHAS_VISIVEIS)
    if (error) throw new Error(error.message)
    registros = data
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
                <small>{carga ? `Versão ${carga.versao} · ${contar(carga.linhas_validas, c)}` : 'Pendente'}</small>
              </span>
            </Link>
          ))}
          {['Saldos por centro de custo', 'Contratos dos CCs', 'Outras dimensões'].map((t) => (
            <span className="item" key={t} style={{ color: '#475569' }}><span style={{ width: 16 }} /><span>{t}<small>Em breve</small></span></span>
          ))}
        </nav>
        <div className="principal pilha">
          {podeEditar && !projeto.versoes.some((v) => v.status === 'congelada') && (
            <Assistente key={cadastro} projeto={id} cadastro={cadastro} versaoVigente={vigente?.versao ?? null} />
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
