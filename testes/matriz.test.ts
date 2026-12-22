import { describe, expect, it } from 'vitest'
import { mesesDoExercicio } from '../src/lib/dominio/orcamento'
import { lerArquivo } from '../src/lib/importacao/leitor'
import { gerarMatriz, lerMatriz } from '../src/lib/importacao/matriz'

const contas = new Set(['4.1', '4.10'])
const ler = async (csv: string, inicio = '2027-01-01') => lerMatriz(await lerArquivo('m.csv', new TextEncoder().encode(csv)), contas, inicio)
const cab = 'Conta;Descrição;Jan;Fev;Mar;Abr;Mai;Jun;Jul;Ago;Set;Out;Nov;Dez;Observação'

describe('planilha da matriz', () => {
  it('lê centavos, vazios e observação, e ignora a linha de total', async () => {
    expect(await ler(`${cab}\n4.1;Viagens;1.234,56;;-;(5,00);0;0;0;0;0;0;0;10;Feira\nTotal;;1;1;1;1;1;1;1;1;1;1;1;1;`)).toEqual([
      { conta: '4.1', meses: [123456, 0, 0, -500, 0, 0, 0, 0, 0, 0, 0, 1000], justificativa: 'Feira' },
    ])
  })
  it('recusa o arquivo inteiro e lista os problemas', async () => {
    const zeros = ';0'.repeat(12)
    await expect(ler(`${cab}\n9;X${zeros}\n4.1;V;abc${zeros}\n4.10;A${zeros}\n4.10;A${zeros}\n;sem conta;5`)).rejects.toThrow(
      /conta 9 não é[\s\S]*"abc" não é um valor[\s\S]*4\.10 aparece duas vezes[\s\S]*conta não preenchida/)
    await expect(ler('Conta;Jan;Fev\n4.1;1;2')).rejects.toThrow('Faltam colunas de meses')
    await expect(ler('a;b\n1;2')).rejects.toThrow('Use o modelo')
  })
  it('relê a própria planilha, em exercício que não começa em janeiro', async () => {
    const linha = { conta: '4.10', descricao: 'Água', meses: Array.from({ length: 12 }, (_, i) => i * 101), justificativa: '' }
    const bytes = await gerarMatriz(mesesDoExercicio('2027-04-01'), [linha], [{ codigo: '4.10', descricao: 'Água' }])
    expect(lerMatriz(await lerArquivo('m.xlsx', bytes), contas, '2027-04-01')).toEqual([{ conta: '4.10', meses: linha.meses, justificativa: '' }])
  })
})
