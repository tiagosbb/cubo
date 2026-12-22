'use client'

import { useState, useTransition } from 'react'
import { salvarQuadro } from '@/app/projetos/[id]/elaboracao/acoes'
import type { LinhaQuadro } from '@/lib/consultas'
import { mesesDoExercicio, somar } from '@/lib/dominio/orcamento'
import { formatarDataHora } from '@/lib/dominio/projeto'

type Linha = Omit<LinhaQuadro, 'centro'>
type Props = {
  projeto: string; versao: string; centro: string; inicio: string; linhas: Linha[]; cargos: { codigo: string; nome: string }[]; edita: boolean
  /** 'pendente', a data da última valorização ou null sem quadro. */
  situacao: string | null
}

export function Quadro({ projeto, versao, centro, inicio, linhas: iniciais, cargos, edita, situacao }: Props) {
  const [linhas, setLinhas] = useState(iniciais)
  const [mudou, setMudou] = useState(false)
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'falha'; texto: string }>()
  const [ocupado, iniciar] = useTransition()
  const meses = mesesDoExercicio(inicio)

  const trocar = (novas: Linha[]) => {
    setLinhas(novas)
    setMudou(true)
    setMensagem(undefined)
  }
  const mudar = (cargo: string, mes: number | null, texto: string) => {
    const n = Math.min(Number(texto.replace(/\D/g, '')), 100_000)
    trocar(linhas.map((l) => (l.cargo === cargo ? { ...l, quantidades: l.quantidades.map((q, i) => (mes === null || i === mes ? n : q)) } : l)))
  }
  const adicionar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const form = e.currentTarget
    const texto = String(new FormData(form).get('cargo')).trim().toLowerCase()
    const cargo = cargos.find((c) => c.codigo.toLowerCase() === texto || c.nome.toLowerCase() === texto || rotulo(c).toLowerCase() === texto)
    if (!cargo) return setMensagem({ tipo: 'falha', texto: 'Escolha um cargo da lista.' })
    if (!linhas.some((l) => l.cargo === cargo.codigo)) trocar([...linhas, { cargo: cargo.codigo, nome: cargo.nome, quantidades: Array(12).fill(0) }])
    form.reset()
  }
  const salvar = () =>
    iniciar(async () => {
      try {
        const r = await salvarQuadro(projeto, versao, centro, linhas.map(({ cargo, quantidades }) => ({ cargo, quantidades })))
        if (r.erro) return setMensagem({ tipo: 'falha', texto: r.erro })
        setMudou(false)
        setMensagem({ tipo: 'ok', texto: linhas.length ? 'Quadro enviado ao RH/DP para valorização.' : 'Quadro salvo.' })
      } catch {
        setMensagem({ tipo: 'falha', texto: 'Não foi possível salvar. Verifique sua conexão e tente de novo.' })
      }
    })
  const campo = (l: Linha, mes: number | null, valor: string, nome: string) => (
    <input className="celula" inputMode="numeric" disabled={!edita} aria-label={`${l.nome}, ${nome}`} value={valor} placeholder={mes === null ? 'varia' : undefined}
      onFocus={(e) => e.currentTarget.select()} onChange={(e) => mudar(l.cargo, mes, e.target.value)} />
  )

  return (
    <section className="cartao">
      <div className="entre">
        <h2>Quadro de pessoal</h2>
        {situacao === 'pendente' ? <span className="etiqueta amarelo">Aguardando valorização do RH/DP</span>
          : situacao && <span className="etiqueta verde">Valorizado em {formatarDataHora(situacao)}</span>}
      </div>
      <p>Informe só a quantidade de pessoas por cargo em cada mês. O RH/DP calcula os valores, que entram na matriz acima.</p>
      {edita && cargos.length === 0 && <p className="aviso atencao">A lista de cargos ainda não foi importada pela controladoria.</p>}
      {mensagem && <p className={`aviso ${mensagem.tipo}`} role={mensagem.tipo === 'ok' ? 'status' : 'alert'}>{mensagem.texto}</p>}
      {linhas.length > 0 && (
        <div className="rolagem grade">
          <table>
            <colgroup><col className="nome" /><col className="ano" />{meses.map((m) => <col key={m} />)}{edita && <col className="tirar" />}</colgroup>
            <thead><tr><th scope="col">Cargo</th><th scope="col" className="num">Todo o ano</th>{meses.map((m) => <th key={m} scope="col" className="num">{m}</th>)}{edita && <th scope="col"><span className="escondido">Ações</span></th>}</tr></thead>
            <tbody>
              {linhas.map((l) => (
                <tr key={l.cargo}>
                  <th scope="row">{l.nome}{l.cargo !== l.nome && <small className="mono">{l.cargo}</small>}</th>
                  <td>{campo(l, null, l.quantidades.every((q) => q === l.quantidades[0]) ? String(l.quantidades[0]) : '', 'todo o ano')}</td>
                  {l.quantidades.map((q, i) => <td key={i}>{campo(l, i, String(q), meses[i])}</td>)}
                  {edita && <td><button type="button" className="tirar" title="Remover cargo" aria-label={`Remover ${l.nome}`} onClick={() => trocar(linhas.filter((x) => x !== l))}>×</button></td>}
                </tr>
              ))}
            </tbody>
            <tfoot><tr><th scope="row">Total de pessoas</th><td />{meses.map((m, i) => <td key={m} className="num">{somar(linhas.map((l) => l.quantidades[i])).toLocaleString('pt-BR')}</td>)}{edita && <td />}</tr></tfoot>
          </table>
        </div>
      )}
      {edita && cargos.length > 0 && (
        <div className="entre">
          <form className="acoes" onSubmit={adicionar}>
            <input name="cargo" list="cargos-disponiveis" className="entrada" style={{ width: 280 }} placeholder="Buscar cargo" aria-label="Cargo a adicionar" required />
            <datalist id="cargos-disponiveis">{cargos.map((c) => <option key={c.codigo} value={rotulo(c)} />)}</datalist>
            <button className="botao">Adicionar cargo</button>
          </form>
          <button type="button" className="botao p" disabled={!mudou || ocupado} onClick={salvar}>{ocupado ? 'Aguarde…' : 'Salvar quadro'}</button>
        </div>
      )}
    </section>
  )
}

const rotulo = (c: { codigo: string; nome: string }) => (c.codigo === c.nome ? c.nome : `${c.nome} (${c.codigo})`)
