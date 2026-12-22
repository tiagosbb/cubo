import type { Metadata } from 'next'
import Link from 'next/link'
import { BotaoAcao } from '@/componentes/BotaoAcao'
import { FormularioProjeto } from '@/componentes/FormularioProjeto'
import { Marca } from '@/componentes/Marca'
import { cargaVigente, listarEmpresas, obterIpca, obterProjeto } from '@/lib/consultas'
import { acumulado12Meses, acumuladoPorAno, MESES_IPCA } from '@/lib/dominio/ipca'
import { formatarData, formatarDataHora, formatarPercentual } from '@/lib/dominio/projeto'
import { CADASTROS, ESTRUTURA } from '@/lib/importacao/cadastros'
import { exigirControle } from '@/lib/supabase/servidor'
import { buscarIpcaNovamente } from '../acoes'

export const metadata: Metadata = { title: 'Abertura de projeto' }

type Props = { params: Promise<{ id: string }>; searchParams: Promise<{ salvo?: string }> }

export default async function Pagina({ params, searchParams }: Props) {
  const { id } = await params
  const { salvo } = await searchParams
  const { podeEditar } = await exigirControle(id)
  const projeto = await obterProjeto(id)
  const carga = await obterIpca(id)
  const ipca = carga?.data_base === projeto.data_base ? carga : null
  const valores = ipca?.ipca_valores ?? []
  const doze = acumulado12Meses(valores, projeto.data_base)
  const cadastros = await Promise.all(ESTRUTURA.map(async (c) => [c, await cargaVigente(id, c)] as const))
  const empresas = projeto.tipo_entidade === 'grupo' ? (await listarEmpresas(id)).length : null

  return (
    <FormularioProjeto projeto={projeto} somenteLeitura={!podeEditar || projeto.versoes.some((v) => v.status === 'congelada')}>
      {salvo === 'ok' && <p className="aviso ok" role="status">Projeto salvo. Próximo passo: <Link href={`/projetos/${id}/importacao/contas`}>importar o plano de contas</Link>.</p>}
      {salvo === 'sem-ipca' && !ipca && <p className="aviso atencao" role="status">Projeto salvo, mas o IPCA não foi gravado: o Banco Central não respondeu. Use o botão abaixo para tentar de novo.</p>}

      <section className="cartao">
        <h2>Pendências do projeto</h2>
        <ul className="pendencias">
          <li><Marca feita /> Dados gerais preenchidos</li>
          <li><Marca feita={valores.length === MESES_IPCA} /> IPCA: {valores.length} de {MESES_IPCA} meses gravados</li>
          {empresas !== null && (
            <li>
              <Marca feita={empresas > 1} />
              <span><Link href={`/projetos/${id}/societaria`}>Estrutura societária</Link>: {empresas === 0 ? 'não preenchida' : empresas === 1 ? '1 empresa' : `${empresas} empresas`}</span>
            </li>
          )}
          {cadastros.map(([c, imp]) => (
            <li key={c}>
              <Marca feita={!!imp} />
              <span>
                <Link href={`/projetos/${id}/importacao/${c}`}>{CADASTROS[c].titulo}</Link>
                {imp ? `: ${imp.linhas_validas.toLocaleString('pt-BR')} importados` : c === 'saldos' ? ': opcional, para partir do realizado do ano anterior' : c === 'cargos' ? ': opcional, para orçar a folha pelo quadro de pessoal' : ': não importado'}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="cartao">
        <h2>Fator inflacionário (IPCA)</h2>
        {ipca ? (
          <>
            <div>
              <span className="titulo" style={{ fontSize: 28, fontWeight: 700 }}>{doze === null ? '—' : formatarPercentual(doze)}</span>
              <span className="dica">
                {doze === null
                  ? 'O IPCA de algum dos 12 meses até a data-base ainda não foi publicado. Busque de novo após a divulgação.'
                  : `Acumulado de 12 meses até ${formatarData(projeto.data_base).slice(3)}. Vai corrigir a proposta inicial de ${projeto.ano_orcamento}.`}
              </span>
            </div>
            <div className="rolagem">
              <table>
                <thead><tr><th scope="col">Ano</th><th scope="col" className="num">IPCA acumulado</th></tr></thead>
                <tbody>
                  {acumuladoPorAno(valores).map((a) => (
                    <tr key={a.ano}><td>{a.ano}</td><td className="num">{formatarPercentual(a.variacao)}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <span className="dica">Banco Central, série 433. Buscado em {formatarDataHora(ipca.buscado_em)} por {ipca.buscado_por_email}. O valor gravado não muda sozinho. O acumulado é calculado das variações mensais e pode diferir em 0,01 ponto do divulgado pelo IBGE.</span>
          </>
        ) : (
          <p>Ainda não há IPCA gravado para a data-base {formatarData(projeto.data_base)}.</p>
        )}
        {podeEditar && <BotaoAcao acao={buscarIpcaNovamente.bind(null, id)}>{ipca ? 'Buscar novamente' : 'Buscar IPCA'}</BotaoAcao>}
      </section>
    </FormularioProjeto>
  )
}
