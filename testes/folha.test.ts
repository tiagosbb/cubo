import { describe, expect, it } from 'vitest'
import { gerarSalarios, lerSalarios } from '../src/lib/importacao/folha'
import { lerArquivo } from '../src/lib/importacao/leitor'

const csv = (texto: string) => lerArquivo('salarios.csv', new TextEncoder().encode(texto))
const cargos = new Set(['101', 'Estagiário'])

describe('planilha de salários', () => {
  it('lê de volta a planilha gerada, com os cargos ainda sem salário', async () => {
    const valores = [{ cargo: '101', salario: 500055, beneficios: 25050 }]
    const arquivo = await gerarSalarios([{ codigo: '101', nome: 'Analista' }, { codigo: 'Estagiário', nome: 'Estagiário' }], valores)
    expect(lerSalarios(await lerArquivo('salarios.xlsx', arquivo), cargos)).toEqual([...valores, { cargo: 'Estagiário', salario: null, beneficios: 0 }])
  })

  it('aceita valores no formato brasileiro', async () => {
    expect(lerSalarios(await csv('Código;Cargo;Salário base;Benefícios\n101;Analista;5.000,55;250,5'), cargos)).toEqual([{ cargo: '101', salario: 500055, beneficios: 25050 }])
  })

  it('recusa o arquivo inteiro e aponta cada linha com problema', async () => {
    const abas = await csv('Código;Salário\n101;abc\n101;10\n999;10\nEstagiário;-5')
    expect(() => lerSalarios(abas, cargos)).toThrow(/linha 2: "abc".*linha 3: o cargo 101 aparece duas vezes; linha 4: o cargo 999 não está no cadastro; linha 5: "-5"/)
  })

  it('pede as colunas quando não as encontra', async () => {
    const abas = await csv('Nome;Valor\nA;1')
    expect(() => lerSalarios(abas, cargos)).toThrow('Código')
  })
})
