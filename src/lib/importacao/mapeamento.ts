import { CADASTROS, normalizar, type Cadastro } from './cadastros'
import type { Aba } from './leitor'

/** Campo do sistema -> índice da coluna no arquivo. */
export type Mapeamento = Record<string, number>

export function cabecalhos(aba: Aba, linha: number): string[] {
  const largura = Math.max(...aba.linhas.slice(linha).map((l) => l.celulas.length))
  return Array.from({ length: largura }, (_, i) => aba.linhas[linha].celulas[i]?.texto || `Coluna ${i + 1}`)
}

/** Reconhece as colunas: primeiro pelo mapeamento salvo, depois pelo nome. */
export function sugerirMapeamento(cadastro: Cadastro, colunas: string[], salvo?: Record<string, string> | null): Mapeamento {
  const nomes = colunas.map(normalizar)
  const mapa: Mapeamento = {}
  const usadas = new Set<number>()
  const usar = (campo: string, i: number) => {
    if (i < 0 || campo in mapa || usadas.has(i)) return
    mapa[campo] = i
    usadas.add(i)
  }
  const { campos } = CADASTROS[cadastro]
  if (salvo) for (const c of campos) if (salvo[c.chave]) usar(c.chave, nomes.indexOf(normalizar(salvo[c.chave])))
  for (const c of campos) {
    // A ordem dos sinônimos é a preferência quando duas colunas servem ao mesmo campo.
    for (const s of [normalizar(c.rotulo), ...c.sinonimos]) usar(c.chave, nomes.findIndex((n, i) => n === s && !usadas.has(i)))
  }
  return mapa
}
