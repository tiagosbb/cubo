import 'server-only'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { z } from 'zod'
import type { MesIpca } from './dominio/ipca'
import type { Cadastro } from './importacao/cadastros'
import { criarCliente } from './supabase/servidor'

export type LinhaProjeto = {
  id: string; tipo_entidade: 'empresa' | 'grupo'; nome: string; cnpj: string | null
  tipo_demonstracao: 'individual' | 'consolidada' | 'combinada'; unidade_monetaria: 'unidades' | 'milhares' | 'milhoes'
  data_base: string; inicio_exercicio: number; ano_orcamento: number; cep: string | null; logradouro: string | null
  numero: string | null; complemento: string | null; cidade: string | null; uf: string | null; pais: string
  projeto_cnaes: { codigo: string; descricao: string; principal: boolean }[]
  versoes: { nome: string; tipo: string; status: string }[]
}

export type Carga = {
  id: string; cadastro: Cadastro; versao: number; arquivo: string; aba: string; total_linhas: number; linhas_validas: number
  avisos: number; erros: number; status: 'confirmada' | 'desfeita'; criado_por_email: string; criado_em: string
  desfeita_por_email: string | null; desfeita_em: string | null
}

export const obterProjeto = cache(async (id: string): Promise<LinhaProjeto> => {
  if (!z.uuid().safeParse(id).success) notFound()
  const sb = await criarCliente()
  const { data, error } = await sb
    .from('projetos')
    .select('*, projeto_cnaes(codigo, descricao, principal), versoes(nome, tipo, status)')
    .eq('id', id)
    .maybeSingle<LinhaProjeto>()
  if (error) throw new Error(error.message)
  if (!data) notFound()
  return data
})

export const listarCargas = cache(async (projeto: string): Promise<Carga[]> => {
  const sb = await criarCliente()
  const { data, error } = await sb
    .from('importacoes')
    .select('id, cadastro, versao, arquivo, aba, total_linhas, linhas_validas, avisos, erros, status, criado_por_email, criado_em, desfeita_por_email, desfeita_em')
    .eq('projeto_id', projeto)
    .order('criado_em', { ascending: false })
    .returns<Carga[]>()
  if (error) throw new Error(error.message)
  return data
})

export async function cargaVigente(projeto: string, cadastro: Cadastro): Promise<Carga | undefined> {
  return (await listarCargas(projeto))
    .filter((c) => c.cadastro === cadastro && c.status === 'confirmada')
    .sort((a, b) => b.versao - a.versao)[0]
}

/** Última busca do IPCA. Só vale para o projeto se `data_base` ainda for a mesma. */
export async function obterIpca(projeto: string) {
  const sb = await criarCliente()
  const { data, error } = await sb
    .from('ipca_cargas')
    .select('data_base, buscado_em, buscado_por_email, ipca_valores(mes, variacao)')
    .eq('projeto_id', projeto)
    .order('buscado_em', { ascending: false })
    .limit(1)
    .maybeSingle<{ data_base: string; buscado_em: string; buscado_por_email: string; ipca_valores: MesIpca[] }>()
  if (error) throw new Error(error.message)
  return data
}

/** Lê todas as linhas de uma consulta: a API do Supabase devolve no máximo 1.000 por página. */
export async function lerTudo<T>(pagina: (de: number, ate: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const tudo: T[] = []
  for (;;) {
    const { data, error } = await pagina(tudo.length, tudo.length + 999)
    if (error) throw new Error(error.message)
    tudo.push(...(data ?? []))
    if (!data || data.length < 1000) return tudo
  }
}
