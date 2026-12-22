/**
 * Valores em reais são tratados em centavos inteiros (bigint) e viajam como texto decimal
 * ("1234.56"), nunca como ponto flutuante.
 */
export type ValorLido = { centavos: bigint; sinal?: 'D' | 'C' }

export function centavosParaDecimal(c: bigint): string {
  const abs = (c < 0n ? -c : c).toString().padStart(3, '0')
  return `${c < 0n ? '-' : ''}${abs.slice(0, -2)}.${abs.slice(-2)}`
}

export function formatarReais(c: bigint): string {
  const [inteiro, dec] = centavosParaDecimal(c < 0n ? -c : c).split('.')
  return `${c < 0n ? '-' : ''}R$ ${inteiro.replace(/\B(?=(\d{3})+$)/g, '.')},${dec}`
}

/** Lê "18.240,55", "R$ 1.234,50 D", "(500,00)", "500-", "1234.56" ou um número do Excel. */
export function lerValor(entrada: string | number): ValorLido | null {
  if (typeof entrada === 'number') {
    if (!Number.isFinite(entrada) || Math.abs(entrada) >= 1e15) return null
    return { centavos: decimalParaCentavos(entrada.toFixed(4)) }
  }
  let t = entrada.replace(/R\$|\s/gi, '').toUpperCase()
  if (t === '-' || t === '–') return { centavos: 0n }
  let sinal: 'D' | 'C' | undefined
  if (/[DC]$/.test(t)) {
    sinal = t.slice(-1) as 'D' | 'C'
    t = t.slice(0, -1)
  }
  let negativo = false
  if (/^\(.*\)$/.test(t)) {
    negativo = true
    t = t.slice(1, -1)
  } else if (/^[-−]/.test(t) || /[-−]$/.test(t)) {
    negativo = true
    t = t.replace(/^[-−]|[-−]$/, '')
  }
  let decimal: string
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t) || /^\d+(,\d+)?$/.test(t)) {
    decimal = t.replace(/\./g, '').replace(',', '.')
  } else if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(t) || /^\d+\.\d+$/.test(t)) {
    decimal = t.replace(/,/g, '')
  } else {
    return null
  }
  if (decimal.split('.')[0].length > 15) return null
  const c = decimalParaCentavos(decimal)
  return { centavos: negativo ? -c : c, sinal }
}

/** Lê o texto decimal vindo do banco ("-1234.56"). */
export const decimalTextoParaCentavos = (texto: string): bigint => decimalParaCentavos(texto)

function decimalParaCentavos(texto: string): bigint {
  const negativo = texto.startsWith('-')
  const [inteiro, frac = ''] = texto.replace('-', '').split('.')
  let c = BigInt(inteiro) * 100n + BigInt(frac.slice(0, 2).padEnd(2, '0'))
  if (Number(frac[2] ?? 0) >= 5) c += 1n
  return negativo ? -c : c
}
