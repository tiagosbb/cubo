'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { criarCliente, mensagemDoBanco } from '@/lib/supabase/servidor'

type Resposta = { erro?: string }

const Id = z.uuid()
const Centro = z.string().min(1).max(200)
const Comentario = z.string().max(2000, 'O comentário passa de 2.000 caracteres.')

async function chamar(projeto: string, funcao: string, parametros: Record<string, unknown>): Promise<Resposta> {
  Id.parse(projeto)
  const { error } = await (await criarCliente()).rpc(funcao, parametros)
  if (error) return { erro: mensagemDoBanco(error) }
  revalidatePath(`/projetos/${projeto}`, 'layout')
  return {}
}

const Abertura = z.object({
  prazo: z.iso.date('Informe o prazo.'),
  historico: z.boolean(),
  limite: z.string().transform((t) => Number(t.replace('%', '').replace(',', '.').trim() || NaN)).pipe(z.number('Informe o limite em %.').min(0).max(100, 'O limite vai até 100%.')),
})

export async function abrirCiclo(projeto: string, entrada: z.input<typeof Abertura>): Promise<Resposta> {
  const d = Abertura.safeParse(entrada)
  if (!d.success) return { erro: d.error.issues[0].message }
  return chamar(projeto, 'abrir_ciclo', { p_projeto: projeto, p_prazo: d.data.prazo, p_limite: d.data.limite, p_historico: d.data.historico })
}

const Linhas = z
  .array(z.object({
    conta: z.string().min(1).max(200),
    meses: z.array(z.string().regex(/^-?\d{1,16}\.\d{2}$/)).length(12),
    justificativa: z.string().max(2000, 'A justificativa passa de 2.000 caracteres.'),
  }))
  .max(5000)
export type LinhaAlterada = z.input<typeof Linhas>[number]

export async function salvarOrcamento(projeto: string, versao: string, centro: string, linhas: LinhaAlterada[], remover: string[]): Promise<Resposta> {
  const d = Linhas.safeParse(linhas)
  if (!d.success) return { erro: d.error.issues[0].message }
  return chamar(projeto, 'salvar_orcamento', { p_versao: Id.parse(versao), p_centro: Centro.parse(centro), p_linhas: d.data, p_remover: z.array(z.string().max(200)).max(5000).parse(remover) })
}

export async function submeterCentro(projeto: string, versao: string, centro: string): Promise<Resposta> {
  return chamar(projeto, 'submeter_centro', { p_versao: Id.parse(versao), p_centro: Centro.parse(centro) })
}

export async function revisarCentro(projeto: string, versao: string, centro: string, aprovar: boolean, comentario: string): Promise<Resposta> {
  const c = Comentario.safeParse(comentario)
  if (!c.success) return { erro: c.error.issues[0].message }
  return chamar(projeto, 'revisar_centro', { p_versao: Id.parse(versao), p_centro: Centro.parse(centro), p_aprovar: aprovar === true, p_comentario: c.data })
}

export async function congelarVersao(projeto: string, versao: string, congelar: boolean, comentario: string): Promise<Resposta> {
  const c = Comentario.safeParse(comentario)
  if (!c.success) return { erro: c.error.issues[0].message }
  return chamar(projeto, 'congelar_versao', { p_versao: Id.parse(versao), p_congelar: congelar === true, p_comentario: c.data })
}
