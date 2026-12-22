'use client'

import { useActionState } from 'react'
import type { EstadoForm } from '@/app/acoes'

type Props = { acao: (e: EstadoForm, f: FormData) => Promise<EstadoForm>; botao: string; children: React.ReactNode }

/** Formulário com uma mensagem de retorno e botão que trava durante o envio. */
export function FormularioSimples({ acao, botao, children }: Props) {
  const [estado, enviar, enviando] = useActionState(acao, {})
  return (
    <form action={enviar} className="pilha">
      {children}
      {estado.erro && <p className="aviso falha" role="alert">{estado.erro}</p>}
      {estado.ok && <p className="aviso ok" role="status">{estado.ok}</p>}
      <button className="botao p" disabled={enviando}>{enviando ? 'Aguarde…' : botao}</button>
    </form>
  )
}
