import { z } from 'zod'
import { cnpjValido, limparCnpj } from './cnpj'

export const RELACOES = { controlada: 'Controlada', coligada: 'Coligada', controle_conjunto: 'Controle conjunto', controle_comum: 'Controle comum' } as const
export const METODOS = { integral: 'Integral', equivalencia: 'Equivalência patrimonial' } as const
export type Relacao = keyof typeof RELACOES
export type Metodo = keyof typeof METODOS

/** Só quem controla consolida integralmente. */
export const admiteIntegral = (r: Relacao) => r === 'controlada' || r === 'controle_comum'

export type Vinculo = {
  investidora_id: string; capital_total: number; capital_votante: number
  relacao: Relacao; metodo: Metodo; data_aquisicao: string | null
}
export type Empresa = { id: string; nome: string; cnpj: string | null; vinculos: Vinculo[] }

/** "80", "80,5" ou "33,3333%" em pontos percentuais. */
function percentual(minimo: 'positivo' | 'zero') {
  return z.string().transform((t, ctx) => {
    const limpo = t.replace(/[%\s]/g, '').replace(',', '.')
    const n = /^\d{1,3}(\.\d{1,4})?$/.test(limpo) ? Number(limpo) : NaN
    if (!(n <= 100) || (minimo === 'positivo' && n === 0)) {
      ctx.addIssue({ code: 'custom', message: 'Informe um percentual de até 100, com no máximo 4 casas.' })
      return z.NEVER
    }
    return n
  })
}

export const EntradaEmpresa = z.object({
  nome: z.string().trim().min(2, 'Informe o nome da empresa.').max(200),
  cnpj: z
    .string()
    .transform(limparCnpj)
    .refine((v) => v === '' || cnpjValido(v), 'CNPJ inválido: confira os dígitos.')
    .transform((v) => v || null),
  vinculos: z
    .array(
      z
        .object({
          investidora_id: z.uuid('Escolha a investidora.'),
          capital_total: percentual('positivo'),
          capital_votante: percentual('zero'),
          relacao: z.enum(['controlada', 'coligada', 'controle_conjunto', 'controle_comum']),
          metodo: z.enum(['integral', 'equivalencia']),
          data_aquisicao: z.union([z.literal('').transform(() => null), z.iso.date('Data inválida.')]),
        })
        .refine((v) => v.metodo === 'equivalencia' || admiteIntegral(v.relacao), { path: ['metodo'], message: 'Sem controle, o método é equivalência patrimonial.' }),
    )
    .max(20)
    .refine((v) => new Set(v.map((x) => x.investidora_id)).size === v.length, 'A mesma investidora aparece duas vezes.'),
})
export type EntradaEmpresa = z.input<typeof EntradaEmpresa>

export type Posicao = Empresa & {
  /** Participação efetiva do topo do grupo, em pontos percentuais. */
  efetiva: number
  nivel: number
  /** Coluna no organograma; pode ser fracionária. */
  coluna: number
}

/**
 * Participação efetiva: soma, por todos os caminhos até o topo, do produto das participações no
 * capital total (80% de 60% = 48%). Empresas sem investidora são o topo e valem 100%.
 */
export function montarOrganograma(empresas: Empresa[]): Posicao[] {
  const porId = new Map(empresas.map((e) => [e.id, e]))
  const memo = new Map<string, { efetiva: number; nivel: number }>()
  const calcular = (e: Empresa): { efetiva: number; nivel: number } => {
    const pronto = memo.get(e.id)
    if (pronto) return pronto
    const r = { efetiva: e.vinculos.length ? 0 : 100, nivel: 0 }
    for (const v of e.vinculos) {
      const acima = calcular(porId.get(v.investidora_id)!)
      r.efetiva += (acima.efetiva * v.capital_total) / 100
      r.nivel = Math.max(r.nivel, acima.nivel + 1)
    }
    memo.set(e.id, r)
    return r
  }

  // No desenho, cada empresa fica sob a investidora de maior participação; as demais só ganham a linha.
  const principal = (e: Empresa) => e.vinculos.toSorted((a, b) => b.capital_total - a.capital_total)[0]?.investidora_id ?? null
  const filhas = Map.groupBy<string | null, Empresa>(empresas, principal)
  const coluna = new Map<string, number>()
  let livre = 0
  const posicionar = (e: Empresa): number => {
    const abaixo = (filhas.get(e.id) ?? []).map(posicionar)
    const c = abaixo.length ? (abaixo[0] + abaixo[abaixo.length - 1]) / 2 : livre++
    coluna.set(e.id, c)
    return c
  }
  for (const topo of filhas.get(null) ?? []) posicionar(topo)

  return empresas.map((e) => ({ ...e, ...calcular(e), coluna: coluna.get(e.id)! }))
}
