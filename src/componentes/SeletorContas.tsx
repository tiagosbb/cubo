'use client'

import { useEffect, useRef, useState } from 'react'
import { normalizar } from '@/lib/importacao/cadastros'
import type { LinhaGrade } from './Grade'

type Props = { contas: { codigo: string; descricao: string }[]; linhas: LinhaGrade[]; aoMarcar: (codigo: string, marcada: boolean) => void }

/** Campo que abre a lista de todas as contas, para o gestor marcar as que o centro de custo usa. */
export function SeletorContas({ contas, linhas, aoMarcar }: Props) {
  const [aberto, setAberto] = useState(false)
  const campo = useRef<HTMLDivElement>(null)
  const botao = useRef<HTMLButtonElement>(null)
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

  const fechar = () => {
    setAberto(false)
    setConfirmar(undefined)
    botao.current?.focus()
  }

  useEffect(() => {
    if (!aberto) return
    const fora = (e: PointerEvent) => { if (!campo.current?.contains(e.target as Node)) setAberto(false) }
    document.addEventListener('pointerdown', fora)
    return () => document.removeEventListener('pointerdown', fora)
  }, [aberto])

  return (
    <div className="seletor" ref={campo} onKeyDown={(e) => { if (e.key === 'Escape' && aberto) fechar() }}>
      <span className="rotulo" id="rotulo-contas">Contas deste centro de custo</span>
      <button type="button" ref={botao} className="entrada campo-contas" aria-expanded={aberto} aria-controls="lista-contas" aria-describedby="rotulo-contas" onClick={() => setAberto(!aberto)}>
        <span>{linhas.length === 0 ? 'Clique para escolher as contas' : `${linhas.length.toLocaleString('pt-BR')} de ${contas.length.toLocaleString('pt-BR')} contas marcadas`}</span>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d={aberto ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} /></svg>
      </button>
      {aberto && (
        <div className="painel" id="lista-contas" role="group" aria-labelledby="rotulo-contas">
          <div className="entre">
            <input type="search" className="entrada" autoFocus placeholder="Buscar por código ou nome" aria-label="Buscar conta para marcar" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <label className="acoes"><input type="checkbox" checked={soMarcadas} onChange={(e) => setSoMarcadas(e.target.checked)} /> Só as marcadas</label>
            <button type="button" className="botao p" onClick={fechar}>Concluir</button>
          </div>
          <div className="lista">
            {achadas.map((c) => {
              const linha = marcadas.get(c.codigo)
              const fixa = linha !== undefined && (linha.folha || linha.realizado !== 0 || linha.proposta !== 0)
              return (
                <label key={c.codigo} title={fixa ? 'Calculada pela folha ou com realizado do ano anterior: não sai da matriz.' : undefined}>
                  <input type="checkbox" checked={linha !== undefined} disabled={fixa} onChange={(e) => mudar(c.codigo, e.target.checked)} />
                  <span className="mono">{c.codigo}</span>
                  <span>
                    {c.descricao}
                    {confirmar === c.codigo && <span className="erro" role="alert"> Tem valores. Clique de novo para tirar a conta e apagá-los.</span>}
                  </span>
                </label>
              )
            })}
            {achadas.length === 0 && <p className="dica">Nenhuma conta encontrada.</p>}
          </div>
        </div>
      )}
    </div>
  )
}
