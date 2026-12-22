import { centavosParaDecimal, formatarReais, lerValor, type ValorLido } from '../dominio/valores'
import { CADASTROS, normalizar, type Cadastro } from './cadastros'
import type { Celula, Linha } from './leitor'
import type { Mapeamento } from './mapeamento'

export type Ocorrencia = { tipo: 'erro' | 'aviso'; linha: number | null; valor: string; problema: string }

export type Conta = {
  codigo: string; descricao: string; conta_superior: string | null; nivel: number; analitica: boolean
  natureza: 'devedora' | 'credora' | null; grupo: string | null; linha_gerencial: string | null
  saldo_corrente: string | null; saldo_comparativo: string | null
}
export type Centro = {
  codigo: string; finalidade: string; papel_rateio: string | null; gestor: string | null; suplente: string | null
  centro_superior: string | null; empresa: string | null; tipo: string | null
}
export type Unidade = {
  codigo: string; nome: string; ccs_diretos: string[]; ccs_rateados: string[]
  criterio_rateio: string | null; responsavel: string | null; segmento: string | null
}
export type Registro = Conta | Centro | Unidade

export type Contexto = {
  /** Centros de custo vigentes; null se ainda não foram importados. */
  centros: string[] | null
  /** E-mails dos usuários cadastrados, em minúsculas. */
  usuarios: string[]
  /** CCs citados pelas unidades de negócio vigentes. */
  centrosEmUso: string[]
}

export type Resultado = { total: number; registros: Registro[]; ocorrencias: Ocorrencia[]; erros: number; avisos: number }

type Bruto = { n: number; get: (campo: string) => Celula }

export function validar(cadastro: Cadastro, linhas: Linha[], mapa: Mapeamento, ctx: Contexto): Resultado {
  const oc: Ocorrencia[] = []
  const vazia: Celula = { texto: '' }
  const campos = CADASTROS[cadastro].campos
  const brutos: Bruto[] = []
  const vistos = new Map<string, number>()
  let total = 0

  for (const l of linhas) {
    const get = (campo: string) => (campo in mapa ? (l.celulas[mapa[campo]] ?? vazia) : vazia)
    if (campos.every((c) => get(c.chave).texto === '')) continue
    total++
    const problema = primeiroProblema(campos, get)
    const codigo = get('codigo').texto
    if (problema) {
      oc.push({ tipo: 'erro', linha: l.n, ...problema })
    } else if (vistos.has(codigo)) {
      oc.push({ tipo: 'erro', linha: l.n, valor: codigo, problema: `Código duplicado: já aparece na linha ${vistos.get(codigo)}` })
    } else {
      vistos.set(codigo, l.n)
      brutos.push({ n: l.n, get })
    }
  }

  const registros =
    cadastro === 'contas' ? validarContas(brutos, oc) : cadastro === 'centros' ? validarCentros(brutos, ctx, oc) : validarUnidades(brutos, ctx, oc)

  oc.sort((a, b) => Number(a.tipo === 'aviso') - Number(b.tipo === 'aviso') || (a.linha ?? 0) - (b.linha ?? 0))
  const erros = oc.filter((o) => o.tipo === 'erro').length
  return { total, registros, ocorrencias: oc, erros, avisos: oc.length - erros }
}

function primeiroProblema(campos: (typeof CADASTROS)[Cadastro]['campos'], get: Bruto['get']) {
  for (const c of campos) {
    const cel = get(c.chave)
    if (cel.erro) return { valor: cel.texto, problema: `${c.rotulo}: a fórmula do Excel resultou em erro` }
    if (c.obrigatorio && cel.texto === '') return { valor: get('codigo').texto, problema: `${c.rotulo} não preenchido` }
    if (c.codigo && cel.numero !== undefined && !Number.isInteger(cel.numero))
      return { valor: cel.texto, problema: `${c.rotulo} está como número e pode ter perdido zeros (1.10 vira 1.1). Formate a coluna como Texto` }
  }
  return null
}

const ouNulo = (c: Celula) => c.texto || null

/** Traduz um texto livre por prefixo normalizado; avisa quando não reconhece. */
function opcao(b: Bruto, campo: string, rotulo: string, opcoes: Record<string, string>, oc: Ocorrencia[]): string | null {
  const { texto } = b.get(campo)
  if (!texto) return null
  const n = normalizar(texto)
  const achada = opcoes[n]
  if (!achada) oc.push({ tipo: 'aviso', linha: b.n, valor: texto, problema: `${rotulo} não reconhecido: o campo ficará vazio` })
  return achada ?? null
}

/**
 * Remove itens cujo superior não existe ou que formam ciclo, repetindo até estabilizar, porque tirar
 * um item pode deixar os filhos dele sem superior.
 */
function limparHierarquia(brutos: Bruto[], superior: Map<string, string | null>, nome: string, oc: Ocorrencia[]): Bruto[] {
  let vivos = brutos
  for (;;) {
    const codigos = new Set(vivos.map((b) => b.get('codigo').texto))
    const proximos = vivos.filter((b) => {
      const cod = b.get('codigo').texto
      const sup = superior.get(cod)
      if (sup && !codigos.has(sup)) {
        oc.push({ tipo: 'erro', linha: b.n, valor: cod, problema: `${nome} superior ${sup} não existe no arquivo ou tem erro` })
        return false
      }
      const visitados = new Set<string>()
      for (let p: string | null | undefined = cod; p; p = superior.get(p)) {
        if (visitados.has(p)) {
          oc.push({ tipo: 'erro', linha: b.n, valor: cod, problema: `Hierarquia circular em ${nome.toLowerCase()} superior` })
          return false
        }
        visitados.add(p)
      }
      return true
    })
    if (proximos.length === vivos.length) return vivos
    vivos = proximos
  }
}

const TIPOS_CONTA: Record<string, string> = { s: 'sintetica', sintetica: 'sintetica', t: 'sintetica', totalizadora: 'sintetica', a: 'analitica', analitica: 'analitica' }
const NATUREZAS: Record<string, string> = { d: 'devedora', devedora: 'devedora', debito: 'devedora', devedor: 'devedora', c: 'credora', credora: 'credora', credito: 'credora', credor: 'credora' }
const GRUPOS: Record<string, string> = {
  ativo: 'ativo', passivo: 'passivo', pl: 'pl', 'patrimonio liquido': 'pl', receita: 'receita', receitas: 'receita',
  custo: 'custo', custos: 'custo', despesa: 'despesa', despesas: 'despesa',
}
const DEVEDORES = new Set(['ativo', 'custo', 'despesa'])

function validarContas(brutos: Bruto[], oc: Ocorrencia[]): Conta[] {
  // Valores ilegíveis eliminam a linha antes de montar a hierarquia.
  const saldos = new Map<string, Record<'saldo_corrente' | 'saldo_comparativo', ValorLido | null>>()
  let vivos = brutos.filter((b) => {
    const s = { saldo_corrente: null, saldo_comparativo: null } as { saldo_corrente: ValorLido | null; saldo_comparativo: ValorLido | null }
    for (const campo of ['saldo_corrente', 'saldo_comparativo'] as const) {
      const c = b.get(campo)
      if (c.texto === '') continue
      s[campo] = lerValor(c.numero ?? c.texto)
      if (!s[campo]) {
        oc.push({ tipo: 'erro', linha: b.n, valor: c.texto, problema: 'Saldo não é um número válido' })
        return false
      }
    }
    saldos.set(b.get('codigo').texto, s)
    return true
  })

  // Deduz pelos códigos do arquivo todo: se a superior tiver erro, os filhos são acusados em vez de mudar de nível.
  const todos = new Set(brutos.map((b) => b.get('codigo').texto))
  const superior = new Map(brutos.map((b) => {
    const cod = b.get('codigo').texto
    return [cod, b.get('conta_superior').texto || deduzirSuperior(cod, todos)]
  }))
  vivos = limparHierarquia(vivos, superior, 'Conta', oc)

  const comFilhos = new Set(vivos.map((b) => superior.get(b.get('codigo').texto)).filter(Boolean))
  const nivel = (cod: string) => {
    let n = 1
    for (let p = superior.get(cod); p; p = superior.get(p)) n++
    return n
  }
  const contas = vivos.map((b) => {
    const codigo = b.get('codigo').texto
    const tipo = opcao(b, 'tipo', 'Tipo da conta', TIPOS_CONTA, oc)
    if (tipo === 'analitica' && comFilhos.has(codigo))
      oc.push({ tipo: 'aviso', linha: b.n, valor: codigo, problema: 'Marcada como analítica, mas tem contas abaixo: será tratada como sintética' })
    const grupo = opcao(b, 'grupo', 'Grupo', GRUPOS, oc)
    const natureza = opcao(b, 'natureza', 'Natureza', NATUREZAS, oc) ?? (grupo ? (DEVEDORES.has(grupo) ? 'devedora' : 'credora') : null)
    return {
      n: b.n,
      codigo,
      descricao: b.get('descricao').texto,
      conta_superior: superior.get(codigo) ?? null,
      nivel: nivel(codigo),
      analitica: !comFilhos.has(codigo) && tipo !== 'sintetica',
      natureza: natureza as Conta['natureza'],
      grupo,
      linha_gerencial: ouNulo(b.get('linha_gerencial')),
      saldo_corrente: null as string | null,
      saldo_comparativo: null as string | null,
    }
  })
  if (contas.length > 0 && !contas.some((c) => c.analitica))
    oc.push({ tipo: 'aviso', linha: null, valor: '—', problema: 'Nenhuma conta analítica no arquivo: não haverá onde lançar valores' })

  for (const [campo, rotulo] of [['saldo_corrente', 'corrente'], ['saldo_comparativo', 'comparativo']] as const) {
    const lidos = contas.flatMap((c) => {
      const v = saldos.get(c.codigo)?.[campo]
      return v ? [{ conta: c, v }] : []
    })
    if (lidos.length === 0) {
      if (campo === 'saldo_corrente' && contas.length > 0)
        oc.push({ tipo: 'aviso', linha: null, valor: '—', problema: 'Sem saldo do período corrente: as contas serão gravadas sem saldo' })
      continue
    }
    const assinado = resolverSinais(lidos)
    const analiticas = lidos.filter((l) => l.conta.analitica)
    for (const l of analiticas) l.conta[campo] = centavosParaDecimal(assinado(l))
    const soma = analiticas.reduce((s, l) => s + assinado(l), 0n)
    if (soma !== 0n)
      oc.push({ tipo: 'aviso', linha: null, valor: formatarReais(soma), problema: `Saldo ${rotulo}: débitos e créditos das contas analíticas não fecham (diferença ao lado)` })

    // Balancetes trazem o total nas contas sintéticas. O total não é gravado, só conferido.
    const totais = new Map<string, bigint>()
    for (const l of analiticas)
      for (let p = superior.get(l.conta.codigo); p; p = superior.get(p)) totais.set(p, (totais.get(p) ?? 0n) + assinado(l))
    for (const l of lidos) {
      if (l.conta.analitica) continue
      const abs = (x: bigint) => (x < 0n ? -x : x)
      const diferenca = abs(abs(totais.get(l.conta.codigo) ?? 0n) - abs(l.v.centavos))
      if (diferenca !== 0n)
        oc.push({ tipo: 'aviso', linha: l.conta.n, valor: l.conta.codigo, problema: `Saldo ${rotulo} da conta sintética difere da soma das analíticas em ${formatarReais(diferenca)}; vale a soma` })
    }
  }
  return contas.map(({ n: _n, ...c }) => c)
}

function deduzirSuperior(codigo: string, codigos: Set<string>): string | null {
  const separado = /[.\-/ ]/.test(codigo)
  for (let i = codigo.length - 1; i > 0; i--) {
    if (separado && !/[.\-/ ]/.test(codigo[i])) continue
    if (codigos.has(codigo.slice(0, i))) return codigo.slice(0, i)
  }
  return null
}

type SaldoLido = { conta: { analitica: boolean; natureza: Conta['natureza'] }; v: ValorLido }

/**
 * Cada ERP exporta saldos de um jeito: com D/C, com sinal (crédito negativo) ou em valor absoluto,
 * com o sinal dado pela natureza da conta. Devolve a leitura em que devedor é positivo.
 */
function resolverSinais(lidos: SaldoLido[]): (l: SaldoLido) => bigint {
  const comDC = (l: SaldoLido) => (l.v.sinal === 'C' ? -l.v.centavos : l.v.centavos)
  if (lidos.some((l) => l.v.sinal)) return comDC
  const pelaNatureza = (l: SaldoLido) => (l.conta.natureza === 'credora' ? -l.v.centavos : l.v.centavos)
  const analiticas = lidos.filter((l) => l.conta.analitica)
  const soma = (f: (l: SaldoLido) => bigint) => analiticas.reduce((s, l) => s + f(l), 0n)
  if (soma(comDC) === 0n) return comDC
  if (soma(pelaNatureza) === 0n) return pelaNatureza
  // Nenhuma leitura fecha: decide pelo sinal da maioria das contas credoras.
  const credoras = analiticas.filter((l) => l.conta.natureza === 'credora' && l.v.centavos !== 0n)
  const negativas = credoras.filter((l) => l.v.centavos < 0n).length
  return negativas * 2 > credoras.length ? comDC : pelaNatureza
}

const PAPEIS: Record<string, string> = {
  recebe: 'recebe', 'recebe rateio': 'recebe', recebedor: 'recebe', rateado: 'rateado', 'e rateado': 'rateado', rateia: 'rateado', ambos: 'ambos',
}
const TIPOS_CC: Record<string, string> = {
  produtivo: 'produtivo', produtiva: 'produtivo', producao: 'produtivo', apoio: 'apoio', auxiliar: 'apoio',
  administrativo: 'administrativo', administrativa: 'administrativo', adm: 'administrativo', comercial: 'comercial', vendas: 'comercial',
}

function validarCentros(brutos: Bruto[], ctx: Contexto, oc: Ocorrencia[]): Centro[] {
  const superior = new Map(brutos.map((b) => [b.get('codigo').texto, ouNulo(b.get('centro_superior'))]))
  const vivos = limparHierarquia(brutos, superior, 'Centro de custo', oc)
  const centros = vivos.map((b) => ({
    codigo: b.get('codigo').texto,
    finalidade: b.get('finalidade').texto,
    papel_rateio: opcao(b, 'papel_rateio', 'Papel no rateio', PAPEIS, oc),
    gestor: ouNulo(b.get('gestor')),
    suplente: ouNulo(b.get('suplente')),
    centro_superior: ouNulo(b.get('centro_superior')),
    empresa: ouNulo(b.get('empresa')),
    tipo: opcao(b, 'tipo', 'Tipo', TIPOS_CC, oc),
  }))
  if (centros.length === 0) return centros

  const geral = (valor: string, problema: string) => oc.push({ tipo: 'aviso', linha: null, valor, problema })
  const semPapel = centros.filter((c) => !c.papel_rateio).length
  if (semPapel) geral(`${semPapel} CCs`, 'Sem papel no rateio: complete antes de configurar os rateios')
  const semGestor = centros.filter((c) => !c.gestor).length
  if (semGestor) geral(`${semGestor} CCs`, 'Sem gestor: complete antes de abrir o ciclo')
  const pessoas = new Set(centros.flatMap((c) => [c.gestor, c.suplente]).filter((p): p is string => !!p))
  const novos = [...pessoas].filter((p) => !ctx.usuarios.includes(p.toLowerCase()))
  if (novos.length) geral(`${novos.length} pessoas`, `Gestores ou suplentes ainda sem usuário no sistema: ${resumir(novos)}`)
  const codigos = new Set(centros.map((c) => c.codigo))
  const orfaos = [...new Set(ctx.centrosEmUso)].filter((c) => !codigos.has(c))
  if (orfaos.length) geral(`${orfaos.length} CCs`, `Usados pelas unidades de negócio, mas fora deste arquivo: ${resumir(orfaos)}`)
  return centros
}

const resumir = (itens: string[]) => itens.slice(0, 5).join(', ') + (itens.length > 5 ? ` e mais ${itens.length - 5}` : '')

const CRITERIOS: Record<string, string> = {
  'percentual fixo': 'percentual_fixo', percentual: 'percentual_fixo', fixo: 'percentual_fixo', headcount: 'headcount',
  'numero de funcionarios': 'headcount', funcionarios: 'headcount', m2: 'area', m: 'area', area: 'area',
  horas: 'horas', receita: 'receita', consumo: 'consumo',
}

function validarUnidades(brutos: Bruto[], ctx: Contexto, oc: Ocorrencia[]): Unidade[] {
  const existentes = new Set(ctx.centros ?? [])
  const donos = new Map<string, string>()
  const lista = (c: Celula) => [...new Set(c.texto.split(/[;,|\n]/).map((s) => s.trim()).filter(Boolean))]
  return brutos.flatMap((b) => {
    const codigo = b.get('codigo').texto
    const erro = (valor: string, problema: string) => {
      oc.push({ tipo: 'erro', linha: b.n, valor, problema })
      return []
    }
    const diretos = lista(b.get('ccs_diretos'))
    const rateados = lista(b.get('ccs_rateados'))
    const citados = [...diretos, ...rateados]
    if (citados.length && !ctx.centros) return erro(citados[0], 'Importe os centros de custo antes das unidades de negócio')
    const inexistente = citados.find((c) => !existentes.has(c))
    if (inexistente) return erro(inexistente, 'Centro de custo inexistente no cadastro')
    const nosDois = diretos.find((c) => rateados.includes(c))
    if (nosDois) return erro(nosDois, 'O mesmo centro de custo está como direto e como rateado')
    const repetido = diretos.find((c) => donos.has(c))
    if (repetido) return erro(repetido, `Centro de custo direto já pertence à unidade ${donos.get(repetido)}`)
    const textoCriterio = b.get('criterio_rateio').texto
    const criterio = CRITERIOS[normalizar(textoCriterio)] ?? null
    if (textoCriterio && !criterio) return erro(textoCriterio, 'Critério de rateio inexistente')
    if (rateados.length && !criterio)
      oc.push({ tipo: 'aviso', linha: b.n, valor: codigo, problema: 'Tem centros rateados, mas nenhum critério de rateio' })
    for (const c of diretos) donos.set(c, codigo)
    return [{
      codigo, nome: b.get('nome').texto, ccs_diretos: diretos, ccs_rateados: rateados, criterio_rateio: criterio,
      responsavel: ouNulo(b.get('responsavel')), segmento: ouNulo(b.get('segmento')),
    }]
  })
}
