import ExcelJS from 'exceljs'
import Papa from 'papaparse'
import { CADASTROS, normalizar, type Cadastro } from './cadastros'

export const LIMITE_BYTES = 4 * 1024 * 1024 // a Vercel recusa requisições acima de 4,5 MB
export const LIMITE_LINHAS = 20_000
const LIMITE_DESCOMPACTADO = 150 * 1024 * 1024

export type Celula = { texto: string; numero?: number; erro?: boolean }
export type Linha = { n: number; celulas: Celula[] }
export type Aba = { nome: string; linhas: Linha[] }

/** Erro cuja mensagem pode ser mostrada ao usuário. */
export class ErroImportacao extends Error {}

export async function lerArquivo(nome: string, bytes: Uint8Array): Promise<Aba[]> {
  if (bytes.length === 0) throw new ErroImportacao('O arquivo está vazio.')
  if (bytes.length > LIMITE_BYTES) throw new ErroImportacao('O arquivo passa de 4 MB. Divida-o ou salve sem formatação.')
  const zip = bytes[0] === 0x50 && bytes[1] === 0x4b
  if (/\.xls$/i.test(nome) || (bytes[0] === 0xd0 && bytes[1] === 0xcf))
    throw new ErroImportacao('Formato .xls antigo ou arquivo com senha. No Excel, use "Salvar como" e escolha .xlsx, sem senha.')
  if (/\.(xlsx|xlsm)$/i.test(nome) !== zip) throw new ErroImportacao('O conteúdo não corresponde à extensão do arquivo. Envie .xlsx ou .csv.')
  const abas = (zip ? await lerXlsx(bytes) : lerCsv(nome, bytes)).filter((a) => a.linhas.length > 0)
  if (abas.length === 0) throw new ErroImportacao('Não há dados no arquivo.')
  if (abas.some((a) => a.linhas.length > LIMITE_LINHAS + 50))
    throw new ErroImportacao(`O arquivo tem mais de ${LIMITE_LINHAS.toLocaleString('pt-BR')} linhas.`)
  return abas
}

async function lerXlsx(bytes: Uint8Array): Promise<Aba[]> {
  if (tamanhoDescompactado(bytes) > LIMITE_DESCOMPACTADO) throw new ErroImportacao('A planilha é grande demais depois de aberta.')
  const pasta = new ExcelJS.Workbook()
  try {
    await pasta.xlsx.load(bytes.slice().buffer as ArrayBuffer)
  } catch {
    throw new ErroImportacao('Não foi possível abrir a planilha. O arquivo pode estar corrompido.')
  }
  return pasta.worksheets
    .filter((a) => a.state === 'visible')
    .map((aba) => {
      const linhas: Linha[] = []
      aba.eachRow((linha, n) => {
        const celulas: Celula[] = []
        linha.eachCell((c, col) => {
          celulas[col - 1] = converterCelula(c)
        })
        // Array.from preenche as posições vazias do array esparso.
        const cheias = Array.from(celulas, (c) => c ?? { texto: '' })
        if (cheias.some((c) => c.texto !== '')) linhas.push({ n, celulas: cheias })
      })
      return { nome: aba.name, linhas }
    })
}

function converterCelula(c: ExcelJS.Cell): Celula {
  let v: unknown = c.value
  if (v && typeof v === 'object' && ('formula' in v || 'sharedFormula' in v)) v = (v as { result?: unknown }).result
  if (v == null) return { texto: '' }
  if (typeof v === 'number') {
    // Formato só de zeros ("0000") é como o Excel mostra códigos com zeros à esquerda.
    const zeros = /^0{2,}$/.test(c.numFmt ?? '') && Number.isInteger(v) && v >= 0
    return { texto: zeros ? String(v).padStart(c.numFmt.length, '0') : String(v), numero: v }
  }
  if (v instanceof Date) return { texto: v.toISOString().slice(0, 10) }
  if (typeof v === 'object') {
    if ('error' in v) return { texto: String(v.error), erro: true }
    if ('richText' in v) return { texto: (v.richText as { text: string }[]).map((r) => r.text).join('').trim() }
    if ('text' in v) {
      const t = v.text
      return { texto: (typeof t === 'object' && t && 'richText' in t ? (t.richText as { text: string }[]).map((r) => r.text).join('') : String(t)).trim() }
    }
    return { texto: '' }
  }
  return { texto: String(v).trim() }
}

/** Soma os tamanhos declarados no diretório central do zip, para recusar arquivos-bomba. */
function tamanhoDescompactado(b: Uint8Array): number {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  let total = 0
  for (let i = 0; i + 46 <= b.length; i++) {
    if (v.getUint32(i, true) === 0x02014b50) total += v.getUint32(i + 24, true)
  }
  return total
}

function lerCsv(nome: string, bytes: Uint8Array): Aba[] {
  let texto: string
  try {
    texto = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    texto = new TextDecoder('windows-1252').decode(bytes) // CSV salvo pelo Excel em português
  }
  if (texto.includes('\0')) throw new ErroImportacao('O arquivo não é um CSV de texto.')
  const { data } = Papa.parse<string[]>(texto, { delimiter: acharDelimitador(texto) })
  const linhas = data
    .map((l, i) => ({ n: i + 1, celulas: l.map((c) => ({ texto: c.trim() })) }))
    .filter((l) => l.celulas.some((c) => c.texto !== ''))
  return [{ nome: nome.replace(/\.[^.]+$/, ''), linhas }]
}

/**
 * Escolhe o separador que divide mais linhas no mesmo número de colunas. A detecção do Papa Parse
 * erra em arquivos brasileiros, porque a vírgula decimal aparece com a mesma regularidade.
 */
function acharDelimitador(texto: string): string {
  let melhor = ';'
  let pontos = 0
  for (const d of [';', '\t', '|', ',']) {
    const linhas = Papa.parse<string[]>(texto, { delimiter: d, preview: 60 }).data.filter((l) => l.length > 1)
    const porLargura = Map.groupBy(linhas, (l) => l.length)
    for (const [largura, grupo] of porLargura) {
      if (largura * grupo.length > pontos) {
        pontos = largura * grupo.length
        melhor = d
      }
    }
  }
  return melhor
}

/**
 * Relatórios de ERP costumam trazer título e filtros antes da tabela. O cabeçalho é a linha, entre
 * as 30 primeiras, com mais colunas reconhecidas.
 */
export function acharCabecalho(aba: Aba, cadastro: Cadastro): number {
  const nomes = new Set(CADASTROS[cadastro].campos.flatMap((c) => [normalizar(c.rotulo), ...c.sinonimos]))
  let melhor = 0
  let pontos = -1
  aba.linhas.slice(0, 30).forEach((l, i) => {
    const preenchidas = l.celulas.filter((c) => c.texto !== '')
    const p = preenchidas.length < 2 ? 0 : preenchidas.filter((c) => nomes.has(normalizar(c.texto))).length * 100 + 1
    if (p > pontos) {
      pontos = p
      melhor = i
    }
  })
  return melhor
}
