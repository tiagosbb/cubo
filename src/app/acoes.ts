'use server'

import { headers } from 'next/headers'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { criarCliente, mensagemDoBanco } from '@/lib/supabase/servidor'

export type EstadoForm = { erro?: string; ok?: string }

const Credenciais = z.object({ email: z.email('E-mail inválido.'), senha: z.string().min(1, 'Informe a senha.') })

export async function entrar(_: EstadoForm, form: FormData): Promise<EstadoForm> {
  const dados = Credenciais.safeParse(Object.fromEntries(form))
  if (!dados.success) return { erro: dados.error.issues[0].message }
  const { email, senha } = dados.data
  const sb = await criarCliente()

  if (form.get('modo') === 'criar') {
    if (senha.length < 10) return { erro: 'Use uma senha com pelo menos 10 caracteres.' }
    const h = await headers()
    const origem = h.get('origin') ?? `https://${h.get('host')}`
    const { data, error } = await sb.auth.signUp({ email, password: senha, options: { emailRedirectTo: `${origem}/auth/confirmar` } })
    if (error) {
      console.error('Cadastro recusado:', error.code)
      return { erro: error.code === 'weak_password' ? 'Senha fraca: use letras, números e símbolos.' : 'Não foi possível criar a conta. Se você já tem uma, entre com ela.' }
    }
    if (!data.session) return { ok: 'Enviamos um link de confirmação para o seu e-mail.' }
  } else {
    const { error } = await sb.auth.signInWithPassword({ email, password: senha })
    if (error?.code === 'email_not_confirmed') return { erro: 'Confirme seu e-mail pelo link que enviamos.' }
    if (error) return { erro: 'E-mail ou senha incorretos.' }
  }
  redirect('/')
}

export async function sair() {
  await (await criarCliente()).auth.signOut({ scope: 'local' })
  redirect('/entrar')
}

export async function criarOrganizacao(_: EstadoForm, form: FormData): Promise<EstadoForm> {
  const nome = String(form.get('nome') ?? '').trim()
  if (nome.length < 2 || nome.length > 200) return { erro: 'Informe o nome da organização.' }
  const { error } = await (await criarCliente()).rpc('criar_tenant', { p_nome: nome })
  if (error) return { erro: mensagemDoBanco(error) }
  redirect('/projetos/novo')
}

export async function aceitarConvite(_: EstadoForm, form: FormData): Promise<EstadoForm> {
  const { error } = await (await criarCliente()).rpc('aceitar_convite', { p_tenant: z.uuid().parse(form.get('tenant')) })
  if (error) return { erro: mensagemDoBanco(error) }
  redirect('/')
}
