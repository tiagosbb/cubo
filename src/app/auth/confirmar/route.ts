import { NextResponse, type NextRequest } from 'next/server'
import { criarCliente } from '@/lib/supabase/servidor'

/** Destino do link de confirmação de e-mail. */
export async function GET(req: NextRequest) {
  const codigo = req.nextUrl.searchParams.get('code')
  const erro = codigo ? (await (await criarCliente()).auth.exchangeCodeForSession(codigo)).error : true
  return NextResponse.redirect(new URL(erro ? '/entrar?confirmacao=falhou' : '/', req.url))
}
