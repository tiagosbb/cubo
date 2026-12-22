import { formatarPercentual } from './projeto'

/** Neste módulo os valores são centavos em `number`: inteiros exatos até 90 trilhões de reais. */
export const paraCentavos = (reais: number | string) => Math.round(Number(reais) * 100)
export const paraDecimal = (centavos: number) => (centavos / 100).toFixed(2)
export const somar = (valores: number[]) => valores.reduce((a, b) => a + b, 0)

/** 'reais' mostra os centavos; as demais são as unidades de apresentação do projeto. */
export type Unidade = 'reais' | 'unidades' | 'milhares' | 'milhoes'
const FATOR = { reais: 1, unidades: 1, milhares: 1_000, milhoes: 1_000_000 }
const CASAS = { reais: 2, unidades: 0, milhares: 1, milhoes: 3 }

/** Valor arredondado na unidade do projeto, para exibir. */
export function exibir(centavos: number, u: Unidade): string {
  if (centavos === 0) return '–'
  return (centavos / 100 / FATOR[u]).toLocaleString('pt-BR', { minimumFractionDigits: CASAS[u], maximumFractionDigits: CASAS[u] })
}

/** Valor exato na unidade do projeto, para editar. */
export function editar(centavos: number, u: Unidade): string {
  return centavos === 0 ? '' : (centavos / 100 / FATOR[u]).toLocaleString('pt-BR', { maximumFractionDigits: 8, useGrouping: false })
}

/** Lê o que foi digitado ou colado do Excel, na unidade do projeto. Vazio vale zero; null se não for número. */
export function lerCelula(texto: string, u: Unidade): number | null {
  let t = texto.replace(/R\$|\s/g, '').replace(/^\((.*)\)$/, '-$1').replace(/^−/, '-')
  if (t === '' || t === '-' || t === '–') return 0
  t = t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : /^-?\d{1,3}(\.\d{3})+$/.test(t) ? t.replace(/\./g, '') : t
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null
  const c = Math.round(Number(t) * FATOR[u] * 100)
  return Math.abs(c) <= 1e15 ? c : null
}

export const METODOS_DISTRIBUICAO = { linear: 'Linear', sazonal: 'Sazonal (histórico)', dias: 'Por dias úteis' } as const
export type Distribuicao = keyof typeof METODOS_DISTRIBUICAO

/** Reparte o total pelos pesos. A diferença de centavos fica no último mês com peso. */
export function repartir(total: number, pesos: number[]): number[] {
  const soma = somar(pesos)
  const partes = pesos.map((p) => Math.trunc((total * p) / soma))
  partes[pesos.findLastIndex((p) => p !== 0)] += total - somar(partes)
  return partes
}

export function distribuir(total: number, metodo: Distribuicao, historico: number[], inicio: string): number[] {
  if (metodo === 'dias') return repartir(total, diasUteis(inicio))
  // Histórico com sinais misturados ou zerado não serve de peso.
  const sazonal = metodo === 'sazonal' && historico.some((v) => v !== 0) && (historico.every((v) => v >= 0) || historico.every((v) => v <= 0))
  return repartir(total, sazonal ? historico : Array(12).fill(1))
}

/** Dias úteis de cada um dos 12 meses a partir de `inicio`, sem os feriados nacionais. */
export function diasUteis(inicio: string): number[] {
  const [ano, mes] = inicio.split('-').map(Number)
  return Array.from({ length: 12 }, (_, i) => {
    const d = new Date(Date.UTC(ano, mes - 1 + i, 1))
    const m = d.getUTCMonth()
    const feriados = feriadosNacionais(d.getUTCFullYear())
    let n = 0
    for (; d.getUTCMonth() === m; d.setUTCDate(d.getUTCDate() + 1)) {
      const semana = d.getUTCDay()
      if (semana !== 0 && semana !== 6 && !feriados.has(d.toISOString().slice(5, 10))) n++
    }
    return n
  })
}

function feriadosNacionais(ano: number): Set<string> {
  // Páscoa pelo algoritmo de Meeus; a Sexta-feira Santa cai dois dias antes.
  const a = ano % 19
  const b = Math.floor(ano / 100)
  const c = ano % 100
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  const sexta = new Date(Date.UTC(ano, Math.floor(n / 31) - 1, (n % 31) + 1 - 2))
  return new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25', sexta.toISOString().slice(5, 10)])
}

/** Mesma regra de `private.excede` no banco: orçado acima da proposta além do limite. */
export const excede = (orcado: number, proposta: number, limite: number) => orcado > proposta + Math.round((Math.abs(proposta) * limite) / 100)

export function variacao(orcado: number, proposta: number): string {
  if (orcado === proposta) return '0,00%'
  if (proposta === 0) return 'novo'
  const v = ((orcado - proposta) / Math.abs(proposta)) * 100
  return `${v > 0 ? '+' : ''}${formatarPercentual(v)}`
}

export const STATUS = {
  nao_iniciado: { nome: 'Não iniciado', cor: '' },
  em_preenchimento: { nome: 'Em preenchimento', cor: 'azul' },
  submetido: { nome: 'Em revisão', cor: 'amarelo' },
  devolvido: { nome: 'Devolvido', cor: 'vermelho' },
  aprovado: { nome: 'Aprovado', cor: 'verde' },
} as const
export type Status = keyof typeof STATUS
export const editavel = (s: Status) => s === 'nao_iniciado' || s === 'em_preenchimento' || s === 'devolvido'

const NOMES = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']
/** Nomes dos 12 meses do exercício; com o ano quando ele atravessa a virada. */
export function mesesDoExercicio(inicio: string): string[] {
  const [ano, mes] = inicio.split('-').map(Number)
  return Array.from({ length: 12 }, (_, i) => {
    const m = mes - 1 + i
    return mes === 1 ? NOMES[m] : `${NOMES[m % 12]}/${String(ano + Math.floor(m / 12)).slice(2)}`
  })
}
