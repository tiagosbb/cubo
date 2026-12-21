import { z } from 'zod'
import { cnpjValido, limparCnpj } from './cnpj'

const opcional = (max: number) =>
  z.string().trim().max(max).transform((v) => v || null)

export const MESES = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto',
  'Setembro', 'Outubro', 'Novembro', 'Dezembro']

export const UNIDADES = { unidades: 'Reais', milhares: 'Reais mil', milhoes: 'Reais milhões' } as const
export const SIGLA_UNIDADE = { unidades: 'R$', milhares: 'R$ mil', milhoes: 'R$ milhões' } as const

export const Projeto = z
  .object({
    tipo_entidade: z.enum(['empresa', 'grupo']),
    nome: z.string().trim().min(2, 'Informe o nome.').max(200),
    cnpj: z
      .string()
      .transform(limparCnpj)
      .refine((v) => v === '' || cnpjValido(v), 'CNPJ inválido: confira os dígitos.')
      .transform((v) => v || null),
    tipo_demonstracao: z.enum(['individual', 'consolidada', 'combinada']),
    unidade_monetaria: z.enum(['unidades', 'milhares', 'milhoes']),
    data_base: z.iso.date('Informe a data-base.').refine((d) => d >= '2000-01-01' && d < '2100-01-01', 'Data-base fora do intervalo aceito.'),
    inicio_exercicio: z.coerce.number().int().min(1).max(12),
    ano_orcamento: z.coerce.number().int(),
    cep: z
      .string()
      .transform((v) => v.replace(/\D/g, ''))
      .refine((v) => v === '' || v.length === 8, 'O CEP tem 8 dígitos.')
      .transform((v) => v || null),
    logradouro: opcional(200),
    numero: opcional(20),
    complemento: opcional(100),
    cidade: opcional(100),
    uf: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => v === '' || /^[A-Z]{2}$/.test(v), 'Use a sigla com 2 letras.')
      .transform((v) => v || null),
    pais: z.string().trim().max(60).transform((v) => v || 'Brasil'),
    cnaes: z
      .array(z.object({ codigo: z.string().regex(/^\d{7}$/), descricao: z.string().max(400), principal: z.boolean() }))
      .max(100),
  })
  .superRefine((p, ctx) => {
    const erro = (campo: string, message: string) => ctx.addIssue({ code: 'custom', path: [campo], message })
    if (p.tipo_entidade === 'empresa' && !p.cnpj) erro('cnpj', 'Informe o CNPJ da empresa.')
    if (p.tipo_entidade === 'empresa' && p.tipo_demonstracao !== 'individual')
      erro('tipo_demonstracao', 'Para empresa, a demonstração é sempre individual.')
    const ano = Number(p.data_base.slice(0, 4))
    if (p.ano_orcamento < ano || p.ano_orcamento > ano + 1)
      erro('ano_orcamento', 'O ano orçado deve ser o da data-base ou o seguinte.')
    if (p.cnaes.length > 0 && p.cnaes.filter((c) => c.principal).length !== 1)
      erro('cnaes', 'Marque uma única atividade como principal.')
  })

export type EntradaProjeto = z.input<typeof Projeto>

export function formatarCnae(c: string): string {
  return `${c.slice(0, 4)}-${c.slice(4, 5)}/${c.slice(5)}`
}

export function formatarData(iso: string): string {
  return iso.slice(0, 10).split('-').reverse().join('/')
}

export function formatarPercentual(v: number): string {
  return `${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`
}

export function formatarDataHora(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' })
}
