import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import type { Cadastro } from '../src/lib/importacao/cadastros'
import { acharCabecalho, lerArquivo } from '../src/lib/importacao/leitor'
import { cabecalhos, sugerirMapeamento } from '../src/lib/importacao/mapeamento'
import { gerarModelo } from '../src/lib/importacao/modelo'
import { validar, type Centro, type Conta, type Contexto, type Unidade } from '../src/lib/importacao/validacao'

const ctxVazio: Contexto = { centros: null, usuarios: [], centrosEmUso: [] }

async function importar(cadastro: Cadastro, conteudo: string | Uint8Array, ctx = ctxVazio) {
  const csv = typeof conteudo === 'string'
  const [aba] = await lerArquivo(csv ? 'a.csv' : 'a.xlsx', csv ? new TextEncoder().encode(conteudo) : conteudo)
  const cab = acharCabecalho(aba, cadastro)
  const mapa = sugerirMapeamento(cadastro, cabecalhos(aba, cab))
  return validar(cadastro, aba.linhas.slice(cab + 1), mapa, ctx)
}
const problemas = (r: { ocorrencias: { problema: string }[] }) => r.ocorrencias.map((o) => o.problema).join('\n')

async function planilha(montar: (a: ExcelJS.Worksheet) => void) {
  const p = new ExcelJS.Workbook()
  montar(p.addWorksheet('Dados'))
  return new Uint8Array(await p.xlsx.writeBuffer())
}

describe('leitura de arquivos', () => {
  it('acha o cabeçalho depois do título do relatório e lê CSV do Excel em windows-1252', async () => {
    const texto = 'Empresa Alfa;;\nBalancete 11/2026;;\n\nConta Cont\xe1bil;Desc Conta;Saldo Atual\n1;Ativo;10,00\n'
    const [aba] = await lerArquivo('b.csv', Uint8Array.from(texto, (c) => c.charCodeAt(0)))
    const cab = acharCabecalho(aba, 'contas')
    expect(aba.linhas[cab].n).toBe(4)
    expect(sugerirMapeamento('contas', cabecalhos(aba, cab))).toEqual({ codigo: 0, descricao: 1, saldo_corrente: 2 })
  })
  it('não confunde a vírgula decimal com separador', async () => {
    const r = await importar('contas', 'Balancete\n\nConta;Nome;Natureza;Saldo;Saldo anterior\n1;A;D;1.000,00;5,00\n2;B;C;1.000,00;5,00')
    expect([r.registros.length, r.ocorrencias.length]).toEqual([2, 0])
    expect((await importar('contas', 'Conta,Nome,Saldo\n1,A,"10,50"')).registros).toMatchObject([{ saldo_corrente: '10.50' }])
  })
  it('preserva zeros à esquerda, lê fórmulas e acusa códigos decimais numéricos', async () => {
    const r = await importar('centros', await planilha((a) => {
      a.addRow(['Código', 'Finalidade'])
      a.addRow([7, 'Formatado']).getCell(1).numFmt = '0000'
      a.addRow([{ formula: 'A1', result: '4101' }, 'Fórmula'])
      a.addRow([1.1, 'Número'])
      a.addRow([{ error: '#N/A' }, 'Erro'])
    }))
    expect(r.registros.map((c) => c.codigo)).toEqual(['0007', '4101'])
    expect(r.erros).toBe(2)
    expect(problemas(r)).toContain('pode ter perdido zeros')
  })
  it('recusa formatos errados com mensagem clara', async () => {
    await expect(lerArquivo('a.xls', new Uint8Array([0xd0, 0xcf]))).rejects.toThrow('Salvar como')
    await expect(lerArquivo('a.xlsx', new TextEncoder().encode('oi'))).rejects.toThrow('extensão')
    await expect(lerArquivo('a.xlsx', new Uint8Array([0x50, 0x4b, 1, 2]))).rejects.toThrow('abrir')
    await expect(lerArquivo('a.csv', new Uint8Array())).rejects.toThrow('vazio')
  })
  it('usa o mapeamento salvo antes dos nomes', () => {
    expect(sugerirMapeamento('contas', ['Conta', 'Reduzida', 'Nome'], { codigo: 'Reduzida' })).toEqual({ codigo: 1, descricao: 2 })
  })
})

describe('plano de contas', () => {
  it('deduz hierarquia, tipo e natureza, e confere o balancete em valor absoluto', async () => {
    const r = await importar('contas', `Conta;Descrição;Grupo;Saldo atual
1;Ativo;Ativo;1.000,00
1.1;Caixa;Ativo;1.000,00
2;Passivo;Passivo;1.000,00
2.1;Fornecedores;Passivo;1.000,00`)
    expect(r.ocorrencias).toEqual([])
    const [ativo, caixa, , fornecedores] = r.registros as Conta[]
    expect(ativo).toMatchObject({ analitica: false, nivel: 1, saldo_corrente: null })
    expect(caixa).toMatchObject({ analitica: true, nivel: 2, conta_superior: '1', natureza: 'devedora', saldo_corrente: '1000.00' })
    expect(fornecedores.saldo_corrente).toBe('-1000.00')
  })
  it('aceita saldos com sinal e com D/C', async () => {
    for (const [d, c] of [['10,00', '-10,00'], ['10,00 D', '10,00 C']]) {
      const r = await importar('contas', `Conta;Nome;Natureza;Saldo\n1;A;D;${d}\n2;B;C;${c}`)
      expect(r.ocorrencias).toEqual([])
      expect((r.registros as Conta[]).map((x) => x.saldo_corrente)).toEqual(['10.00', '-10.00'])
    }
  })
  it('acusa duplicada, superior inexistente em cascata, ciclo e saldo ilegível', async () => {
    const r = await importar('contas', `Conta;Nome;Conta superior;Saldo
1;A;;1
1;A de novo;;1
2;B;9;0
3;C;2;0
4;D;5;0
5;E;4;0
6;F;;abc`)
    expect(r.registros.map((c) => c.codigo)).toEqual(['1'])
    expect(r.erros).toBe(6)
    expect(problemas(r)).toMatch(/duplicado[\s\S]*Conta superior 9[\s\S]*Conta superior 2[\s\S]*circular[\s\S]*circular[\s\S]*número válido/)
  })
  it('não promove o filho quando a superior deduzida tem erro', async () => {
    const r = await importar('contas', 'Conta;Nome;Saldo\n1;A;\n1.1;B;xx\n1.1.1;C;5')
    expect(r.registros.map((c) => c.codigo)).toEqual(['1'])
  })
  it('avisa quando o balancete e as sintéticas não fecham', async () => {
    const r = await importar('contas', 'Conta;Nome;Natureza;Saldo\n1;A;D;90,00\n1.1;B;D;100,00\n2;C;C;99,58')
    expect(r.erros).toBe(0)
    expect(r.ocorrencias.map((o) => o.valor)).toEqual(['R$ 0,42', '1'])
    expect(problemas(r)).toContain('R$ 10,00')
  })
})

describe('centros de custo e unidades', () => {
  it('valida centros e avisa pendências', async () => {
    const r = await importar('centros', `C. Custo;Descrição;Rateio;Gestor;CC superior
4000;Diretoria;Recebe;Ana@x.com;
4100;TI;talvez;bia@x.com;4000
4200;RH;;;4999`, { centros: null, usuarios: ['ana@x.com'], centrosEmUso: ['4300'] })
    expect((r.registros as Centro[]).map((c) => c.papel_rateio)).toEqual(['recebe', null])
    expect(r.erros).toBe(1)
    expect(problemas(r)).toMatch(/4999/)
    expect(problemas(r)).toMatch(/sem usuário no sistema: bia@x.com/)
    expect(problemas(r)).toMatch(/fora deste arquivo: 4300/)
  })
  it('garante um dono por CC direto e critério existente', async () => {
    const ctx = { ...ctxVazio, centros: ['1', '2'] }
    const r = await importar('unidades', `Código;Nome;CCs diretos;CCs rateados;Critério de rateio
A;Varejo;1;2;m²
B;Atacado;1;;
C;Serviços;;9;Receita
D;Outros;;2;Lua
E;Novo;;2;`, ctx)
    expect((r.registros as Unidade[]).map((u) => [u.codigo, u.criterio_rateio])).toEqual([['A', 'area'], ['E', null]])
    expect([r.erros, r.avisos]).toEqual([3, 1])
    expect(problemas(await importar('unidades', 'Código;Nome;CCs diretos\nA;V;1'))).toContain('Importe os centros de custo antes')
  })
})

describe('modelos para baixar', () => {
  it('são reimportados sem erro', async () => {
    const contas = await importar('contas', await gerarModelo('contas'))
    expect([contas.registros.length, contas.erros]).toEqual([3, 0])
    const centros = await importar('centros', await gerarModelo('centros'))
    expect([centros.registros.length, centros.erros]).toEqual([3, 0])
    const unidades = await importar('unidades', await gerarModelo('unidades'), { ...ctxVazio, centros: centros.registros.map((c) => c.codigo) })
    expect([unidades.registros.length, unidades.erros, unidades.avisos]).toEqual([3, 0, 0])
  })
  it('reconhece todas as colunas do próprio modelo', async () => {
    for (const c of ['contas', 'centros', 'unidades'] as const) {
      const [aba] = await lerArquivo('m.xlsx', await gerarModelo(c))
      const colunas = cabecalhos(aba, 0)
      expect(Object.values(sugerirMapeamento(c, colunas)).sort((a, b) => a - b)).toEqual(colunas.map((_, i) => i))
    }
  })
})
