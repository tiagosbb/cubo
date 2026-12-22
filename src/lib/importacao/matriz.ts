import ExcelJS from 'exceljs'
import { lerValor } from '../dominio/valores'
import { normalizar } from './cadastros'
import { ErroImportacao, type Aba, type Linha } from './leitor'
import { estilizar } from './modelo'
import { lerMes } from './validacao'

/** Linha da matriz de um centro de custo, com os 12 meses em centavos. */
export type LinhaMatriz = { conta: string; meses: number[]; justificativa: string }
type Conta = { codigo: string; descricao: string }

const COLUNA_CONTA = new Set(['conta', 'conta contabil', 'codigo', 'codigo da conta', 'cod conta', 'codigo conta'])
const COLUNA_OBSERVACAO = new Set(['observacao', 'observacoes', 'justificativa'])
const MESES = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro']
const ERROS_VISIVEIS = 10

/** Posição do mês no exercício, de 0 a 11, ou -1. Aceita "jan", "Janeiro", "jan/27" e "01/2027". */
function posicaoDoMes(titulo: string, inicio: string): number {
  const [ano, mes] = inicio.split('-').map(Number)
  const t = normalizar(titulo)
  const nome = MESES.findIndex((m) => t === m || t === m.slice(0, 3))
  if (nome >= 0) return (nome + 1 - mes + 12) % 12
  const data = lerMes(titulo, inicio)
  if (!data) return -1
  const p = (Number(data.slice(0, 4)) - ano) * 12 + Number(data.slice(5, 7)) - mes
  return p >= 0 && p < 12 ? p : -1
}

function acharColunas(linha: Linha, inicio: string) {
  const achar = (nomes: Set<string>) => linha.celulas.findIndex((c) => nomes.has(normalizar(c.texto)))
  const posicoes = linha.celulas.map((c) => posicaoDoMes(c.texto, inicio))
  return { conta: achar(COLUNA_CONTA), observacao: achar(COLUNA_OBSERVACAO), meses: Array.from({ length: 12 }, (_, i) => posicoes.indexOf(i)), repetido: posicoes.some((p, i) => p >= 0 && posicoes.indexOf(p) !== i) }
}

/** Lê a planilha preenchida pelo gestor. Com qualquer erro, recusa o arquivo inteiro. */
export function lerMatriz(abas: Aba[], contas: ReadonlySet<string>, inicio: string): LinhaMatriz[] {
  for (const aba of abas) {
    const i = aba.linhas.slice(0, 30).findIndex((l) => {
      const c = acharColunas(l, inicio)
      return c.conta >= 0 && c.meses.some((m) => m >= 0)
    })
    if (i < 0) continue
    const colunas = acharColunas(aba.linhas[i], inicio)
    if (colunas.repetido) throw new ErroImportacao('Há duas colunas para o mesmo mês.')
    if (colunas.meses.includes(-1)) throw new ErroImportacao('Faltam colunas de meses. A planilha precisa dos 12 meses do ano orçado.')
    return lerLinhas(aba.linhas.slice(i + 1), colunas, contas)
  }
  throw new ErroImportacao('Não encontrei a coluna "Conta" e as colunas dos meses. Use o modelo desta tela.')
}

function lerLinhas(linhas: Linha[], colunas: ReturnType<typeof acharColunas>, contas: ReadonlySet<string>): LinhaMatriz[] {
  const erros: string[] = []
  const lidas = new Map<string, LinhaMatriz>()
  for (const { n, celulas } of linhas) {
    const conta = celulas[colunas.conta]
    const codigo = conta?.texto ?? ''
    const semCodigo = !codigo || normalizar(codigo).startsWith('total')
    if (semCodigo && celulas.some((c) => normalizar(c.texto).startsWith('total'))) continue
    if (conta?.numero !== undefined && !Number.isInteger(conta.numero)) erros.push(`linha ${n}: a conta ${codigo} está como número e pode ter perdido zeros; formate a coluna como Texto`)
    else if (!codigo) erros.push(`linha ${n}: conta não preenchida`)
    else if (!contas.has(codigo)) erros.push(`linha ${n}: a conta ${codigo} não é uma conta analítica de custo ou despesa`)
    else if (lidas.has(codigo)) erros.push(`linha ${n}: a conta ${codigo} aparece duas vezes`)
    else {
      const meses = colunas.meses.map((c) => {
        const cel = celulas[c]
        if (!cel || cel.texto === '') return 0
        const v = cel.erro ? null : lerValor(cel.numero ?? cel.texto)
        if (!v) {
          erros.push(`linha ${n}: "${cel.texto}" não é um valor válido`)
          return 0
        }
        return Number(v.sinal === 'C' ? -v.centavos : v.centavos)
      })
      lidas.set(codigo, { conta: codigo, meses, justificativa: (celulas[colunas.observacao]?.texto ?? '').slice(0, 2000) })
    }
  }
  if (erros.length)
    throw new ErroImportacao(`Nada foi carregado. Corrija a planilha: ${erros.slice(0, ERROS_VISIVEIS).join('; ')}${erros.length > ERROS_VISIVEIS ? `; e mais ${erros.length - ERROS_VISIVEIS} problemas` : ''}.`)
  if (lidas.size === 0) throw new ErroImportacao('A planilha não tem nenhuma conta preenchida.')
  return [...lidas.values()]
}

/** Planilha do centro de custo com as contas já marcadas e a lista das demais para copiar. */
export async function gerarMatriz(meses: string[], linhas: (LinhaMatriz & { descricao: string })[], contas: Conta[]): Promise<Uint8Array> {
  const pasta = new ExcelJS.Workbook()
  const aba = pasta.addWorksheet('Matriz', { views: [{ state: 'frozen', ySplit: 1, xSplit: 2 }] })
  aba.columns = [
    { header: 'Conta', width: 16, style: { numFmt: '@' } },
    { header: 'Descrição', width: 40 },
    ...meses.map((m) => ({ header: m, width: 14, style: { numFmt: '#,##0.00' } })),
    { header: 'Observação', width: 40 },
  ]
  for (const l of linhas) aba.addRow([l.conta, l.descricao, ...l.meses.map((v) => v / 100), l.justificativa || null])
  estilizar(aba.getRow(1))
  const lista = pasta.addWorksheet('Contas disponíveis', { views: [{ state: 'frozen', ySplit: 1 }] })
  lista.columns = [{ header: 'Código', width: 16, style: { numFmt: '@' } }, { header: 'Descrição', width: 60 }]
  for (const c of contas) lista.addRow([c.codigo, c.descricao])
  estilizar(lista.getRow(1))
  return new Uint8Array(await pasta.xlsx.writeBuffer())
}
