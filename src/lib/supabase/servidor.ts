import 'server-only'
import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { cache } from 'react'
import { configSupabase } from './config'

export async function criarCliente() {
  const jar = await cookies()
  return createServerClient(...configSupabase(), {
    cookies: {
      getAll: () => jar.getAll(),
      setAll: (novos) => {
        try {
          for (const { name, value, options } of novos) jar.set(name, value, options)
        } catch {
          // Server Components não gravam cookies; o proxy renova a sessão.
        }
      },
    },
  })
}

export type Sessao = { email: string; tenant: { id: string; nome: string } | null; perfil: string | null; podeEditar: boolean }

/** Sessão do usuário, ou null se não houver login. */
export const obterSessao = cache(async (): Promise<Sessao | null> => {
  const sb = await criarCliente()
  const { data } = await sb.auth.getClaims()
  if (!data?.claims) return null
  const { data: membro, error } = await sb
    .from('membros')
    .select('perfil, tenants(id, nome)')
    .eq('usuario_id', data.claims.sub)
    .maybeSingle<{ perfil: string; tenants: { id: string; nome: string } }>()
  if (error) throw new Error(`Falha ao ler a organização: ${error.message}`)
  return {
    email: String(data.claims.email ?? ''),
    tenant: membro?.tenants ?? null,
    perfil: membro?.perfil ?? null,
    podeEditar: membro?.perfil === 'administrador' || membro?.perfil === 'controladoria',
  }
})

/** Para páginas: garante login e organização, redirecionando quando faltam. */
export async function exigirSessao() {
  const s = await obterSessao()
  if (!s) redirect('/entrar')
  if (!s.tenant) redirect('/')
  return { ...s, tenant: s.tenant }
}

/** Mensagens levantadas pelas funções do banco (P0001) são para o usuário; as demais vão só para o log. */
export function mensagemDoBanco(erro: { code?: string; message: string }): string {
  if (erro.code === 'P0001') return erro.message
  console.error('Erro do banco:', erro)
  return 'Não foi possível gravar. Tente novamente em instantes.'
}
