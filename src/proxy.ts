import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { configSupabase } from './lib/supabase/config'

const PUBLICAS = ['/entrar', '/auth/']

/** Renova a sessão e manda para o login quem não entrou. Os dados são protegidos pela RLS, não por aqui. */
export async function proxy(req: NextRequest) {
  let resp = NextResponse.next({ request: req })
  const sb = createServerClient(...configSupabase(), {
    cookies: {
      getAll: () => req.cookies.getAll(),
      setAll: (novos) => {
        for (const { name, value } of novos) req.cookies.set(name, value)
        resp = NextResponse.next({ request: req })
        for (const { name, value, options } of novos) resp.cookies.set(name, value, options)
      },
    },
  })
  const { data } = await sb.auth.getClaims()
  const { pathname } = req.nextUrl
  if (!data?.claims && !PUBLICAS.some((p) => pathname.startsWith(p))) {
    if (pathname.startsWith('/api/')) return NextResponse.json({ erro: 'Sua sessão expirou. Entre novamente.' }, { status: 401 })
    return NextResponse.redirect(new URL('/entrar', req.url))
  }
  return resp
}

export const config = { matcher: ['/((?!_next/static|_next/image|.*\\.svg$|favicon.ico).*)'] }
