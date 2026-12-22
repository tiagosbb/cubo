'use client'

import { useState } from 'react'
import { normalizar } from '@/lib/importacao/cadastros'
import type { LinhaGrade } from './Grade'

type Props = { contas: { codigo: string; descricao: string }[]; linhas: LinhaGrade[]; aoMarcar: (codigo: string, marcada: boolean) => void }

const VISIVEIS = 200

/** Lista em que o gestor marca as contas que o centro de custo usa. */
export function SeletorContas({ contas, linhas, aoMarcar }: Props) {
  const [aberto, setAberto] = useState(linhas.length === 0)
  const [busca, setBusca] = useState('')
  const [soMarcadas, setSoMarcadas] = useState(false)
  const [confirmar, setConfirmar] = useState<string>()
  const marcadas = new Map(linhas.map((l) => [l.conta, l]))
  const termo = normalizar(busca)
  const achadas = contas.filter((c) => (!soMarcadas || marcadas.has(c.codigo)) && (!termo || normalizar(`${c.codigo} ${c.descricao}`).includes(termo)))

  const mudar = (codigo: string, marcada: boolean) => {
    // Desmarcar apaga os valores da linha: pede um segundo clique quando há algo digitado.
    const preenchida = marcadas.get(codigo)?.meses.some((v) => v !== 0)
    if (!marcada && preenchida && confirmar !== codigo) return setConfirmar(codigo)
    setConfirmar(undefined)
    aoMarcar(codigo, marcada)
  }

  return (
    <details className="cartao seletor" open={aberto} onToggle={(e) => setAberto(e.currentTarget.open)}>
      <summary>Contas deste centro de custo · {linhas.length.toLocaleString('pt-BR')} de {contas.length.toLocaleString('pt-BR')} marcadas</summary>
      {aberto && (
        <>
          <div className="acoes" style={{ marginTop: 12 }}>
            <input type="search" className="entrada" style={{ width: 280 }} placeholder="Buscar por código ou nome" aria-label="Buscar conta para marcar" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <label className="acoes"><input type="checkbox" checked={soMarcadas} onChange={(e) => setSoMarcadas(e.target.checked)} /> Só as marcadas</label>
          </div>
          <div className="lista">
            {achadas.slice(0, VISIVEIS).map((c) => {
              const linha = marcadas.get(c.codigo)
              const fixa = linha !== undefined && (linha.folha || linha.realizado !== 0 || linha.proposta !== 0)
              return (
                <label key={c.codigo} title={fixa ? 'Calculada pela folha ou com realizado do ano anterior: não sai da matriz.' : undefined}>
                  <input type="checkbox" checked={linha !== undefined} disabled={fixa} onChange={(e) => mudar(c.codigo, e.target.checked)} />
                  <span>
                    <span className="mono">{c.codigo}</span> {c.descricao}
                    {confirmar === c.codigo && <span className="erro" role="alert"> Tem valores. Clique de novo para tirar a conta e apagá-los.</span>}
                  </span>
                </label>
              )
            })}
          </div>
          {achadas.length === 0 && <p className="dica">Nenhuma conta encontrada.</p>}
          {achadas.length > VISIVEIS && <p className="dica">Mostrando {VISIVEIS} de {achadas.length.toLocaleString('pt-BR')}. Busque pelo código ou pelo nome.</p>}
        </>
      )}
    </details>
  )
}
