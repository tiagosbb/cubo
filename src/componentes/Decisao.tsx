'use client'

import { useState, useTransition } from 'react'

type Opcao = { rotulo: string; acao: (comentario: string) => Promise<{ erro?: string }>; principal?: boolean; exigeComentario?: boolean }

/** Comentário com os botões de uma decisão de aprovação. */
export function Decisao({ rotulo, dica, opcoes }: { rotulo: string; dica?: string; opcoes: Opcao[] }) {
  const [comentario, setComentario] = useState('')
  const [erro, setErro] = useState<string>()
  const [pendente, iniciar] = useTransition()
  const decidir = (o: Opcao) => {
    if (o.exigeComentario && !comentario.trim()) return setErro('Escreva um comentário.')
    iniciar(async () => {
      const r = await o.acao(comentario)
      setErro(r.erro)
      if (!r.erro) setComentario('')
    })
  }
  return (
    <div className="pilha" style={{ gap: 10 }}>
      <label className="campo"><span className="rotulo">{rotulo}</span>
        <textarea className="entrada" rows={3} maxLength={2000} value={comentario} onChange={(e) => setComentario(e.target.value)} />
        {dica && <span className="dica">{dica}</span>}
      </label>
      {erro && <span className="erro" role="alert">{erro}</span>}
      <div className="acoes">
        {opcoes.map((o) => <button key={o.rotulo} type="button" className={`botao${o.principal ? ' p' : ''}`} disabled={pendente} onClick={() => decidir(o)}>{pendente ? 'Aguarde…' : o.rotulo}</button>)}
      </div>
    </div>
  )
}
