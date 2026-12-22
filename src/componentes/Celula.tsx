'use client'

import { useState } from 'react'
import { editar, exibir, lerCelula } from '@/lib/dominio/orcamento'

const unidade = 'reais'

type PropsCelula = { linha: number; coluna: number; valor: number; edita: boolean; rotulo: string; aoMudar: (v: number) => void }

/** Campo de valor em reais: mostra formatado e, ao receber o foco, o valor para editar. */
export function Celula({ linha, coluna, valor, edita, rotulo, aoMudar }: PropsCelula) {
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
