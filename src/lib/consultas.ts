import 'server-only'
import { notFound } from 'next/navigation'
import { cache } from 'react'
import { z } from 'zod'
import type { MesIpca } from './dominio/ipca'
import type { Status } from './dominio/orcamento'
import type { Empresa } from './dominio/societaria'
import type { Cadastro } from './importacao/cadastros'
import { criarCliente } from './supabase/servidor'

export type LinhaProjeto = {
  id: string; tipo_entidade: 'empresa' | 'grupo'; nome: string; cnpj: string | null
  tipo_demonstracao: 'individual' | 'consolidada' | 'combinada'; unidade_monetaria: 'unidades' | 'milhares' | 'milhoes'
  data_base: string; inicio_exercicio: number; ano_orcamento: number; cep: string | null; logradouro: string | null
  numero: string | null; complemento: string | null; cidade: string | null; uf: string | null; pais: string
  projeto_cnaes: { codigo: string; descricao: string; principal: boolean }[]
  versoes: { id: string; nome: string; tipo: string; status: string }[]
}

export type Carga = {
  id: string; cadastro: Cadastro; versao: number; arquivo: string; aba: string; total_linhas: number; linhas_validas: number
  avisos: number; erros: number; status: 'confirmada' | 'desfeita'; criado_por_email: string; criado_em: string
  desfeita_por_email: string | null; desfeita_em: string | null
}

export const TABELAS = { contas: 'contas', centros: 'centros_custo', unidades: 'unidades_negocio', cargos: 'cargos', saldos: 'saldos_cc', realizado: 'saldos_cc' } as const

export const obterProjeto = cache(async (id: string): Promise<LinhaProjeto> => {
  if (!z.uuid().safeParse(id).success) notFound()
  const sb = await criarCliente()
  const { data, error } = await sb
    .from('projetos')
    .select('*, projeto_cnaes(codigo, descricao, principal), versoes(id, nome, tipo, status)')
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

export type ResumoSaldo = { centro: string; contas: number; meses: number; total: string }

/** Totais por centro de custo de uma carga de saldos. */
export async function resumoSaldos(importacao: string): Promise<ResumoSaldo[]> {
  return lerFuncao<ResumoSaldo>('resumo_saldos', importacao)
}

export async function contasComSaldo(importacao: string): Promise<string[]> {
  return lerFuncao<string>('contas_com_saldo', importacao)
}

async function lerFuncao<T>(nome: string, importacao: string): Promise<T[]> {
  const sb = await criarCliente()
  // Sem tipos gerados do banco, o cliente não sabe que a função devolve uma lista.
  return lerTudo<T>((de, ate) => sb.rpc(nome, { p_importacao: importacao }).range(de, ate).overrideTypes<T[], { merge: false }>() as never)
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

export async function listarEmpresas(projeto: string): Promise<Empresa[]> {
  const sb = await criarCliente()
  return lerTudo<Empresa>((de, ate) =>
    sb
      .from('empresas')
      .select('id, nome, cnpj, vinculos:participacoes!participacoes_investida_id_projeto_id_tenant_id_fkey(investidora_id, capital_total, capital_votante, relacao, metodo, data_aquisicao)')
      .eq('projeto_id', projeto)
      .order('criado_em')
      .order('id')
      .range(de, ate)
      .returns<Empresa[]>())
}

export type Ciclo = {
  versao_id: string; inicio: string; prazo: string; limite_variacao: number; ipca: number | null; ipca_ate: string | null; meses_realizados: number
  /** Null quando o ciclo abriu sem histórico, com a matriz em branco. */
  saldos_id: string | null; contas_id: string; centros_id: string; calculado_em: string; calculado_por_email: string
}
export type ResumoCentro = {
  centro: string; finalidade: string; gestor: string | null; suplente: string | null; status: Status; submetido_em: string | null
  contas: number; realizado: string; proposta: string; orcado: string; sem_justificativa: number
}
export type EventoOrcamento = {
  id: number; conta: string | null; evento: string; novo: unknown; comentario: string | null; usuario_email: string; criado_em: string
}

export type Visao = 'conta' | 'linha' | 'centro' | 'unidade'
type Comparacao = { chave: string; nome: string | null; orcado_mes: string; realizado_mes: string; orcado_ano: string; realizado_ano: string }
export type Desvio = {
  centro: string; finalidade: string; gestor: string | null; suplente: string | null; conta: string; descricao: string; orcado: string; realizado: string
  justificativa: string | null; status: 'pendente' | 'enviada' | 'aceita' | 'devolvida'; comentario: string | null
}

/** Meses do exercício orçado que já têm realizado, em ordem. */
export async function mesesRealizados(projeto: string): Promise<string[]> {
  const { data, error } = await (await criarCliente()).rpc('meses_realizados', { p_projeto: projeto })
  if (error) throw new Error(error.message)
  return data as string[]
}

export async function compararOrcado(versao: string, mes: string, visao: Visao, centro: string | null): Promise<Comparacao[]> {
  const sb = await criarCliente()
  return lerTudo<Comparacao>((de, ate) => sb.rpc('orcado_realizado', { p_versao: versao, p_mes: mes, p_visao: visao, p_centro: centro }).range(de, ate).overrideTypes<Comparacao[], { merge: false }>() as never)
}

export async function listarDesvios(versao: string, mes: string): Promise<Desvio[]> {
  const sb = await criarCliente()
  return lerTudo<Desvio>((de, ate) => sb.rpc('listar_desvios', { p_versao: versao, p_mes: mes }).range(de, ate).overrideTypes<Desvio[], { merge: false }>() as never)
}

export const versaoOriginal = (p: LinhaProjeto) => p.versoes.find((v) => v.tipo === 'original')!

export async function obterCiclo(versao: string): Promise<Ciclo | null> {
  const { data, error } = await (await criarCliente()).from('ciclos').select('*').eq('versao_id', versao).maybeSingle<Ciclo>()
  if (error) throw new Error(error.message)
  return data
}

export async function resumoOrcamento(versao: string): Promise<ResumoCentro[]> {
  const sb = await criarCliente()
  return lerTudo<ResumoCentro>((de, ate) => sb.rpc('resumo_orcamento', { p_versao: versao }).range(de, ate).overrideTypes<ResumoCentro[], { merge: false }>() as never)
}

export type LinhaOrcamento = {
  conta: string; descricao: string; realizado_meses: number[]; realizado: number; proposta: number; meses: number[]; justificativa: string | null
  /** Calculada pela folha: o gestor vê, mas não altera. */
  folha: boolean
}

export async function linhasDoCentro(versao: string, centro: string): Promise<LinhaOrcamento[]> {
  const sb = await criarCliente()
  return lerTudo<LinhaOrcamento>((de, ate) => sb.from('orcamento_linhas').select('conta, descricao, realizado_meses, realizado, proposta, meses, justificativa, folha')
    .eq('versao_id', versao).eq('centro', centro).order('conta').range(de, ate).returns<LinhaOrcamento[]>())
}

/** Contas que podem entrar na matriz: analíticas de custo ou despesa, e as que vieram sem grupo. */
export async function contasOrcaveis(versao: string): Promise<{ codigo: string; descricao: string }[]> {
  const sb = await criarCliente()
  return lerTudo((de, ate) => sb.rpc('contas_orcaveis', { p_versao: versao }).range(de, ate))
}

export async function listarCargos(projeto: string): Promise<{ codigo: string; nome: string }[]> {
  const sb = await criarCliente()
  return lerTudo((de, ate) => sb.rpc('listar_cargos', { p_projeto: projeto }).range(de, ate))
}

export type Aviso = { email: string; enviado: boolean | null; criado_em: string }

/** O aviso mais recente de cada pessoa neste ciclo. */
export async function ultimosAvisos(versao: string): Promise<Aviso[]> {
  const sb = await criarCliente()
  const todos = await lerTudo<Aviso>((de, ate) => sb.from('avisos').select('email, enviado, criado_em').eq('versao_id', versao).order('id').range(de, ate).returns<Aviso[]>())
  return [...new Map(todos.map((a) => [a.email, a])).values()]
}

export type LinhaQuadro = { centro: string; cargo: string; nome: string; quantidades: number[] }

/** Quadro de pessoal de um centro de custo, ou de todos os que o usuário vê. */
export async function lerQuadro(versao: string, centro?: string): Promise<LinhaQuadro[]> {
  const sb = await criarCliente()
  return lerTudo<LinhaQuadro>((de, ate) => {
    const q = sb.from('quadro').select('centro, cargo, nome, quantidades').eq('versao_id', versao)
    return (centro === undefined ? q : q.eq('centro', centro)).order('centro').order('nome').order('cargo').range(de, ate).returns<LinhaQuadro[]>()
  })
}

export type ParametrosFolha = {
  encargos: number; reajuste: number; mes_reajuste: number
  conta_salarios: string; conta_provisoes: string; conta_encargos: string; conta_beneficios: string
}
export type ValorCargo = { cargo: string; salario: number; beneficios: number }

export async function lerFolha(versao: string): Promise<{ parametros: ParametrosFolha | null; valores: ValorCargo[] }> {
  const sb = await criarCliente()
  const [{ data: parametros, error }, valores] = await Promise.all([
    sb.from('folha_parametros').select('encargos, reajuste, mes_reajuste, conta_salarios, conta_provisoes, conta_encargos, conta_beneficios').eq('versao_id', versao).maybeSingle<ParametrosFolha>(),
    lerTudo<ValorCargo>((de, ate) => sb.from('folha_cargos').select('cargo, salario, beneficios').eq('versao_id', versao).order('cargo').range(de, ate).returns<ValorCargo[]>()),
  ])
  if (error) throw new Error(error.message)
  return { parametros, valores }
}

/** Eventos do centro de custo, mais os da versão inteira quando `centro` é null. */
export async function historicoOrcamento(versao: string, centro: string | null, limite: number): Promise<EventoOrcamento[]> {
  const base = (await criarCliente()).from('orcamento_historico').select('id, conta, evento, novo, comentario, usuario_email, criado_em').eq('versao_id', versao)
  const { data, error } = await (centro === null ? base.is('centro', null) : base.eq('centro', centro))
    .order('id', { ascending: false }).limit(limite).returns<EventoOrcamento[]>()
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
