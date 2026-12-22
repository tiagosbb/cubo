/** Remove a máscara e padroniza letras (o CNPJ alfanumérico existe desde julho de 2026). */
export function limparCnpj(texto: string): string {
  return texto.toUpperCase().replace(/[^0-9A-Z]/g, '')
}

export function cnpjValido(texto: string): boolean {
  const c = limparCnpj(texto)
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(c) || /^(.)\1+$/.test(c)) return false
  // Cada caractere vale seu código ASCII menos 48, regra que cobre dígitos e letras.
  const digito = (base: string) => {
    let peso = 2
    let soma = 0
    for (let i = base.length - 1; i >= 0; i--) {
      soma += (base.charCodeAt(i) - 48) * peso
      peso = peso === 9 ? 2 : peso + 1
    }
    const resto = soma % 11
    return resto < 2 ? 0 : 11 - resto
  }
  const d1 = digito(c.slice(0, 12))
  return c.endsWith(`${d1}${digito(c.slice(0, 12) + d1)}`)
}

export function formatarCnpj(texto: string): string {
  const c = limparCnpj(texto).slice(0, 14)
  return c
    .replace(/^(.{2})(.)/, '$1.$2')
    .replace(/^(.{6})(.)/, '$1.$2')
    .replace(/^(.{10})(.)/, '$1/$2')
    .replace(/^(.{15})(.)/, '$1-$2')
}
