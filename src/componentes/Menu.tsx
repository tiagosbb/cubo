'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { Perfil } from '@/lib/supabase/servidor'

const ICONES = {
  painel: 'M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z',
  projeto: 'M4 4h16v16H4zM8 9h8M8 13h8M8 17h5',
  importacao: 'M12 3v12M7 10l5 5 5-5M4 19h16',
  societaria: 'M12 3v6M6 15v-3h12v3M4 15h4v5H4zM16 15h4v5h-4zM9 3h6v5H9z',
  elaboracao: 'M4 4h16v16H4zM4 10h16M10 4v16',
  folha: 'M8 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 20v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2M17 8v8M14.5 10.5h4a1.5 1.5 0 0 1 0 3h-3',
  usuarios: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-2a4 4 0 0 1 4-4h6a4 4 0 0 1 4 4v2M19 8v6M16 11h6',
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

export function Menu({ projetoId, perfil }: { projetoId?: string; perfil: Perfil | null }) {
  const caminho = usePathname()
  const base = projetoId ? `/projetos/${projetoId}` : '/projetos/novo'
  const controle = perfil !== 'gestor' && perfil !== 'rh'
  const veFolha = perfil === 'administrador' || perfil === 'controladoria' || perfil === 'rh'
  const item = (href: string, nome: keyof typeof ICONES, rotulo: string, ativo: boolean) => (
    <Link className={`nav${ativo ? ' ativo' : ''}`} href={href} aria-current={ativo ? 'page' : undefined} title={rotulo}>
      <Icone nome={nome} />
      <span>{rotulo}</span>
    </Link>
  )
  return (
    <nav aria-label="Menu principal">
      {item('/', 'painel', 'Projetos', caminho === '/')}
      {(projetoId ? controle : perfil === 'administrador' || perfil === 'controladoria') && item(base, 'projeto', 'Abertura de projeto', caminho === base)}
      {projetoId && (
        <>
          {controle && item(`${base}/societaria`, 'societaria', 'Estrutura societária', caminho === `${base}/societaria`)}
          {controle && item(`${base}/importacao/contas`, 'importacao', 'Importação', caminho.startsWith(`${base}/importacao`))}
          {item(`${base}/elaboracao`, 'elaboracao', 'Elaboração', caminho.startsWith(`${base}/elaboracao`))}
          {veFolha && item(`${base}/folha`, 'folha', 'Folha', caminho === `${base}/folha`)}
          {controle && item(`${base}/aprovacoes`, 'aprovacoes', 'Aprovações', caminho.startsWith(`${base}/aprovacoes`))}
          {item(`${base}/realizado`, 'realizado', 'Orçado x realizado', caminho.startsWith(`${base}/realizado`))}
        </>
      )}
      {perfil === 'administrador' && item('/usuarios', 'usuarios', 'Usuários', caminho === '/usuarios')}
    </nav>
  )
}
