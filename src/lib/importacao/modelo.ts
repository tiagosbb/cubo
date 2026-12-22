import ExcelJS from 'exceljs'
import { CADASTROS, type Cadastro } from './cadastros'

/** Planilha modelo: aba de dados com três linhas de exemplo e aba de instruções. */
export async function gerarModelo(cadastro: Cadastro): Promise<Uint8Array> {
  const def = CADASTROS[cadastro]
  const pasta = new ExcelJS.Workbook()
  const dados = pasta.addWorksheet(def.titulo, { views: [{ state: 'frozen', ySplit: 1 }] })
  // Tudo em formato Texto, para o Excel não transformar códigos como 1.10 em números.
  dados.columns = def.campos.map((c) => ({ header: c.rotulo, width: Math.max(16, c.rotulo.length + 4), style: { numFmt: '@' } }))
  for (let i = 0; i < 3; i++) dados.addRow(def.campos.map((c) => c.exemplos[i] || null))
  estilizar(dados.getRow(1))

  const ajuda = pasta.addWorksheet('Instruções')
  ajuda.columns = [
    { header: 'Coluna', width: 34 },
    { header: 'Obrigatória', width: 14 },
    { header: 'Como preencher', width: 90 },
  ]
  for (const c of def.campos) ajuda.addRow([c.rotulo, c.obrigatorio ? 'Sim' : 'Não', c.ajuda])
  ajuda.addRow([])
  ajuda.addRow(['Apague as três linhas de exemplo antes de enviar.'])
  estilizar(ajuda.getRow(1))
  return new Uint8Array(await pasta.xlsx.writeBuffer())
}

export function estilizar(linha: ExcelJS.Row) {
  linha.eachCell((c) => {
    c.font = { bold: true, color: { argb: 'FFFFFFFF' } }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } }
  })
}
