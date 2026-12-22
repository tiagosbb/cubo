import ExcelJS from 'exceljs'
import { lerValor } from '../dominio/valores'
import { normalizar } from './cadastros'
import { ErroImportacao, type Aba, type Celula } from './leitor'
import { estilizar } from './modelo'

/** Salário e benefícios de um cargo, em centavos. Salário null: ainda não informado. */
export type CargoValorizado = { cargo: string; salario: number | null; beneficios: number }

const COLUNAS = {
  codigo: ['codigo', 'cod', 'cod cargo', 'codigo do cargo', 'codigo cargo'],
  salario: ['salario', 'salario base', 'salario mensal'],
  beneficios: ['beneficios', 'beneficios por pessoa', 'beneficio', 'beneficios mensais'],
}

/** Lê a planilha de salários do RH/DP. Com qualquer erro, recusa o arquivo inteiro. */
export function lerSalarios(abas: Aba[], cargos: ReadonlySet<string>): CargoValorizado[] {
  for (const aba of abas) {
    for (const [i, linha] of aba.linhas.slice(0, 30).entries()) {
      const achar = (nomes: string[]) => linha.celulas.findIndex((c) => nomes.includes(normalizar(c.texto)))
      const [codigo, salario, beneficios] = [achar(COLUNAS.codigo), achar(COLUNAS.salario), achar(COLUNAS.beneficios)]
      if (codigo < 0 || salario < 0) continue
      const erros: string[] = []
      const lidos = new Map<string, CargoValorizado>()
      const valor = (n: number, c?: Celula) => {
        if (!c || c.texto === '') return null
        const v = c.erro ? null : lerValor(c.numero ?? c.texto)
        if (v && v.centavos >= 0n) return Number(v.centavos)
        erros.push(`linha ${n}: "${c.texto}" não é um valor válido`)
        return null
      }
      for (const { n, celulas } of aba.linhas.slice(i + 1)) {
        const cargo = celulas[codigo]?.texto ?? ''
        if (!cargos.has(cargo)) erros.push(`linha ${n}: o cargo ${cargo || '(vazio)'} não está no cadastro`)
        else if (lidos.has(cargo)) erros.push(`linha ${n}: o cargo ${cargo} aparece duas vezes`)
        else lidos.set(cargo, { cargo, salario: valor(n, celulas[salario]), beneficios: valor(n, celulas[beneficios]) ?? 0 })
      }
      if (erros.length) throw new ErroImportacao(`Nada foi carregado. Corrija a planilha: ${erros.slice(0, 10).join('; ')}${erros.length > 10 ? `; e mais ${erros.length - 10} problemas` : ''}.`)
      if (lidos.size === 0) throw new ErroImportacao('A planilha não tem nenhum cargo.')
      return [...lidos.values()]
    }
  }
  throw new ErroImportacao('Não encontrei as colunas "Código" e "Salário base". Use a planilha desta tela.')
}

export async function gerarSalarios(cargos: { codigo: string; nome: string }[], valores: CargoValorizado[]): Promise<Uint8Array> {
  const pasta = new ExcelJS.Workbook()
  const aba = pasta.addWorksheet('Salários', { views: [{ state: 'frozen', ySplit: 1 }] })
  const dinheiro = { numFmt: '#,##0.00' }
  aba.columns = [
    { header: 'Código', width: 16, style: { numFmt: '@' } }, { header: 'Cargo', width: 40 },
    { header: 'Salário base', width: 18, style: dinheiro }, { header: 'Benefícios por pessoa', width: 24, style: dinheiro },
  ]
  const porCargo = new Map(valores.map((v) => [v.cargo, v]))
  for (const c of cargos) {
    const v = porCargo.get(c.codigo)
    aba.addRow([c.codigo, c.nome, v?.salario != null ? v.salario / 100 : null, v ? v.beneficios / 100 : null])
  }
  estilizar(aba.getRow(1))
  return new Uint8Array(await pasta.xlsx.writeBuffer())
}
