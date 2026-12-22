'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { EntradaEmpresa } from '@/lib/dominio/societaria'
import { criarCliente, mensagemDoBanco } from '@/lib/supabase/servidor'

const Id = z.uuid()

/** Em `campos`, a chave é o caminho do campo: "cnpj" ou "vinculos.0.capital_total". */
export type Resposta = { id?: string; erro?: string; campos?: Record<string, string> }

export async function salvarEmpresa(projeto: string, id: string | null, entrada: EntradaEmpresa): Promise<Resposta> {
  Id.parse(projeto)
  if (id !== null) Id.parse(id)
  const dados = EntradaEmpresa.safeParse(entrada)
  if (!dados.success) {
    const campos: Record<string, string> = {}
    for (const i of dados.error.issues) campos[i.path.join('.')] ??= i.message
    return { erro: campos.vinculos ?? 'Confira os campos destacados.', campos }
  }
  const { nome, cnpj, vinculos } = dados.data
  const { data, error } = await (await criarCliente()).rpc('salvar_empresa', { p_projeto: projeto, p_id: id, p_nome: nome, p_cnpj: cnpj, p_vinculos: vinculos })
  if (error) return { erro: mensagemDoBanco(error) }
  revalidatePath(`/projetos/${projeto}`, 'layout')
  return { id: data }
}

export async function excluirEmpresa(projeto: string, id: string): Promise<Resposta> {
  Id.parse(projeto)
  const { error } = await (await criarCliente()).rpc('excluir_empresa', { p_id: Id.parse(id) })
  if (error) return { erro: mensagemDoBanco(error) }
  revalidatePath(`/projetos/${projeto}`, 'layout')
  return {}
}
