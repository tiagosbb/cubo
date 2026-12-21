'use client'

import { useState, useTransition } from 'react'

type Props = { acao: () => Promise<{ erro?: string }>; children: React.ReactNode; confirmar?: string }

/** Botão que executa uma ação do servidor. Com `confirmar`, pede um segundo clique. */
export function BotaoAcao({ acao, children, confirmar }: Props) {
  const [pendente, iniciar] = useTransition()
  const [armado, setArmado] = useState(false)
  const [erro, setErro] = useState<string>()
  const executar = () => {
    if (confirmar && !armado) return setArmado(true)
    setArmado(false)
    iniciar(async () => setErro((await acao()).erro))
  }
  return (
    <div>
      <div className="acoes">
        <button type="button" className="botao" disabled={pendente} onClick={executar}>
          {pendente ? 'Aguarde…' : armado ? confirmar : children}
        </button>
        {armado && <button type="button" className="botao" onClick={() => setArmado(false)}>Cancelar</button>}
      </div>
      {erro && <span className="erro" role="alert">{erro}</span>}
    </div>
  )
}
