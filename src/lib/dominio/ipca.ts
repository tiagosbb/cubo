import { z } from 'zod'

export const MESES_IPCA = 120

/** `mes` no formato AAAA-MM-01; `variacao` em % no mês. */
export type MesIpca = { mes: string; variacao: number }

const URL_SGS = 'https://api.bcb.gov.br/dados/serie/bcdata.sgs.433/dados'
const Resposta = z.array(z.object({ data: z.string().regex(/^\d{2}\/\d{2}\/\d{4}$/), valor: z.string() }))

export function somarMeses(mes: string, n: number): string {
  const [ano, m] = mes.split('-').map(Number)
  const total = ano * 12 + (m - 1) + n
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}-01`
}

/** Busca no Banco Central (SGS, série 433) os 120 meses que terminam no mês da data-base. */
export async function buscarIpca(dataBase: string): Promise<MesIpca[]> {
  const fim = `${dataBase.slice(0, 7)}-01`
  const inicio = somarMeses(fim, -(MESES_IPCA - 1))
  const br = (d: string) => d.split('-').reverse().join('/')
  const url = `${URL_SGS}?formato=json&dataInicial=${br(inicio)}&dataFinal=${br(fim)}`
  const resp = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12_000) })
  if (!resp.ok) throw new Error(`Banco Central respondeu ${resp.status}`)
  return Resposta.parse(await resp.json())
    .map(({ data, valor }) => {
      const variacao = Number(valor)
      if (valor.trim() === '' || !Number.isFinite(variacao)) throw new Error(`IPCA inválido em ${data}`)
      return { mes: `${data.slice(6)}-${data.slice(3, 5)}-01`, variacao }
    })
    .filter((v) => v.mes >= inicio && v.mes <= fim)
}

/** Variação acumulada em %, pelo produto dos fatores mensais. */
export function acumular(valores: MesIpca[]): number {
  return (valores.reduce((f, v) => f * (1 + v.variacao / 100), 1) - 1) * 100
}

/** Acumulado dos 12 meses até a data-base, ou null se faltar algum mês. */
export function acumulado12Meses(valores: MesIpca[], dataBase: string): number | null {
  const fim = `${dataBase.slice(0, 7)}-01`
  const inicio = somarMeses(fim, -11)
  const janela = valores.filter((v) => v.mes >= inicio && v.mes <= fim)
  return janela.length === 12 ? acumular(janela) : null
}

/** Acumulado de cada ano civil completo na série, do mais recente ao mais antigo. */
export function acumuladoPorAno(valores: MesIpca[]): { ano: string; variacao: number }[] {
  const porAno = Map.groupBy(valores, (v) => v.mes.slice(0, 4))
  return [...porAno]
    .filter(([, meses]) => meses.length === 12)
    .map(([ano, meses]) => ({ ano, variacao: acumular(meses) }))
    .sort((a, b) => b.ano.localeCompare(a.ano))
}
