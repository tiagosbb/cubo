import { describe, expect, it } from 'vitest'
import { cnpjValido, formatarCnpj } from '../src/lib/dominio/cnpj'
import { acumulado12Meses, acumuladoPorAno, somarMeses } from '../src/lib/dominio/ipca'
import { Projeto, type EntradaProjeto } from '../src/lib/dominio/projeto'
import { centavosParaDecimal, formatarReais, lerValor } from '../src/lib/dominio/valores'

describe('CNPJ', () => {
  it('valida numérico e alfanumérico', () => {
    expect(cnpjValido('11.222.333/0001-81')).toBe(true)
    expect(cnpjValido('12.ABC.345/01DE-35')).toBe(true) // exemplo oficial da Receita Federal
    expect(cnpjValido('12.345.678/0001-90')).toBe(false)
    expect(cnpjValido('00.000.000/0000-00')).toBe(false)
  })
  it('formata enquanto se digita', () => {
    expect(formatarCnpj('11222333000181')).toBe('11.222.333/0001-81')
    expect(formatarCnpj('112')).toBe('11.2')
  })
})

describe('valores em reais', () => {
  it.each([
    ['18.240,55', '18240.55'], ['R$ 1.234', '1234.00'], ['(500,00)', '-500.00'], ['500,1-', '-500.10'],
    ['1234.56', '1234.56'], ['1,234,567.89', '1234567.89'], ['-', '0.00'], ['0,005', '0.01'], ['-0,50', '-0.50'],
    ['99999999999999,99', '99999999999999.99'],
  ])('lê %s', (texto, esperado) => expect(centavosParaDecimal(lerValor(texto)!.centavos)).toBe(esperado))
  it('lê números do Excel sem ruído de ponto flutuante', () => {
    expect(lerValor(0.1 + 0.2)!.centavos).toBe(30n)
    expect(lerValor(-1.005)!.centavos).toBe(-101n)
    expect(lerValor(1e-7)!.centavos).toBe(0n)
  })
  it('lê o indicador D/C e recusa texto', () => {
    expect(lerValor('10,00 C')).toEqual({ centavos: 1000n, sinal: 'C' })
    for (const t of ['abc', '1.2.3', '', '12,3,4']) expect(lerValor(t)).toBeNull()
  })
  it('formata em reais', () => expect(formatarReais(-123456789n)).toBe('-R$ 1.234.567,89'))
})

describe('IPCA', () => {
  it('soma meses atravessando anos', () => {
    expect(somarMeses('2026-11-01', -119)).toBe('2016-12-01')
    expect(somarMeses('2026-12-01', 1)).toBe('2027-01-01')
  })
  it('reproduz os 4,62% oficiais de 2023', () => {
    const v = [0.53, 0.84, 0.71, 0.61, 0.23, -0.08, 0.12, 0.23, 0.26, 0.24, 0.28, 0.56]
      .map((variacao, i) => ({ mes: `2023-${String(i + 1).padStart(2, '0')}-01`, variacao }))
    expect(acumulado12Meses(v, '2023-12-31')).toBeCloseTo(4.62, 2)
    expect(acumulado12Meses(v, '2024-01-31')).toBeNull()
    expect(acumuladoPorAno(v)).toHaveLength(1)
  })
})

describe('formulário do projeto', () => {
  const base: EntradaProjeto = {
    tipo_entidade: 'empresa', nome: 'Alfa', cnpj: '11.222.333/0001-81', tipo_demonstracao: 'individual',
    unidade_monetaria: 'milhares', data_base: '2026-11-30', inicio_exercicio: 1, ano_orcamento: 2027, cep: '01310-100',
    logradouro: '', numero: '', complemento: '', cidade: '', uf: 'sp', pais: '', cnaes: [],
  }
  it('normaliza os campos', () => {
    expect(Projeto.parse(base)).toMatchObject({ cnpj: '11222333000181', cep: '01310100', uf: 'SP', pais: 'Brasil', cidade: null })
  })
  it('aplica as regras por tipo de entidade', () => {
    expect(Projeto.safeParse({ ...base, cnpj: '' }).success).toBe(false)
    expect(Projeto.safeParse({ ...base, tipo_demonstracao: 'consolidada' }).success).toBe(false)
    expect(Projeto.safeParse({ ...base, tipo_entidade: 'grupo', cnpj: '', tipo_demonstracao: 'consolidada' }).success).toBe(true)
    expect(Projeto.safeParse({ ...base, data_base: '2026-02-30' }).success).toBe(false)
    expect(Projeto.safeParse({ ...base, ano_orcamento: 2029 }).success).toBe(false)
  })
})
