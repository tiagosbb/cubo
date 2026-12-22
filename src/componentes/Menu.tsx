'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'

const ICONES = {
  painel: 'M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z',
  projeto: 'M4 4h16v16H4zM8 9h8M8 13h8M8 17h5',
  importacao: 'M12 3v12M7 10l5 5 5-5M4 19h16',
  societaria: 'M12 3v6M6 15v-3h12v3M4 15h4v5H4zM16 15h4v5h-4zM9 3h6v5H9z',
  elaboracao: 'M4 4h16v16H4zM4 10h16M10 4v16',
  aprovacoes: 'M5 12l4 4 10-10',
  realizado: 'M5 20V10M12 20V4M19 20v-7',
}

function Icone({ nome }: { nome: keyof typeof ICONES }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONES[nome]} />
    </svg>
  )
}

export function Menu({ projetoId }: { projetoId?: string }) {
  const caminho = usePathname()
  const base = projetoId ? `/projetos/${projetoId}` : '/projetos/novo'
  const item = (href: string, nome: keyof typeof ICONES, rotulo: string, ativo: boolean) => (
    <Link className={`nav${ativo ? ' ativo' : ''}`} href={href} aria-current={ativo ? 'page' : undefined}>
      <Icone nome={nome} />
      {rotulo}
    </Link>
  )
  const breve = (nome: keyof typeof ICONES, rotulo: string) => (
    <span className="nav breve">
      <Icone nome={nome} />
      {rotulo}
      <small>em breve</small>
    </span>
  )
  return (
    <nav aria-label="Menu principal">
      {item('/', 'painel', 'Projetos', caminho === '/')}
      {item(base, 'projeto', 'Abertura de projeto', caminho === base)}
      {projetoId && item(`${base}/societaria`, 'societaria', 'Estrutura societária', caminho === `${base}/societaria`)}
      {projetoId && item(`${base}/importacao/contas`, 'importacao', 'Importação', caminho.startsWith(`${base}/importacao`))}
      {projetoId && item(`${base}/elaboracao`, 'elaboracao', 'Elaboração', caminho.startsWith(`${base}/elaboracao`))}
      {projetoId && item(`${base}/aprovacoes`, 'aprovacoes', 'Aprovações', caminho.startsWith(`${base}/aprovacoes`))}
      {breve('realizado', 'Orçado x realizado')}
    </nav>
  )
}
