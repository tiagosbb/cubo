import Link from 'next/link'
import { sair } from '@/app/acoes'
import type { Perfil } from '@/lib/supabase/servidor'
import { Menu } from './Menu'

type Props = { email: string; organizacao: string; perfil: Perfil | null; projetoId?: string; topo?: React.ReactNode; children: React.ReactNode }

export function Casca({ email, organizacao, perfil, projetoId, topo, children }: Props) {
  return (
    <div className="casca">
      <div className="lateral">
        <Link href="/" className="marca">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/cubo-icone.svg" alt="" />
          <span>
            <strong className="titulo">Cubo Analytics</strong>
            <small>Módulo de Orçamento</small>
          </span>
        </Link>
        <Menu projetoId={projetoId} perfil={perfil} />
        <div className="usuario">
          {organizacao}
          <small>{email}</small>
          <form action={sair}>
            <button type="submit">Sair</button>
          </form>
        </div>
      </div>
      <div className="conteudo">
        <header className="topo">{topo ?? <strong>{organizacao}</strong>}</header>
        <main>{children}</main>
      </div>
    </div>
  )
}
