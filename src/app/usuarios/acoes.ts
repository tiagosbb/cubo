'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import type { EstadoForm } from '@/app/acoes'
import { criarCliente, mensagemDoBanco, PERFIS, type Perfil } from '@/lib/supabase/servidor'

const PerfilValido = z.enum(Object.keys(PERFIS) as [Perfil, ...Perfil[]])
const Convite = z.object({ email: z.email('E-mail inválido.'), perfil: PerfilValido })

async function chamar(funcao: string, parametros: Record<string, unknown>): Promise<{ erro?: string }> {
  const { error } = await (await criarCliente()).rpc(funcao, parametros)
  if (error) return { erro: mensagemDoBanco(error) }
  revalidatePath('/usuarios')
  return {}
}

export async function convidar(_: EstadoForm, form: FormData): Promise<EstadoForm> {
  const d = Convite.safeParse(Object.fromEntries(form))
  if (!d.success) return { erro: d.error.issues[0].message }
  const r = await chamar('salvar_convite', { p_email: d.data.email, p_perfil: d.data.perfil })
  return r.erro ? r : { ok: `Acesso liberado para ${d.data.email}. A pessoa entra criando uma conta com este e-mail.` }
}

export async function excluirConvite(email: string) {
  return chamar('excluir_convite', { p_email: z.string().max(320).parse(email) })
}

export async function mudarPerfil(usuario: string, _: EstadoForm, form: FormData): Promise<EstadoForm> {
  const r = await chamar('mudar_perfil', { p_usuario: z.uuid().parse(usuario), p_perfil: PerfilValido.parse(form.get('perfil')) })
  return r.erro ? r : { ok: 'Perfil alterado.' }
}

export async function removerUsuario(usuario: string) {
  return chamar('mudar_perfil', { p_usuario: z.uuid().parse(usuario), p_perfil: null })
}
