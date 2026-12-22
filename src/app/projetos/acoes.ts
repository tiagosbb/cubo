'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { buscarIpca } from '@/lib/dominio/ipca'
import { Projeto, type EntradaProjeto } from '@/lib/dominio/projeto'
import { criarCliente, mensagemDoBanco } from '@/lib/supabase/servidor'

const Id = z.uuid()

/** Busca no Banco Central e grava como nova carga. Devolve a mensagem de erro, se houver. */
async function atualizarIpca(projeto: string, dataBase: string): Promise<string | null> {
  let valores
  try {
    valores = await buscarIpca(dataBase)
  } catch (e) {
    console.error('Falha ao buscar o IPCA:', e)
    return 'O Banco Central não respondeu. Tente buscar o IPCA novamente em alguns minutos.'
  }
  const { error } = await (await criarCliente()).rpc('gravar_ipca', { p_projeto: projeto, p_data_base: dataBase, p_valores: valores })
  return error && mensagemDoBanco(error)
}

export async function salvarProjeto(id: string | null, entrada: EntradaProjeto): Promise<{ erro: string; campos: Record<string, string> }> {
  if (id !== null) Id.parse(id)
  const dados = Projeto.safeParse(entrada)
  if (!dados.success) {
    const campos: Record<string, string> = {}
    for (const i of dados.error.issues) campos[String(i.path[0])] ??= i.message
    return { erro: 'Confira os campos destacados.', campos }
  }
  const sb = await criarCliente()
  const { data: salvo, error } = await sb.rpc('salvar_projeto', { p_id: id, p_dados: dados.data })
  if (error) return { erro: mensagemDoBanco(error), campos: {} }

  // O IPCA gravado não muda sozinho: só há busca automática quando a data-base é nova.
  const { data: carga } = await sb
    .from('ipca_cargas').select('data_base').eq('projeto_id', salvo).order('buscado_em', { ascending: false }).limit(1).maybeSingle()
  const falhou = carga?.data_base !== dados.data.data_base && (await atualizarIpca(salvo, dados.data.data_base)) !== null
  revalidatePath(`/projetos/${salvo}`, 'layout')
  redirect(`/projetos/${salvo}?salvo=${falhou ? 'sem-ipca' : 'ok'}`)
}

export async function buscarIpcaNovamente(id: string): Promise<{ erro?: string }> {
  Id.parse(id)
  const { data } = await (await criarCliente()).from('projetos').select('data_base').eq('id', id).maybeSingle()
  if (!data) return { erro: 'Projeto não encontrado.' }
  const erro = await atualizarIpca(id, data.data_base)
  if (erro) return { erro }
  revalidatePath(`/projetos/${id}`)
  return {}
}

export async function desfazerCarga(projeto: string, carga: string): Promise<{ erro?: string }> {
  Id.parse(projeto)
  Id.parse(carga)
  const { error } = await (await criarCliente()).rpc('desfazer_importacao', { p_id: carga })
  if (error) return { erro: mensagemDoBanco(error) }
  revalidatePath(`/projetos/${projeto}`, 'layout')
  return {}
}
