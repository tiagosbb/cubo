'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { criarCliente, mensagemDoBanco } from '@/lib/supabase/servidor'

const Alvo = z.object({ projeto: z.uuid(), versao: z.uuid(), centro: z.string().min(1).max(200), conta: z.string().min(1).max(200), mes: z.iso.date() })
export type AlvoDesvio = z.infer<typeof Alvo>
const Texto = z.string().max(2000, 'O texto passa de 2.000 caracteres.')

async function chamar(alvo: AlvoDesvio, funcao: string, texto: string, extras: (texto: string) => Record<string, unknown>): Promise<{ erro?: string }> {
  const a = Alvo.parse(alvo)
  const t = Texto.safeParse(texto)
  if (!t.success) return { erro: t.error.issues[0].message }
  const { error } = await (await criarCliente()).rpc(funcao, { p_versao: a.versao, p_centro: a.centro, p_conta: a.conta, p_mes: a.mes, ...extras(t.data) })
  if (error) return { erro: mensagemDoBanco(error) }
  revalidatePath(`/projetos/${a.projeto}/realizado`)
  return {}
}

export async function justificarDesvio(alvo: AlvoDesvio, texto: string) {
  return chamar(alvo, 'justificar_desvio', texto, (t) => ({ p_justificativa: t }))
}

export async function revisarDesvio(alvo: AlvoDesvio, aceitar: boolean, texto: string) {
  return chamar(alvo, 'revisar_desvio', texto, (t) => ({ p_aceitar: aceitar === true, p_comentario: t }))
}
