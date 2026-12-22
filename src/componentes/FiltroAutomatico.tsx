'use client'

import { useRouter } from 'next/navigation'

type Campo = { nome: string; rotulo: string; valor: string; opcoes: [string, string][] }

/** Seletores que recarregam a página com os filtros no endereço. */
export function FiltroAutomatico({ campos }: { campos: Campo[] }) {
  const router = useRouter()
  const mudar = (nome: string, valor: string) => {
    const atual = Object.fromEntries(campos.map((c) => [c.nome, c.valor]))
    router.push(`?${new URLSearchParams({ ...atual, [nome]: valor })}`, { scroll: false })
  }
  return (
    <div className="acoes">
      {campos.map((c) => (
        <select key={c.nome} className="entrada" style={{ width: 'auto', maxWidth: '100%' }} aria-label={c.rotulo} value={c.valor} onChange={(e) => mudar(c.nome, e.target.value)}>
          {c.opcoes.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
        </select>
      ))}
    </div>
  )
}
