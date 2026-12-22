import { describe, expect, it } from 'vitest'
import { EntradaEmpresa, montarOrganograma, type Empresa, type Vinculo } from '../src/lib/dominio/societaria'

const v = (investidora_id: string, capital_total: number): Vinculo =>
  ({ investidora_id, capital_total, capital_votante: capital_total, relacao: 'controlada', metodo: 'integral', data_aquisicao: null })
const e = (id: string, ...vinculos: Vinculo[]): Empresa => ({ id, nome: id, cnpj: null, vinculos })
const por = (empresas: Empresa[]) => Object.fromEntries(montarOrganograma(empresas).map((p) => [p.id, p]))

describe('organograma', () => {
  it('multiplica as participações ao longo da cadeia', () => {
    const r = por([e('varejo', v('beta', 80)), e('beta', v('holding', 60)), e('holding')])
    expect(r.holding).toMatchObject({ efetiva: 100, nivel: 0 })
    expect(r.varejo).toMatchObject({ efetiva: 48, nivel: 2 })
  })
  it('soma os caminhos quando há mais de uma investidora', () => {
    const r = por([e('h'), e('a', v('h', 100)), e('b', v('h', 50)), e('c', v('a', 60), v('b', 40))])
    expect(r.c).toMatchObject({ efetiva: 80, nivel: 2, coluna: r.a.coluna })
  })
  it('não sobrepõe empresas do mesmo nível', () => {
    const r = montarOrganograma([e('h'), e('a', v('h', 100)), e('b', v('h', 60)), e('a1', v('a', 10)), e('a2', v('a', 10)), e('outra')])
    expect(new Set(r.map((p) => `${p.nivel}:${p.coluna}`)).size).toBe(r.length)
  })
})

describe('entrada de empresa', () => {
  const vinculo = { investidora_id: '7b0c1a52-3f0e-4a53-9c1e-0d8f3b1f2a11', capital_total: '33,3333%', capital_votante: '0', relacao: 'coligada', metodo: 'equivalencia', data_aquisicao: '' }
  const erros = (x: unknown) => EntradaEmpresa.safeParse(x).error?.issues.map((i) => i.path.join('.'))
  it('lê percentuais e datas vazias', () => {
    expect(EntradaEmpresa.parse({ nome: 'Beta', cnpj: '', vinculos: [vinculo] })).toMatchObject({ cnpj: null, vinculos: [{ capital_total: 33.3333, capital_votante: 0, data_aquisicao: null }] })
  })
  it('recusa percentual inválido, método sem controle e investidora repetida', () => {
    expect(erros({ nome: 'B', cnpj: '1', vinculos: [{ ...vinculo, capital_total: '0' }, { ...vinculo, capital_total: '100,5' }] })).toEqual(['nome', 'cnpj', 'vinculos.0.capital_total', 'vinculos.1.capital_total'])
    expect(erros({ nome: 'Beta', cnpj: '', vinculos: [{ ...vinculo, metodo: 'integral' }] })).toEqual(['vinculos.0.metodo'])
    expect(erros({ nome: 'Beta', cnpj: '', vinculos: [vinculo, vinculo] })).toEqual(['vinculos'])
  })
})
