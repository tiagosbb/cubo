'use client'

import { memo, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { salvarOrcamento, submeterCentro } from '@/app/projetos/[id]/elaboracao/acoes'
import {
  distribuir, editar, excede, exibir, lerCelula, mesesDoExercicio, METODOS_DISTRIBUICAO, paraDecimal, somar, variacao, type Distribuicao, type Unidade,
} from '@/lib/dominio/orcamento'
import { SIGLA_UNIDADE } from '@/lib/dominio/projeto'
import { normalizar } from '@/lib/importacao/cadastros'

export type LinhaGrade = {
  conta: string; descricao: string; realizado_meses: number[]; realizado: number; proposta: number; meses: number[]; justificativa: string
}
type Props = {
  projeto: string; versao: string; centro: string; ano: number; inicio: string; limite: number; unidade: Unidade
  linhas: LinhaGrade[]; contas: { codigo: string; descricao: string }[]; edita: boolean
}

const LINHAS_VISIVEIS = 150

export function Grade({ projeto, versao, centro, ano, inicio, limite, unidade, linhas: iniciais, contas, edita }: Props) {
  const [linhas, setLinhas] = useState(iniciais)
  const [alteradas, setAlteradas] = useState<ReadonlySet<string>>(new Set())
  const [metodo, setMetodo] = useState<Distribuicao>('linear')
  const [filtro, setFiltro] = useState('')
  const [todas, setTodas] = useState(false)
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'falha'; texto: string }>()
  const [ocupado, iniciar] = useTransition()
  const tabela = useRef<HTMLTableElement>(null)
  const meses = useMemo(() => mesesDoExercicio(inicio), [inicio])

  useEffect(() => {
    if (alteradas.size === 0) return
    const avisar = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', avisar)
    return () => window.removeEventListener('beforeunload', avisar)
  }, [alteradas])

  const mudar = useCallback((mudancas: Map<string, (l: LinhaGrade) => LinhaGrade>) => {
    setMensagem(undefined)
    setLinhas((ls) => ls.map((l) => mudancas.get(l.conta)?.(l) ?? l))
    setAlteradas((a) => new Set([...a, ...mudancas.keys()]))
  }, [])

  // Coluna -1 é o valor anual, que se reparte nos meses pelo método escolhido.
  const escrever = useCallback((l: LinhaGrade, coluna: number, valor: number): LinhaGrade => {
    if (coluna < 0) return { ...l, meses: distribuir(valor, metodo, l.realizado_meses, inicio) }
    return { ...l, meses: l.meses.map((m, i) => (i === coluna ? valor : m)) }
  }, [metodo, inicio])

  const busca = normalizar(filtro)
  const filtradas = busca ? linhas.filter((l) => normalizar(`${l.conta} ${l.descricao}`).includes(busca)) : linhas
  const visiveis = todas ? filtradas : filtradas.slice(0, LINHAS_VISIVEIS)
  const pendentes = linhas.filter((l) => !l.justificativa.trim() && excede(somar(l.meses), l.proposta, limite))

  const aoEditar = useCallback((conta: string, coluna: number, valor: number) => mudar(new Map([[conta, (l) => escrever(l, coluna, valor)]])), [mudar, escrever])
  const aoJustificar = useCallback((conta: string, justificativa: string) => mudar(new Map([[conta, (l) => ({ ...l, justificativa })]])), [mudar])

  /** Cola um bloco do Excel a partir da célula, seguindo as linhas visíveis. */
  const aoColar = (e: React.ClipboardEvent) => {
    const alvo = (e.target as HTMLElement).dataset
    const texto = e.clipboardData.getData('text/plain').replace(/\r?\n$/, '')
    if (alvo.linha === undefined || !/[\t\n]/.test(texto)) return
    e.preventDefault()
    const bloco = texto.split(/\r?\n/).map((l) => l.split('\t'))
    const [l0, c0] = [Number(alvo.linha), Number(alvo.coluna)]
    const mudancas = new Map<string, (l: LinhaGrade) => LinhaGrade>()
    for (const [i, celulas] of bloco.entries()) {
      const linha = visiveis[l0 + i]
      const valores = celulas.map((t) => lerCelula(t, unidade))
      if (!linha || c0 + celulas.length > 12) return setMensagem({ tipo: 'falha', texto: 'O bloco copiado não cabe na grade a partir desta célula. Nada foi colado.' })
      const ruim = valores.indexOf(null)
      if (ruim >= 0) return setMensagem({ tipo: 'falha', texto: `"${celulas[ruim]}" não é um número. Nada foi colado.` })
      if (c0 < 0 && celulas.length > 1) return setMensagem({ tipo: 'falha', texto: 'No orçado anual, cole só uma coluna. Para colar os meses, comece no primeiro mês.' })
      mudancas.set(linha.conta, (l) => valores.reduce<LinhaGrade>((x, v, j) => escrever(x, c0 + j, v!), l))
    }
    ;(e.target as HTMLElement).blur()
    mudar(mudancas)
  }

  /** Enter e setas para cima e para baixo andam pelas linhas, como no Excel. */
  const aoTeclar = (e: React.KeyboardEvent) => {
    const { linha, coluna } = (e.target as HTMLElement).dataset
    const passo = e.key === 'Enter' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0
    if (!passo || linha === undefined) return
    e.preventDefault()
    const proxima = tabela.current?.querySelector<HTMLInputElement>(`input[data-linha="${Number(linha) + passo}"][data-coluna="${coluna}"]`)
    if (proxima) proxima.focus()
    else (e.target as HTMLElement).blur()
  }

  const gravar = (submeter: boolean) =>
    iniciar(async () => {
      try {
        const envio = linhas.filter((l) => alteradas.has(l.conta)).map((l) => ({ conta: l.conta, meses: l.meses.map(paraDecimal), justificativa: l.justificativa }))
        if (envio.length) {
          const r = await salvarOrcamento(projeto, versao, centro, envio)
          if (r.erro) return setMensagem({ tipo: 'falha', texto: r.erro })
          setAlteradas(new Set())
        }
        if (submeter) {
          const r = await submeterCentro(projeto, versao, centro)
          if (r.erro) return setMensagem({ tipo: 'falha', texto: r.erro })
        }
        setMensagem({ tipo: 'ok', texto: submeter ? 'Enviado para revisão da controladoria.' : 'Rascunho salvo.' })
      } catch {
        setMensagem({ tipo: 'falha', texto: 'Não foi possível salvar. Verifique sua conexão e tente de novo.' })
      }
    })

  const adicionar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    const codigo = String(new FormData(form).get('conta')).trim()
    const conta = contas.find((c) => c.codigo === codigo)
    if (!conta) return setMensagem({ tipo: 'falha', texto: 'Escolha uma conta analítica de custo ou despesa da lista.' })
    if (linhas.some((l) => l.conta === codigo)) {
      setFiltro(codigo)
      return setMensagem({ tipo: 'ok', texto: 'A conta já está na grade.' })
    }
    const nova: LinhaGrade = { conta: codigo, descricao: conta.descricao, realizado: 0, proposta: 0, realizado_meses: Array(12).fill(0), meses: Array(12).fill(0), justificativa: '' }
    setLinhas([nova, ...linhas])
    setAlteradas(new Set([...alteradas, codigo]))
    setMensagem(undefined)
    form.reset()
  }

  const total = {
    realizado: somar(linhas.map((l) => l.realizado)), proposta: somar(linhas.map((l) => l.proposta)),
    meses: meses.map((_, i) => somar(linhas.map((l) => l.meses[i]))),
  }
  const orcado = somar(total.meses)

  return (
    <>
      <div className="entre">
        <div className="acoes">
          <input type="search" className="entrada" style={{ width: 220 }} placeholder="Filtrar contas" aria-label="Filtrar contas" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
          {edita && (
            <label className="acoes">
              Distribuir o valor anual
              <select className="entrada" style={{ width: 'auto' }} value={metodo} onChange={(e) => setMetodo(e.target.value as Distribuicao)}>
                {Object.entries(METODOS_DISTRIBUICAO).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
              </select>
            </label>
          )}
        </div>
        {edita && (
          <div className="acoes">
            <button type="button" className="botao" disabled={ocupado || alteradas.size === 0} onClick={() => gravar(false)}>{ocupado ? 'Aguarde…' : 'Salvar rascunho'}</button>
            <button type="button" className="botao p" disabled={ocupado || pendentes.length > 0} onClick={() => gravar(true)}>Submeter para revisão</button>
          </div>
        )}
      </div>
      {mensagem && <p className={`aviso ${mensagem.tipo}`} role={mensagem.tipo === 'ok' ? 'status' : 'alert'}>{mensagem.texto}</p>}
      {edita && pendentes.length > 0 && (
        <p className="aviso atencao">
          {pendentes.length === 1 ? '1 conta passa' : `${pendentes.length} contas passam`} de {limite.toLocaleString('pt-BR')}% sobre a proposta e {pendentes.length === 1 ? 'precisa' : 'precisam'} de justificativa antes da submissão: {pendentes.slice(0, 5).map((l) => l.descricao).join(', ')}{pendentes.length > 5 && ` e mais ${pendentes.length - 5}`}.
        </p>
      )}
      <span className="dica" style={{ margin: 0 }}>Valores em {SIGLA_UNIDADE[unidade]}.{edita && ' Altere o ano ou os meses. Dá para copiar um bloco do Excel e colar a partir de uma célula.'}</span>
      <div className="rolagem grade" onPaste={edita ? aoColar : undefined} onKeyDown={edita ? aoTeclar : undefined}>
        <table ref={tabela}>
          <thead>
            <tr>
              <th scope="col">Conta</th><th scope="col" className="num">Realizado {ano - 1}</th><th scope="col" className="num">Proposta</th>
              <th scope="col" className="num">Orçado {ano}</th><th scope="col" className="num">Var.</th>
              {meses.map((m) => <th key={m} scope="col" className="num">{m}</th>)}
              <th scope="col">Justificativa</th>
            </tr>
          </thead>
          <tbody>
            {visiveis.map((l, i) => <LinhaDaGrade key={l.conta} l={l} indice={i} meses={meses} limite={limite} unidade={unidade} edita={edita} aoEditar={aoEditar} aoJustificar={aoJustificar} />)}
            {visiveis.length === 0 && <tr><td colSpan={18}>{linhas.length ? 'Nenhuma conta com este filtro.' : 'Este centro de custo não tem saldo de custo ou despesa no período. Adicione as contas a orçar.'}</td></tr>}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">Total do centro</th><td className="num">{exibir(total.realizado, unidade)}</td><td className="num">{exibir(total.proposta, unidade)}</td>
              <td className="num">{exibir(orcado, unidade)}</td><td className="num">{variacao(orcado, total.proposta)}</td>
              {total.meses.map((v, i) => <td key={i} className="num">{exibir(v, unidade)}</td>)}
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      {filtradas.length > visiveis.length && <div><button type="button" className="botao" onClick={() => setTodas(true)}>Mostrar todas as {filtradas.length.toLocaleString('pt-BR')} contas</button></div>}
      {edita && (
        <form className="acoes" onSubmit={adicionar}>
          <input name="conta" list="contas-disponiveis" className="entrada" style={{ width: 280 }} placeholder="Código ou nome da conta" aria-label="Conta a adicionar" />
          <datalist id="contas-disponiveis">{contas.map((c) => <option key={c.codigo} value={c.codigo}>{c.descricao}</option>)}</datalist>
          <button className="botao">Adicionar conta</button>
        </form>
      )}
    </>
  )
}

type PropsLinha = {
  l: LinhaGrade; indice: number; meses: string[]; limite: number; unidade: Unidade; edita: boolean
  aoEditar: (conta: string, coluna: number, valor: number) => void; aoJustificar: (conta: string, texto: string) => void
}

const LinhaDaGrade = memo(function LinhaDaGrade({ l, indice, meses, limite, unidade, edita, aoEditar, aoJustificar }: PropsLinha) {
  const orcado = somar(l.meses)
  const acima = excede(orcado, l.proposta, limite)
  const celula = (coluna: number, valor: number, rotulo: string) => (
    <Celula linha={indice} coluna={coluna} valor={valor} unidade={unidade} edita={edita} rotulo={`${l.descricao}, ${rotulo}`} aoMudar={(v) => aoEditar(l.conta, coluna, v)} />
  )
  return (
    <tr className={acima && !l.justificativa.trim() ? 'acima' : undefined}>
      <th scope="row">{l.descricao}<small className="mono">{l.conta}</small></th>
      <td className="num">{exibir(l.realizado, unidade)}</td>
      <td className="num">{exibir(l.proposta, unidade)}</td>
      <td>{celula(-1, orcado, 'orçado anual')}</td>
      <td className={`num${acima ? ' acima-limite' : ''}`}>{variacao(orcado, l.proposta)}</td>
      {l.meses.map((v, i) => <td key={i}>{celula(i, v, meses[i])}</td>)}
      <td style={{ minWidth: 220 }}>
        {edita && (acima || l.justificativa) ? (
          <textarea className="entrada" rows={2} maxLength={2000} placeholder="Explique o aumento" aria-label={`Justificativa de ${l.descricao}`} value={l.justificativa} onChange={(e) => aoJustificar(l.conta, e.target.value)} />
        ) : l.justificativa}
      </td>
    </tr>
  )
})

type PropsCelula = { linha: number; coluna: number; valor: number; unidade: Unidade; edita: boolean; rotulo: string; aoMudar: (v: number) => void }

function Celula({ linha, coluna, valor, unidade, edita, rotulo, aoMudar }: PropsCelula) {
  const [texto, setTexto] = useState<string | null>(null)
  const invalido = texto !== null && lerCelula(texto, unidade) === null
  const concluir = () => {
    const novo = texto === null ? null : lerCelula(texto, unidade)
    setTexto(null)
    // Só grava se o texto mudou: abrir e sair da célula não altera o valor nem a distribuição.
    if (novo !== null && texto !== editar(valor, unidade)) aoMudar(novo)
  }
  return (
    <input
      className={`celula${coluna < 0 ? ' anual' : ''}`}
      inputMode="decimal"
      data-linha={linha}
      data-coluna={coluna}
      aria-label={rotulo}
      aria-invalid={invalido}
      disabled={!edita}
      value={texto ?? exibir(valor, unidade)}
      onFocus={(e) => { setTexto(editar(valor, unidade)); const alvo = e.currentTarget; requestAnimationFrame(() => { if (document.activeElement === alvo) alvo.select() }) }}
      onChange={(e) => setTexto(e.target.value)}
      onBlur={concluir}
      onKeyDown={(e) => { if (e.key === 'Escape') setTexto(editar(valor, unidade)) }}
    />
  )
}
