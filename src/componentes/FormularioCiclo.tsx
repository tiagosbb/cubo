'use client'

import { useState, useTransition } from 'react'
import { abrirCiclo } from '@/app/projetos/[id]/elaboracao/acoes'

type Props = { projeto: string; prazo: string; limite: string; aberto: boolean; historico: boolean; temHistorico: boolean; bloqueado?: boolean }

export function FormularioCiclo({ projeto, prazo, limite, aberto, historico, temHistorico, bloqueado }: Props) {
  const [erro, setErro] = useState<string>()
  const [ok, setOk] = useState(false)
  const [pendente, iniciar] = useTransition()
  const enviar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setOk(false)
    iniciar(async () => {
      const r = await abrirCiclo(projeto, { prazo: String(f.get('prazo')), limite: String(f.get('limite')), historico: f.get('partida') === 'historico' })
      setErro(r.erro)
      setOk(!r.erro)
    })
  }
  return (
    <form onSubmit={enviar} className="pilha" style={{ gap: 14 }}>
      <fieldset className="partida">
        <legend>Ponto de partida</legend>
        <label>
          <input type="radio" name="partida" value="branco" defaultChecked={!historico} />
          <span>Matriz em branco<span className="dica">Cada gestor marca as contas do seu centro de custo e preenche de janeiro a dezembro.</span></span>
        </label>
        <label>
          <input type="radio" name="partida" value="historico" defaultChecked={historico} disabled={!temHistorico} />
          <span>Realizado do ano anterior corrigido pelo IPCA<span className="dica">{temHistorico ? 'A matriz já vem com uma proposta para o gestor ajustar.' : 'Opcional. Precisa dos saldos por centro de custo importados e do IPCA gravado.'}</span></span>
        </label>
      </fieldset>
      <div className="linha">
        <div className="campo">
          <label htmlFor="prazo">Prazo dos gestores</label>
          <input id="prazo" name="prazo" type="date" required className="entrada" defaultValue={prazo} />
        </div>
        <div className="campo">
          <label htmlFor="limite">Justificar acima de (%)</label>
          <input id="limite" name="limite" inputMode="decimal" required className="entrada" defaultValue={limite} />
          <span className="dica">Vale para o que passar da proposta e, durante o ano, para o realizado que passar do orçado.</span>
        </div>
      </div>
      {erro && <p className="aviso falha" role="alert">{erro}</p>}
      {ok && <p className="aviso ok" role="status">Ciclo atualizado.</p>}
      <div><button className={`botao${aberto ? '' : ' p'}`} disabled={pendente || bloqueado}>{pendente ? 'Aguarde…' : aberto ? 'Salvar alterações do ciclo' : 'Abrir ciclo'}</button></div>
    </form>
  )
}
