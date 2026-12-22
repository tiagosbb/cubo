import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import type { Cadastro } from '../src/lib/importacao/cadastros'
import { acharCabecalho, lerArquivo } from '../src/lib/importacao/leitor'
import { cabecalhos, sugerirMapeamento } from '../src/lib/importacao/mapeamento'
import { gerarModelo } from '../src/lib/importacao/modelo'
import { CONTEXTO_VAZIO, lerMes, validar, type Centro, type Conta, type Contexto, type Saldo, type Unidade } from '../src/lib/importacao/validacao'

const ctxVazio = CONTEXTO_VAZIO

async function importar(cadastro: Cadastro, conteudo: string | Uint8Array, ctx = ctxVazio) {
  const csv = typeof conteudo === 'string'
  const [aba] = await lerArquivo(csv ? 'a.csv' : 'a.xlsx', csv ? new TextEncoder().encode(conteudo) : conteudo)
  const cab = acharCabecalho(aba, cadastro)
  const mapa = sugerirMapeamento(cadastro, cabecalhos(aba, cab))
  return validar(cadastro, aba.linhas.slice(cab + 1), mapa, ctx)
}
const codigos = (r: { registros: unknown[] }) => (r.registros as { codigo: string }[]).map((c) => c.codigo)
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
    expect(codigos(r)).toEqual(['0007', '4101'])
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
    expect(codigos(r)).toEqual(['1'])
    expect(r.erros).toBe(6)
    expect(problemas(r)).toMatch(/duplicado[\s\S]*Conta superior 9[\s\S]*Conta superior 2[\s\S]*circular[\s\S]*circular[\s\S]*número válido/)
  })
  it('não promove o filho quando a superior deduzida tem erro', async () => {
    const r = await importar('contas', 'Conta;Nome;Saldo\n1;A;\n1.1;B;xx\n1.1.1;C;5')
    expect(codigos(r)).toEqual(['1'])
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
4200;RH;;;4999`, { ...ctxVazio, usuarios: ['ana@x.com'], centrosEmUso: ['4300'] })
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

describe('cargos', () => {
  it('usa o nome como código quando a planilha não traz código, e aponta repetidos', async () => {
    const r = await importar('cargos', 'Função;Cod Cargo\nAnalista;101\nEstagiário;\nCoordenador;101')
    expect(r.registros).toEqual([{ codigo: '101', nome: 'Analista' }, { codigo: 'Estagiário', nome: 'Estagiário' }])
    expect(problemas(r)).toMatch(/duplicado/)
  })
})

describe('saldos por centro de custo', () => {
  const conta = (codigo: string, saldo_corrente: string | null, natureza: 'devedora' | 'credora' = 'devedora', analitica = true) =>
    ({ codigo, saldo_corrente, natureza, analitica, grupo: natureza === 'devedora' ? 'despesa' : 'receita' })
  const ctx: Contexto = {
    ...ctxVazio, centros: ['10', '20'], unidades: ['UN1'], dataBase: '2026-02-28', inicioExercicio: 1,
    contas: [conta('3', null, 'devedora', false), conta('3.1', '150.00'), conta('4.1', '-80.00', 'credora')],
  }
  const valores = (r: { registros: unknown[] }) => (r.registros as Saldo[]).map((s) => s.valor)

  it('soma linhas repetidas e confere com o balancete', async () => {
    const r = await importar('saldos', `Conta;CC;Mês;Valor;Unidade
3.1;10;01/2026;100,00;UN1
3.1;10;jan/26;20,00;UN1
3.1;20;2;30,00;
4.1;10;2026-02;(80,00);`, ctx)
    expect(r.erros).toBe(0)
    expect(r.registros).toEqual([
      { linha: 2, conta: '3.1', centro: '10', mes: '2026-01-01', empresa: null, unidade: 'UN1', valor: '120.00' },
      { linha: 4, conta: '3.1', centro: '20', mes: '2026-02-01', empresa: null, unidade: null, valor: '30.00' },
      { linha: 5, conta: '4.1', centro: '10', mes: '2026-02-01', empresa: null, unidade: null, valor: '-80.00' },
    ])
    expect(problemas(r)).toBe('Repetem conta, centro e mês de outra linha: os valores foram somados')
  })
  it('escolhe a leitura de sinal que bate com o balancete', async () => {
    const semSinal = await importar('saldos', 'Conta;CC;Mês;Valor\n3.1;10;1;100\n3.1;10;2;50\n4.1;10;2;80', ctx)
    expect(valores(semSinal)).toEqual(['100.00', '50.00', '-80.00'])
    const trocado = await importar('saldos', 'Conta;CC;Mês;Valor\n3.1;10;1;-100\n3.1;10;2;-50\n4.1;10;2;80', ctx)
    expect(valores(trocado)).toEqual(['100.00', '50.00', '-80.00'])
    const comDC = await importar('saldos', 'Conta;CC;Mês;Valor\n3.1;10;1;100 D\n3.1;10;2;50 D\n4.1;10;2;80 C', ctx)
    expect([valores(comDC), comDC.avisos]).toEqual([['100.00', '50.00', '-80.00'], 0])
  })
  it('recusa códigos fora do cadastro, sintéticas e meses inválidos', async () => {
    const r = await importar('saldos', `Conta;CC;Mês;Valor;Unidade
9;10;1;1;
3;10;1;1;
3.1;99;1;1;
3.1;10;1;1;UN9
3.1;10;13/2026;1;
3.1;10;03/2026;1;
3.1;10;1;abc;`, ctx)
    expect([r.registros.length, r.erros]).toEqual([0, 7])
    expect(problemas(r)).toMatch(/Conta inexistente[\s\S]*sintética[\s\S]*Centro de custo inexistente[\s\S]*Unidade de negócio inexistente[\s\S]*não reconhecido[\s\S]*depois da data-base[\s\S]*número válido/)
    expect(problemas(await importar('saldos', 'Conta;CC;Mês;Valor\n3.1;10;1;1'))).toContain('Importe o plano de contas antes')
  })
  it('avisa diferença com o balancete, conta ausente e mês sem saldo', async () => {
    const r = await importar('saldos', 'Conta;CC;Mês;Valor\n4.1;10;1;-79,00', ctx)
    expect(r.erros).toBe(0)
    expect(problemas(r)).toMatch(/difere do balancete \(-R\$ 80,00\)/)
    expect(problemas(r)).toMatch(/fora deste arquivo: 3\.1/)
    expect(problemas(r)).toMatch(/sem nenhum saldo: 02\/2026/)
  })
  it('avisa quando um novo plano de contas deixa saldos órfãos', async () => {
    expect(problemas(await importar('contas', 'Conta;Nome\n1;A', { ...ctxVazio, comSaldo: ['3.1'] }))).toMatch(/saldo mensal importado.*3\.1/)
  })
  it('lê os formatos de mês mais comuns', () => {
    const inicio = '2026-04-01'
    for (const t of ['05/2026', '5/2026', '2026-05', '202605', '2026-05-31', '20260531', '31/05/2026', '31/05/2026 00:00:00', 'mai/26', 'Maio/2026', 'maio de 2026', '05/26', '5'])
      expect(lerMes(t, inicio), t).toBe('2026-05-01')
    expect(lerMes('2', inicio)).toBe('2027-02-01')
    for (const t of ['13', '0', 'xyz/26', '01/31/2026', '', '2026']) expect(lerMes(t, inicio), t).toBeNull()
  })
})

describe('modelos para baixar', () => {
  it('são reimportados sem erro', async () => {
    const contas = await importar('contas', await gerarModelo('contas'))
    expect([contas.registros.length, contas.erros]).toEqual([3, 0])
    const centros = await importar('centros', await gerarModelo('centros'))
    expect([centros.registros.length, centros.erros]).toEqual([3, 0])
    const unidades = await importar('unidades', await gerarModelo('unidades'), { ...ctxVazio, centros: centros.registros.map((c) => (c as Centro).codigo) })
    expect([unidades.registros.length, unidades.erros, unidades.avisos]).toEqual([3, 0, 0])
    const saldos = await importar('saldos', await gerarModelo('saldos'), {
      ...ctxVazio, contas: contas.registros as Conta[], centros: centros.registros.map((c) => (c as Centro).codigo), dataBase: '2026-12-31',
    })
    expect([saldos.registros.length, saldos.erros]).toEqual([3, 0])
  })
  it('reconhece todas as colunas do próprio modelo', async () => {
    for (const c of ['contas', 'centros', 'unidades', 'saldos'] as const) {
      const [aba] = await lerArquivo('m.xlsx', await gerarModelo(c))
      const colunas = cabecalhos(aba, 0)
      expect(Object.values(sugerirMapeamento(c, colunas)).sort((a, b) => a - b)).toEqual(colunas.map((_, i) => i))
    }
  })
})

describe('realizado do ano orçado', () => {
  const ctx: Contexto = {
    ...ctxVazio, centros: ['10'], dataBase: '2026-11-30', inicioExercicio: 4, inicioOrcamento: '2027-04-01',
    contas: [{ codigo: '3.1', saldo_corrente: null, natureza: 'devedora', analitica: true, grupo: null }],
  }
  it('aceita só os meses do exercício orçado, mesmo depois da data-base', async () => {
    const r = await importar('realizado', 'Conta;CC;Mês;Valor\n3.1;10;4;10\n3.1;10;3;20\n3.1;10;03/2027;30\n3.1;10;04/2028;40', ctx)
    expect((r.registros as Saldo[]).map((s) => [s.mes, s.valor])).toEqual([['2027-04-01', '10.00'], ['2028-03-01', '20.00']])
    expect(problemas(r)).toContain('Mês fora do exercício orçado (04/2027 a 03/2028)')
  })
  it('troca o sinal quando a maioria dos gastos vem negativa', async () => {
    const r = await importar('realizado', 'Conta;CC;Mês;Valor\n3.1;10;4;-10\n3.1;10;5;-20\n3.1;10;6;5', ctx)
    expect((r.registros as Saldo[]).map((s) => s.valor)).toEqual(['10.00', '20.00', '-5.00'])
    expect(problemas(r)).toContain('o sinal foi trocado')
  })
})
