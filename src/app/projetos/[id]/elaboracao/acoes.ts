'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { ciclosParaAviso, enviarEmails, textoDoAviso } from '@/lib/email'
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

const Quadro = z
  .array(z.object({ cargo: z.string().min(1).max(200), quantidades: z.array(z.number().int().min(0).max(100_000)).length(12) }))
  .max(5000)

export async function salvarQuadro(projeto: string, versao: string, centro: string, linhas: z.input<typeof Quadro>): Promise<Resposta> {
  const d = Quadro.safeParse(linhas)
  if (!d.success) return { erro: 'Informe quantidades inteiras, de 0 a 100.000.' }
  return chamar(projeto, 'salvar_quadro', { p_versao: Id.parse(versao), p_centro: Centro.parse(centro), p_linhas: d.data })
}

type Aviso = { id: number; email: string; centros: string[] }

/** Convida e avisa por e-mail os gestores com centros abertos. */
export async function avisarGestores(projeto: string, versao: string): Promise<{ erro?: string; enviados?: number; falhas?: string[] }> {
  const dados = await ciclosParaAviso(Id.parse(projeto), Id.parse(versao))
  if ('erro' in dados) return dados
  const sb = await criarCliente()
  const { data, error } = await sb.rpc('reservar_avisos', { p_versao: versao })
  if (error) return { erro: mensagemDoBanco(error) }
  const avisos = data as Aviso[]
  const falhas = await enviarEmails(avisos.map((a) => ({ chave: a.id, para: a.email, ...textoDoAviso(dados, a.centros) })))
  const { error: fim } = await sb.rpc('concluir_avisos', { p_enviados: avisos.filter((a) => !falhas.has(a.id)).map((a) => a.id), p_falhas: [...falhas] })
  if (fim) console.error('Avisos enviados, mas sem registro do resultado:', fim)
  revalidatePath(`/projetos/${projeto}/elaboracao`)
  return { enviados: avisos.length - falhas.size, falhas: avisos.filter((a) => falhas.has(a.id)).map((a) => a.email) }
}
