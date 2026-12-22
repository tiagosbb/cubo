'use client'

import { useState, useTransition } from 'react'
import { valorizarFolha } from '@/app/projetos/[id]/folha/acoes'
import type { ParametrosFolha } from '@/lib/consultas'
import { paraDecimal } from '@/lib/dominio/orcamento'
import { normalizar } from '@/lib/importacao/cadastros'
import type { CargoValorizado } from '@/lib/importacao/folha'
import { Celula } from './Celula'

type Cargo = CargoValorizado & { nome: string; pessoas: number }
type Props = {
  projeto: string; versao: string; meses: string[]; cargos: Cargo[]; parametros: ParametrosFolha | null
  contas: { codigo: string; descricao: string }[]; edita: boolean
}

const VISIVEIS = 100
const CONTAS = [
  ['conta_salarios', 'Conta de salários'], ['conta_provisoes', 'Conta de 13º e 1/3 de férias'], ['conta_encargos', 'Conta de encargos'], ['conta_beneficios', 'Conta de benefícios'],
] as const

export function Folha({ projeto, versao, meses, cargos: iniciais, parametros, contas, edita }: Props) {
  const [cargos, setCargos] = useState(iniciais)
  const [busca, setBusca] = useState('')
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'atencao' | 'falha'; texto: string }>()
  const [ocupado, iniciar] = useTransition()
  const termo = normalizar(busca)
  const achados = cargos.filter((c) => !termo || normalizar(`${c.cargo} ${c.nome}`).includes(termo))
  const semSalario = cargos.filter((c) => c.pessoas > 0 && c.salario === null)
  const planilha = `/api/projetos/${projeto}/folha`

  const mudar = (cargo: string, novo: Partial<CargoValorizado>) => {
    setMensagem(undefined)
    setCargos((cs) => cs.map((c) => (c.cargo === cargo ? { ...c, ...novo } : c)))
  }
  const importar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const arquivo = e.target.files?.[0]
    e.target.value = ''
    if (!arquivo) return
    setMensagem(undefined)
    iniciar(async () => {
      try {
        const corpo = new FormData()
        corpo.set('arquivo', arquivo)
        const r = await fetch(planilha, { method: 'POST', body: corpo })
        const d: { cargos?: CargoValorizado[]; erro?: string } = await r.json()
        if (!d.cargos) return setMensagem({ tipo: 'falha', texto: d.erro ?? 'Não foi possível ler a planilha.' })
        const novos = new Map(d.cargos.map((c) => [c.cargo, c]))
        setCargos((cs) => cs.map((c) => ({ ...c, ...novos.get(c.cargo) })))
        setMensagem({ tipo: 'ok', texto: `${novos.size === 1 ? '1 cargo carregado' : `${novos.size} cargos carregados`} da planilha. Confira e clique em Valorizar a folha.` })
      } catch {
        setMensagem({ tipo: 'falha', texto: 'Não foi possível enviar a planilha. Verifique sua conexão e tente de novo.' })
      }
    })
  }
  const enviar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>
    iniciar(async () => {
      try {
        const r = await valorizarFolha(projeto, versao, {
          parametros: {
            encargos: f.encargos, reajuste: f.reajuste, mes_reajuste: f.mes_reajuste,
            conta_salarios: codigo(f.conta_salarios), conta_provisoes: codigo(f.conta_provisoes), conta_encargos: codigo(f.conta_encargos), conta_beneficios: codigo(f.conta_beneficios),
          },
          cargos: cargos.flatMap((c) => (c.salario === null ? [] : [{ cargo: c.cargo, salario: paraDecimal(c.salario), beneficios: paraDecimal(c.beneficios) }])),
        })
        if ('erro' in r) return setMensagem({ tipo: 'falha', texto: r.erro })
        const partes = [r.valorizados === 1 ? '1 centro de custo valorizado.' : `${r.valorizados} centros de custo valorizados.`]
        if (r.sem_salario) partes.push(`${r.sem_salario} ${r.sem_salario === 1 ? 'espera' : 'esperam'} o salário de algum cargo.`)
        if (r.travados) partes.push(`${r.travados} já ${r.travados === 1 ? 'submetido ou aprovado não mudou' : 'submetidos ou aprovados não mudaram'}.`)
        setMensagem({ tipo: r.sem_salario ? 'atencao' : 'ok', texto: partes.join(' ') })
      } catch {
        setMensagem({ tipo: 'falha', texto: 'Não foi possível salvar. Verifique sua conexão e tente de novo.' })
      }
    })
  }
  // O campo mostra "código descrição"; vale a conta cujo texto confere, ou o código digitado.
  const texto = (c: { codigo: string; descricao: string }) => `${c.codigo} ${c.descricao}`
  const codigo = (t: string) => contas.find((c) => texto(c) === t.trim() || c.codigo === t.trim())?.codigo ?? t.trim()
  const inicial = (c?: string) => { const k = contas.find((x) => x.codigo === c); return k ? texto(k) : '' }

  return (
    <form className="cartao" onSubmit={enviar}>
      <h2>Premissas</h2>
      <fieldset disabled={!edita} className="partida">
        <div className="linha">
          <div className="campo"><label htmlFor="encargos">Encargos (%)</label><input id="encargos" name="encargos" className="entrada" inputMode="decimal" required defaultValue={parametros?.encargos.toLocaleString('pt-BR')} /><span className="dica">INSS, FGTS e outros, sobre salários, 13º e 1/3 de férias.</span></div>
          <div className="campo"><label htmlFor="reajuste">Reajuste do dissídio (%)</label><input id="reajuste" name="reajuste" className="entrada" inputMode="decimal" required defaultValue={(parametros?.reajuste ?? 0).toLocaleString('pt-BR')} /></div>
          <div className="campo"><label htmlFor="mes_reajuste">Reajuste a partir de</label><select id="mes_reajuste" name="mes_reajuste" className="entrada" defaultValue={parametros?.mes_reajuste ?? 1}>{meses.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></div>
        </div>
        <div className="linha">
          {CONTAS.map(([nome, rotulo]) => (
            <div className="campo" key={nome}><label htmlFor={nome}>{rotulo}</label><input id={nome} name={nome} list="contas-folha" className="entrada" required placeholder="Código ou nome" defaultValue={inicial(parametros?.[nome])} /></div>
          ))}
          <datalist id="contas-folha">{contas.map((c) => <option key={c.codigo} value={texto(c)} />)}</datalist>
        </div>
      </fieldset>
      <div className="entre">
        <h2>Salários por cargo</h2>
        <div className="acoes">
          <input type="search" className="entrada" style={{ width: 200 }} placeholder="Filtrar cargos" aria-label="Filtrar cargos" value={busca} onChange={(e) => setBusca(e.target.value)} />
          <a className="botao" href={planilha} download>Baixar planilha</a>
          {edita && <label className={`botao${ocupado ? ' inativo' : ''}`}>Importar planilha<input type="file" accept=".xlsx,.xlsm,.csv" className="escondido" disabled={ocupado} onChange={importar} /></label>}
        </div>
      </div>
      {semSalario.length > 0 && <p className="aviso atencao">Com pessoas no quadro e sem salário: {semSalario.slice(0, 5).map((c) => c.nome).join(', ')}{semSalario.length > 5 && ` e mais ${semSalario.length - 5}`}.</p>}
      <div className="rolagem alta">
        <table>
          <thead><tr><th scope="col">Cargo</th><th scope="col" className="num">Pessoas</th><th scope="col" className="num">Salário base (R$)</th><th scope="col" className="num">Benefícios por pessoa no mês (R$)</th></tr></thead>
          <tbody>
            {achados.slice(0, VISIVEIS).map((c, i) => (
              <tr key={c.cargo}>
                <td>{c.nome}{c.nome !== c.cargo && <> <span className="mono">{c.cargo}</span></>}</td>
                <td className="num">{c.pessoas || '–'}</td>
                <td className="num"><Celula linha={i} coluna={0} valor={c.salario ?? 0} edita={edita} rotulo={`Salário de ${c.nome}`} aoMudar={(v) => mudar(c.cargo, { salario: v > 0 ? v : null })} /></td>
                <td className="num"><Celula linha={i} coluna={1} valor={c.beneficios} edita={edita} rotulo={`Benefícios de ${c.nome}`} aoMudar={(v) => mudar(c.cargo, { beneficios: Math.max(0, v) })} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {achados.length > VISIVEIS && <span className="dica">Mostrando {VISIVEIS} de {achados.length.toLocaleString('pt-BR')} cargos. Use o filtro ou a planilha.</span>}
      {mensagem && <p className={`aviso ${mensagem.tipo}`} role={mensagem.tipo === 'falha' ? 'alert' : 'status'}>{mensagem.texto}</p>}
      {edita && <div className="entre"><span className="dica" style={{ margin: 0 }}>Por mês: salários + 1/12 do 13º + 1/12 do terço de férias + encargos + benefícios.</span><button className="botao p" disabled={ocupado}>{ocupado ? 'Calculando…' : 'Valorizar a folha'}</button></div>}
    </form>
  )
}
