'use client'

import { useEffect, useState } from 'react'
import { formatarCnae } from '@/lib/dominio/projeto'

type Cnae = { codigo: string; descricao: string; principal: boolean }
type Props = { cnaes: Cnae[]; aoMudar: (c: Cnae[]) => void; somenteLeitura?: boolean }

export function BuscaCnae({ cnaes, aoMudar, somenteLeitura }: Props) {
  const [q, setQ] = useState('')
  const [achadas, setAchadas] = useState<{ q: string; itens: Omit<Cnae, 'principal'>[] }>()

  useEffect(() => {
    if (q.trim().length < 2) return
    const controle = new AbortController()
    const espera = setTimeout(async () => {
      try {
        const r = await fetch(`/api/cnae?q=${encodeURIComponent(q)}`, { signal: controle.signal })
        if (r.ok) setAchadas({ q, itens: await r.json() })
      } catch {
        // Busca cancelada por nova digitação ou sem rede: a lista anterior continua.
      }
    }, 200)
    return () => {
      clearTimeout(espera)
      controle.abort()
    }
  }, [q])

  const adicionar = (c: Omit<Cnae, 'principal'>) => {
    aoMudar([...cnaes, { ...c, principal: cnaes.length === 0 }])
    setQ('')
  }
  const remover = (codigo: string) => {
    const resto = cnaes.filter((c) => c.codigo !== codigo)
    aoMudar(resto.some((c) => c.principal) ? resto : resto.map((c, i) => ({ ...c, principal: i === 0 })))
  }
  const itens = achadas?.itens.filter((a) => !cnaes.some((c) => c.codigo === a.codigo)) ?? []

  return (
    <>
      {!somenteLeitura && (
        <div className="campo">
          <label htmlFor="cnae">Buscar atividade por código ou descrição</label>
          <input id="cnae" className="entrada" placeholder="Ex.: 4639 ou atacadista" value={q} autoComplete="off"
            onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
          {q.trim().length >= 2 && achadas && (
            itens.length > 0 ? (
              <ul className="sugestoes">
                {itens.map((c) => (
                  <li key={c.codigo}>
                    <button type="button" onClick={() => adicionar(c)}><span className="mono">{formatarCnae(c.codigo)}</span>{c.descricao}</button>
                  </li>
                ))}
              </ul>
            ) : achadas.q === q && <span className="dica">Nenhuma atividade encontrada.</span>
          )}
        </div>
      )}
      {cnaes.map((c) => (
        <div className="cnae" key={c.codigo}>
          <span className="mono">{formatarCnae(c.codigo)}</span>
          <span>{c.descricao}</span>
          {c.principal ? <span className="etiqueta azul">Principal</span> : (
            <button type="button" className="botao" onClick={() => aoMudar(cnaes.map((x) => ({ ...x, principal: x.codigo === c.codigo })))}>Tornar principal</button>
          )}
          <button type="button" className="botao" aria-label={`Remover ${formatarCnae(c.codigo)}`} onClick={() => remover(c.codigo)}>×</button>
        </div>
      ))}
    </>
  )
}
