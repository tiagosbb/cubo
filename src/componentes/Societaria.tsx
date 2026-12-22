'use client'

import { useState, useTransition } from 'react'
import { excluirEmpresa, salvarEmpresa, type Resposta } from '@/app/projetos/[id]/societaria/acoes'
import { formatarCnpj } from '@/lib/dominio/cnpj'
import { formatarPercentual } from '@/lib/dominio/projeto'
import { admiteIntegral, METODOS, RELACOES, type EntradaEmpresa, type Posicao, type Relacao } from '@/lib/dominio/societaria'
import { BotaoAcao } from './BotaoAcao'

type Props = { projeto: string; empresas: Posicao[]; combinada: boolean; sugestao: { nome: string; cnpj: string }; podeEditar: boolean }

const LARGURA = 220
const ALTURA = 84
const PASSO_X = 250
const PASSO_Y = 150

export function Societaria({ projeto, empresas, combinada, sugestao, podeEditar }: Props) {
  // null: painel fechado; 'nova': cadastro; senão, o id da empresa aberta.
  const [aberta, setAberta] = useState<string | null>(empresas.length ? null : 'nova')
  const [salva, setSalva] = useState<string>()
  const topo = empresas.filter((e) => e.vinculos.length === 0)
  const atual = empresas.find((e) => e.id === aberta)
  const papel = (e: Posicao) => {
    if (e.vinculos.length === 0) return combinada ? 'Sob controle comum' : 'Controladora final'
    const v = e.vinculos.toSorted((a, b) => b.capital_total - a.capital_total)[0]
    return `${RELACOES[v.relacao]} · ${v.metodo === 'integral' ? 'Integral' : 'Equivalência'}`
  }
  const abrir = (id: string | null) => {
    setSalva(undefined)
    setAberta(id)
  }

  return (
    <>
      <div className="cabecalho">
        <div>
          <h1>Estrutura societária</h1>
          <p>Cadastre as empresas do grupo e quem investe em cada uma. A participação efetiva é calculada automaticamente.</p>
        </div>
        {podeEditar && empresas.length > 0 && <button type="button" className="botao p" onClick={() => abrir('nova')}>Adicionar empresa</button>}
      </div>
      {salva && <p className="aviso ok" role="status">{salva}</p>}
      {!combinada && topo.length > 1 && (
        <p className="aviso atencao">Há {topo.length} empresas sem investidora ({topo.map((e) => e.nome).join(', ')}). A demonstração consolidada espera uma única controladora final: informe quem investe nas demais.</p>
      )}
      <div className="colunas">
        <section className="cartao principal">
          <div className="entre">
            <h2>Organograma</h2>
            <div className="legenda">
              <span><i />Integral</span>
              <span><i className="tracejada" />Equivalência patrimonial</span>
            </div>
          </div>
          {empresas.length === 0 ? <p>Nenhuma empresa cadastrada. Comece pela {combinada ? 'primeira entidade do grupo' : 'controladora'}.</p> : (
            <Organograma empresas={empresas} papel={papel} aberta={aberta} aoAbrir={abrir} />
          )}
        </section>
        {(atual || (podeEditar && aberta === 'nova')) && (
          <Formulario
            key={aberta}
            projeto={projeto}
            empresa={atual}
            empresas={empresas}
            inicial={empresas.length === 0 ? sugestao : { nome: '', cnpj: '' }}
            podeEditar={podeEditar}
            aoFechar={() => abrir(null)}
            aoSalvar={(mensagem) => { setAberta(null); setSalva(mensagem) }}
          />
        )}
      </div>
      {empresas.length > 0 && (
        <section className="pilha" style={{ gap: 12 }}>
          <h2>Empresas do grupo</h2>
          <div className="rolagem">
            <table>
              <thead>
                <tr>
                  <th scope="col">Empresa</th><th scope="col">CNPJ</th><th scope="col">Investidora</th><th scope="col" className="num">% total</th>
                  <th scope="col" className="num">% votante</th><th scope="col">Relação</th><th scope="col">Método</th><th scope="col" className="num">Part. efetiva</th>
                </tr>
              </thead>
              <tbody>
                {empresas.toSorted((a, b) => a.nivel - b.nivel || a.coluna - b.coluna).flatMap((e) =>
                  (e.vinculos.length ? e.vinculos : [null]).map((v, i) => (
                    <tr key={`${e.id}-${v?.investidora_id}`}>
                      <td>{i === 0 && <button type="button" className="ligacao" onClick={() => abrir(e.id)}>{e.nome}</button>}</td>
                      <td>{i === 0 && (e.cnpj ? formatarCnpj(e.cnpj) : '—')}</td>
                      <td>{v ? empresas.find((x) => x.id === v.investidora_id)?.nome : '—'}</td>
                      <td className="num">{v ? pct(v.capital_total) : '—'}</td>
                      <td className="num">{v ? pct(v.capital_votante) : '—'}</td>
                      <td>{v ? RELACOES[v.relacao] : papel(e)}</td>
                      <td>{v ? METODOS[v.metodo] : '—'}</td>
                      <td className="num">{i === 0 && <strong>{pct(e.efetiva)}</strong>}</td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  )
}

const pct = (n: number) => formatarPercentual(n)

function Organograma({ empresas, papel, aberta, aoAbrir }: { empresas: Posicao[]; papel: (e: Posicao) => string; aberta: string | null; aoAbrir: (id: string) => void }) {
  const x = (e: Posicao) => e.coluna * PASSO_X
  const y = (e: Posicao) => e.nivel * PASSO_Y
  const largura = Math.max(...empresas.map(x)) + LARGURA
  const altura = Math.max(...empresas.map(y)) + ALTURA
  const ligacoes = empresas.flatMap((e) => e.vinculos.map((v) => ({ v, de: empresas.find((i) => i.id === v.investidora_id)!, para: e })))
  return (
    <div className="organograma" tabIndex={0}>
      <div style={{ position: 'relative', width: largura, height: altura, margin: '0 auto' }}>
        <svg width={largura} height={altura} aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
          {ligacoes.map(({ v, de, para }) => {
            const [x1, x2] = [x(de) + LARGURA / 2, x(para) + LARGURA / 2]
            const meio = y(para) - 40
            return <path key={`${de.id}-${para.id}`} d={`M${x1} ${y(de) + ALTURA}V${meio}H${x2}V${y(para)}`} fill="none" stroke="#94a3b8" strokeWidth="2" strokeDasharray={v.metodo === 'integral' ? undefined : '6 5'} />
          })}
        </svg>
        {ligacoes.map(({ v, de, para }) => {
          // Com várias investidoras, os percentuais ficam lado a lado, na ordem em que elas aparecem no desenho.
          const lado = ligacoes.filter((l) => l.para === para).toSorted((a, b) => a.de.coluna - b.de.coluna)
          const ordem = lado.findIndex((l) => l.v === v) - (lado.length - 1) / 2
          return <span key={`${de.id}-${para.id}`} className="participacao" title={`${de.nome} em ${para.nome}`} style={{ left: x(para) + LARGURA / 2 + ordem * 76, top: y(para) - 20 }}>{pct(v.capital_total)}</span>
        })}
        {empresas.map((e) => (
          <button key={e.id} type="button" className={`empresa${e.vinculos.length ? '' : ' raiz'}`} aria-pressed={aberta === e.id} onClick={() => aoAbrir(e.id)} style={{ left: x(e), top: y(e), width: LARGURA, height: ALTURA }}>
            <strong title={e.nome}>{e.nome}</strong>
            <span>{papel(e)}</span>
            <b>Efetiva: {pct(e.efetiva)}</b>
          </button>
        ))}
      </div>
    </div>
  )
}

type PropsFormulario = {
  projeto: string; empresa?: Posicao; empresas: Posicao[]; inicial: { nome: string; cnpj: string }
  podeEditar: boolean; aoFechar: () => void; aoSalvar: (mensagem: string) => void
}

const texto = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 4 })

function Formulario({ projeto, empresa, empresas, inicial, podeEditar, aoFechar, aoSalvar }: PropsFormulario) {
  const [d, setD] = useState<EntradaEmpresa>(() =>
    empresa
      ? {
          nome: empresa.nome,
          cnpj: formatarCnpj(empresa.cnpj ?? ''),
          vinculos: empresa.vinculos.map((v) => ({ ...v, capital_total: texto(v.capital_total), capital_votante: texto(v.capital_votante), data_aquisicao: v.data_aquisicao ?? '' })),
        }
      : { ...inicial, vinculos: empresas.length ? [vinculoNovo(empresas.length === 1 ? empresas[0].id : '')] : [] },
  )
  const [r, setR] = useState<Resposta>({})
  const [salvando, iniciar] = useTransition()
  const investidoras = empresas.filter((e) => e.id !== empresa?.id)
  const mudarVinculo = (i: number, novo: Partial<EntradaEmpresa['vinculos'][number]>) =>
    setD((a) => ({ ...a, vinculos: a.vinculos.map((v, n) => (n === i ? { ...v, ...novo } : v)) }))
  const erro = (campo: string) => r.campos?.[campo] && <span className="erro">{r.campos[campo]}</span>

  const salvar = (e: React.FormEvent) => {
    e.preventDefault()
    iniciar(async () => {
      try {
        const resposta = await salvarEmpresa(projeto, empresa?.id ?? null, d)
        setR(resposta)
        if (!resposta.erro) aoSalvar(`${d.nome.trim()} salva na estrutura.`)
      } catch {
        setR({ erro: 'Não foi possível salvar. Verifique sua conexão e tente de novo.' })
      }
    })
  }

  return (
    <aside className="cartao lado">
      <div className="entre">
        <h2>{empresa ? empresa.nome : 'Nova empresa'}</h2>
        {empresas.length > 0 && <button type="button" className="botao" onClick={aoFechar}>Fechar</button>}
      </div>
      <form onSubmit={salvar} noValidate>
        <fieldset disabled={!podeEditar || salvando} className="pilha" style={{ border: 0, margin: 0, padding: 0, gap: 14, minWidth: 0 }}>
          <div className="campo">
            <label htmlFor="e-nome">Empresa</label>
            <input id="e-nome" className="entrada" maxLength={200} value={d.nome} aria-invalid={!!r.campos?.nome} onChange={(e) => setD({ ...d, nome: e.target.value })} />
            {erro('nome')}
          </div>
          <div className="campo">
            <label htmlFor="e-cnpj">CNPJ (opcional)</label>
            <input id="e-cnpj" className="entrada" placeholder="00.000.000/0000-00" value={d.cnpj} aria-invalid={!!r.campos?.cnpj} onChange={(e) => setD({ ...d, cnpj: formatarCnpj(e.target.value) })} />
            {erro('cnpj')}
          </div>
          {d.vinculos.map((v, i) => {
            const c = `vinculos.${i}`
            const votante = Number(v.capital_votante.replace(',', '.').replace('%', ''))
            return (
              <fieldset key={i} className="vinculo">
                <legend>{d.vinculos.length > 1 ? `Investidora ${i + 1}` : 'Investidora'}</legend>
                <select aria-label="Investidora" className="entrada" value={v.investidora_id} aria-invalid={!!r.campos?.[`${c}.investidora_id`]} onChange={(e) => mudarVinculo(i, { investidora_id: e.target.value })}>
                  <option value="">Escolha a investidora</option>
                  {investidoras.map((e) => <option key={e.id} value={e.id}>{e.nome}</option>)}
                </select>
                {erro(`${c}.investidora_id`)}
                <div className="linha" style={{ gap: 12 }}>
                  {(['capital_total', 'capital_votante'] as const).map((k) => (
                    <div className="campo" key={k} style={{ flex: '1 1 110px' }}>
                      <label htmlFor={`${k}-${i}`}>{k === 'capital_total' ? '% capital total' : '% capital votante'}</label>
                      <input id={`${k}-${i}`} className="entrada" inputMode="decimal" value={v[k]} aria-invalid={!!r.campos?.[`${c}.${k}`]} onChange={(e) => mudarVinculo(i, { [k]: e.target.value })} />
                      {erro(`${c}.${k}`)}
                    </div>
                  ))}
                </div>
                <div className="campo">
                  <label htmlFor={`relacao-${i}`}>Tipo de relação</label>
                  <select id={`relacao-${i}`} className="entrada" value={v.relacao} onChange={(e) => {
                    const relacao = e.target.value as Relacao
                    mudarVinculo(i, { relacao, metodo: admiteIntegral(relacao) ? 'integral' : 'equivalencia' })
                  }}>
                    {Object.entries(RELACOES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                  </select>
                  {v.relacao === 'controlada' && votante <= 50 && v.capital_votante.trim() !== '' && <span className="dica">Até 50% dos votos: confirme que o controle vem de acordo de acionistas ou de participação indireta.</span>}
                </div>
                <div className="campo">
                  <label htmlFor={`metodo-${i}`}>Método</label>
                  <select id={`metodo-${i}`} className="entrada" value={v.metodo} disabled={!admiteIntegral(v.relacao)} onChange={(e) => mudarVinculo(i, { metodo: e.target.value as 'integral' | 'equivalencia' })}>
                    {Object.entries(METODOS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
                  </select>
                  {erro(`${c}.metodo`)}
                </div>
                <div className="campo">
                  <label htmlFor={`data-${i}`}>Data de aquisição (opcional)</label>
                  <input id={`data-${i}`} type="date" className="entrada" value={v.data_aquisicao} onChange={(e) => mudarVinculo(i, { data_aquisicao: e.target.value })} />
                  {erro(`${c}.data_aquisicao`)}
                </div>
                {podeEditar && <button type="button" className="ligacao" onClick={() => setD({ ...d, vinculos: d.vinculos.filter((_, n) => n !== i) })}>Remover vínculo</button>}
              </fieldset>
            )
          })}
          {podeEditar && investidoras.length > d.vinculos.length && (
            <button type="button" className="botao" onClick={() => setD({ ...d, vinculos: [...d.vinculos, vinculoNovo('')] })}>{d.vinculos.length ? 'Adicionar outra investidora' : 'Informar investidora'}</button>
          )}
          <p className="dica" style={{ margin: 0 }}>No MVP, todas as empresas são do Brasil e usam o real como moeda funcional.</p>
          {r.erro && <p className="aviso falha" role="alert">{r.erro}</p>}
          {podeEditar && <button className="botao p">{salvando ? 'Salvando…' : 'Salvar'}</button>}
        </fieldset>
      </form>
      {empresa && podeEditar && (
        <BotaoAcao confirmar="Confirmar exclusão" acao={async () => {
          const resposta = await excluirEmpresa(projeto, empresa.id)
          if (!resposta.erro) aoSalvar(`${empresa.nome} excluída da estrutura.`)
          return resposta
        }}>Excluir empresa</BotaoAcao>
      )}
    </aside>
  )
}

const vinculoNovo = (investidora_id: string): EntradaEmpresa['vinculos'][number] => ({
  investidora_id, capital_total: '100', capital_votante: '100', relacao: 'controlada', metodo: 'integral', data_aquisicao: '',
})
