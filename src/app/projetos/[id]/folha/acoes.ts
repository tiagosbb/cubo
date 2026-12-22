'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { criarCliente, mensagemDoBanco } from '@/lib/supabase/servidor'

const Percentual = (nome: string, max: number) =>
  z.string().transform((t) => Number(t.replace('%', '').replace(',', '.').trim() || NaN)).pipe(z.number(`Informe ${nome} em %.`).min(0, `${nome} não pode ser negativo.`).max(max, `O máximo para ${nome} é ${max}%.`))
const Conta = z.string().min(1, 'Escolha as quatro contas da folha.').max(200)
const Valor = z.string().regex(/^\d{1,16}\.\d{2}$/)
const Entrada = z.object({
  parametros: z.object({
    encargos: Percentual('os encargos', 200), reajuste: Percentual('o reajuste', 100), mes_reajuste: z.coerce.number().int().min(1).max(12),
    conta_salarios: Conta, conta_provisoes: Conta, conta_encargos: Conta, conta_beneficios: Conta,
  }),
  cargos: z.array(z.object({ cargo: z.string().min(1).max(200), salario: Valor, beneficios: Valor })).max(20_000),
})

export type Valorizacao = { valorizados: number; sem_salario: number; travados: number }

export async function valorizarFolha(projeto: string, versao: string, entrada: z.input<typeof Entrada>): Promise<{ erro: string } | Valorizacao> {
  const d = Entrada.safeParse(entrada)
  if (!d.success) return { erro: d.error.issues[0].message }
  const { data, error } = await (await criarCliente())
    .rpc('valorizar_folha', { p_versao: z.uuid().parse(versao), p_parametros: d.data.parametros, p_cargos: d.data.cargos }).single<Valorizacao>()
  if (error) return { erro: mensagemDoBanco(error) }
  revalidatePath(`/projetos/${z.uuid().parse(projeto)}`, 'layout')
  return data
}
