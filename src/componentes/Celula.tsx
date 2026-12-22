'use client'

import { useState } from 'react'
import { editar, exibir, lerCelula } from '@/lib/dominio/orcamento'

const unidade = 'reais'

/** Nas tabelas de 12 meses, a letra diminui o bastante para o valor inteiro caber na coluna. */
export const estiloValor = (texto: string) => ({ '--letras': Math.max(texto.length, 10) }) as React.CSSProperties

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
  const mostrado = texto ?? exibir(valor, unidade)
  return (
    <div className="caixa">
      <input
        className={`celula${coluna < 0 ? ' anual' : ''}`}
        inputMode="decimal"
        data-linha={linha}
        data-coluna={coluna}
        aria-label={rotulo}
        aria-invalid={invalido}
        disabled={!edita}
        style={estiloValor(mostrado)}
        value={mostrado}
        onFocus={(e) => { setTexto(editar(valor, unidade)); const alvo = e.currentTarget; requestAnimationFrame(() => { if (document.activeElement === alvo) alvo.select() }) }}
        onChange={(e) => setTexto(e.target.value)}
        onBlur={concluir}
        onKeyDown={(e) => { if (e.key === 'Escape') setTexto(editar(valor, unidade)) }}
      />
    </div>
  )
}
