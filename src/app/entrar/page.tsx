import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { FormularioSimples } from '@/componentes/FormularioSimples'
import { obterSessao } from '@/lib/supabase/servidor'
import { entrar } from '../acoes'

export const metadata: Metadata = { title: 'Entrar' }

export default async function Pagina({ searchParams }: { searchParams: Promise<{ criar?: string; confirmacao?: string }> }) {
  const { criar, confirmacao } = await searchParams
  if (await obterSessao()) redirect('/')
  const criando = criar !== undefined
  return (
    <div className="entrada-pagina">
      <div className="cartao">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/cubo-icone.svg" alt="Cubo Analytics" width={56} height={56} style={{ borderRadius: 12 }} />
        <h1>{criando ? 'Criar conta' : 'Entrar'}</h1>
        {confirmacao && <p className="aviso falha">O link de confirmação expirou ou foi aberto em outro navegador. Tente entrar com sua senha.</p>}
        <FormularioSimples key={String(criando)} acao={entrar} botao={criando ? 'Criar conta' : 'Entrar'}>
          <input type="hidden" name="modo" value={criando ? 'criar' : 'entrar'} />
          <div className="campo">
            <label htmlFor="email">E-mail</label>
            <input id="email" name="email" type="email" className="entrada" autoComplete="email" required />
          </div>
          <div className="campo">
            <label htmlFor="senha">Senha</label>
            <input id="senha" name="senha" type="password" className="entrada" autoComplete={criando ? 'new-password' : 'current-password'} minLength={criando ? 10 : undefined} required />
            {criando && <span className="dica">Pelo menos 10 caracteres.</span>}
          </div>
        </FormularioSimples>
        <p>{criando ? <Link href="/entrar">Já tenho conta</Link> : <Link href="/entrar?criar">Criar uma conta</Link>}</p>
      </div>
    </div>
  )
}
