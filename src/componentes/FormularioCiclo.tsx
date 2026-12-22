'use client'

import { useState, useTransition } from 'react'
import { abrirCiclo } from '@/app/projetos/[id]/elaboracao/acoes'

type Props = { projeto: string; prazo: string; limite: string; aberto: boolean; bloqueado?: boolean }

export function FormularioCiclo({ projeto, prazo, limite, aberto, bloqueado }: Props) {
  const [erro, setErro] = useState<string>()
  const [ok, setOk] = useState(false)
  const [pendente, iniciar] = useTransition()
  const enviar = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const f = new FormData(e.currentTarget)
    setOk(false)
    iniciar(async () => {
      const r = await abrirCiclo(projeto, { prazo: String(f.get('prazo')), limite: String(f.get('limite')) })
      setErro(r.erro)
      setOk(!r.erro)
    })
  }
  return (
    <form onSubmit={enviar} className="pilha" style={{ gap: 14 }}>
      <div className="linha">
        <div className="campo">
          <label htmlFor="prazo">Prazo dos gestores</label>
          <input id="prazo" name="prazo" type="date" required className="entrada" defaultValue={prazo} />
        </div>
        <div className="campo">
          <label htmlFor="limite">Justificar acima de (%)</label>
          <input id="limite" name="limite" inputMode="decimal" required className="entrada" defaultValue={limite} />
          <span className="dica">Aumento sobre a proposta que exige justificativa.</span>
        </div>
      </div>
      {erro && <p className="aviso falha" role="alert">{erro}</p>}
      {ok && <p className="aviso ok" role="status">Proposta atualizada.</p>}
      <div><button className={`botao${aberto ? '' : ' p'}`} disabled={pendente || bloqueado}>{pendente ? 'Calculando…' : aberto ? 'Salvar e refazer a proposta' : 'Abrir ciclo e gerar a proposta'}</button></div>
    </form>
  )
}
