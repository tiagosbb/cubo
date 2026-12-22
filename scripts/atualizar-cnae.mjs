// Baixa a lista oficial de subclasses da CNAE (IBGE) para src/dados. Uso: npm run cnae
import { writeFile } from 'node:fs/promises'

const resp = await fetch('https://servicodados.ibge.gov.br/api/v2/cnae/subclasses')
if (!resp.ok) throw new Error(`IBGE respondeu ${resp.status}`)
const lista = (await resp.json())
  .map((s) => [s.id, s.descricao.charAt(0) + s.descricao.slice(1).toLocaleLowerCase('pt-BR')])
  .sort((a, b) => a[0].localeCompare(b[0]))
if (lista.length < 1300 || lista.some(([id]) => !/^\d{7}$/.test(id))) throw new Error(`Lista inesperada: ${lista.length} itens`)
await writeFile(new URL('../src/dados/cnae-subclasses.json', import.meta.url), `[\n${lista.map((s) => JSON.stringify(s)).join(',\n')}\n]\n`)
console.log(`${lista.length} subclasses gravadas`)
