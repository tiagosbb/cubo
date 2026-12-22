import { describe, expect, it } from 'vitest'
import { diasUteis, distribuir, editar, excede, exibir, lerCelula, mesesDoExercicio, somar, variacao } from '../src/lib/dominio/orcamento'

const zeros = Array(12).fill(0)

describe('distribuição do valor anual', () => {
  it('linear fecha o total e deixa os centavos no último mês', () => {
    const m = distribuir(100_00, 'linear', zeros, '2027-01-01')
    expect(m.slice(0, 11)).toEqual(Array(11).fill(833))
    expect([m[11], somar(m)]).toEqual([837, 100_00])
  })
  it('sazonal segue o histórico e volta ao linear sem histórico útil', () => {
    const h = [...zeros]
    h[2] = 100
    h[7] = 300
    const m = distribuir(-1001, 'sazonal', h, '2027-01-01')
    expect([m[2], m[7], somar(m)]).toEqual([-250, -751, -1001])
    expect(distribuir(1200, 'sazonal', zeros, '2027-01-01')).toEqual(Array(12).fill(100))
    expect(distribuir(1200, 'sazonal', [-1, ...zeros.slice(1).fill(1)], '2027-01-01')).toEqual(Array(12).fill(100))
  })
  it('conta os dias úteis sem os feriados nacionais', () => {
    // 2027: Sexta-feira Santa em 26/03; 21/04, 07/09, 12/10, 02/11 e 15/11 caem em dias de semana.
    expect(diasUteis('2027-01-01')).toEqual([20, 20, 22, 21, 21, 22, 22, 22, 21, 20, 20, 23])
    expect(diasUteis('2026-04-01')[0]).toBe(20)
    expect(somar(distribuir(999_99, 'dias', zeros, '2027-01-01'))).toBe(999_99)
  })
})

describe('valores da grade', () => {
  it('lê o que se digita ou cola do Excel', () => {
    const casos: [string, number | null][] = [['1.234,56', 123456], ['1234.56', 123456], ['1.234', 123400], ['R$ 10', 1000], ['(5,00)', -500], ['-', 0], ['', 0], ['12a', null], ['1,2,3', null]]
    for (const [t, c] of casos) expect(lerCelula(t, 'unidades'), t).toBe(c)
    expect(lerCelula('108,5', 'milhares')).toBe(108_500_00)
  })
  it('edita na unidade do projeto sem perder centavos', () => {
    for (const u of ['unidades', 'milhares', 'milhoes'] as const) expect(lerCelula(editar(123_456_789_01, u), u)).toBe(123_456_789_01)
    expect(exibir(1_234_567_89, 'milhares')).toBe('1.234,6')
  })
  it('exige justificativa só acima do limite', () => {
    expect([excede(11000, 10000, 10), excede(11001, 10000, 10), excede(1, 0, 10), excede(0, 0, 10), excede(5000, 10000, 10)]).toEqual([false, true, true, false, false])
    expect([variacao(110, 100), variacao(5, 0), variacao(90, 100)]).toEqual(['+10,00%', 'novo', '-10,00%'])
  })
  it('nomeia os meses de exercícios que não começam em janeiro', () => {
    expect(mesesDoExercicio('2027-04-01').slice(7, 10)).toEqual(['Nov/27', 'Dez/27', 'Jan/28'])
    expect(mesesDoExercicio('2027-01-01')[0]).toBe('Jan')
  })
})
