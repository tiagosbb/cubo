import { centavosParaDecimal, decimalTextoParaCentavos, formatarReais, lerValor, type ValorLido } from '../dominio/valores'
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
export type Saldo = {
  /** Linha do arquivo; em linhas somadas, a primeira. */
  linha: number; conta: string; centro: string; mes: string; empresa: string | null; unidade: string | null; valor: string
}
export type Cargo = { codigo: string; nome: string }
export type Registro = Conta | Centro | Unidade | Cargo | Saldo

export type ContaVigente = Pick<Conta, 'codigo' | 'analitica' | 'natureza' | 'grupo' | 'saldo_corrente'>

export type Contexto = {
  /** Centros de custo vigentes; null se ainda não foram importados. */
  centros: string[] | null
  /** E-mails dos usuários cadastrados, em minúsculas. */
  usuarios: string[]
  /** CCs citados pelas unidades de negócio vigentes. */
  centrosEmUso: string[]
  /** Contas e unidades vigentes, para os saldos; null se ainda não foram importadas. */
  contas: ContaVigente[] | null
  unidades: string[] | null
  /** Contas ou centros com saldo mensal já importado. */
  comSaldo: string[]
  /** Data-base (aaaa-mm-dd) e mês inicial do exercício do projeto. */
  dataBase: string
  inicioExercicio: number
  /** Primeiro mês do exercício orçado, para o realizado. */
  inicioOrcamento: string
}

export const CONTEXTO_VAZIO: Contexto = {
  centros: null, usuarios: [], centrosEmUso: [], contas: null, unidades: null, comSaldo: [], dataBase: '', inicioExercicio: 1, inicioOrcamento: '',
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
    const codigo = codigoDe(cadastro, get)
    if (problema) {
      oc.push({ tipo: 'erro', linha: l.n, ...problema })
    } else if (cadastro === 'saldos' || cadastro === 'realizado') {
      brutos.push({ n: l.n, get })
    } else if (vistos.has(codigo)) {
      oc.push({ tipo: 'erro', linha: l.n, valor: codigo, problema: `Código duplicado: já aparece na linha ${vistos.get(codigo)}` })
    } else {
      vistos.set(codigo, l.n)
      brutos.push({ n: l.n, get })
    }
  }

  const validadores = { contas: validarContas, centros: validarCentros, unidades: validarUnidades, cargos: validarCargos, saldos: validarSaldos, realizado: validarRealizado }
  const registros = validadores[cadastro](brutos, ctx, oc)

  oc.sort((a, b) => Number(a.tipo === 'aviso') - Number(b.tipo === 'aviso') || (a.linha ?? 0) - (b.linha ?? 0))
  const erros = oc.filter((o) => o.tipo === 'erro').length
  return { total, registros, ocorrencias: oc, erros, avisos: oc.length - erros }
}

const codigoDe = (cadastro: Cadastro, get: Bruto['get']) => get('codigo').texto || (cadastro === 'cargos' ? get('nome').texto : '')

const validarCargos = (brutos: Bruto[]): Cargo[] => brutos.map((b) => ({ codigo: codigoDe('cargos', b.get), nome: b.get('nome').texto }))

function primeiroProblema(campos: (typeof CADASTROS)[Cadastro]['campos'], get: Bruto['get']) {
  for (const c of campos) {
    const cel = get(c.chave)
    if (cel.erro) return { valor: cel.texto, problema: `${c.rotulo}: a fórmula do Excel resultou em erro` }
    if (c.obrigatorio && cel.texto === '') return { valor: get(campos[0].chave).texto, problema: `${c.rotulo} não preenchido` }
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
  // Planos com um só grupo de resultado devedor: ficam em Despesa, que o orçamento trata como custo.
  'despesas e custos': 'despesa', 'custos e despesas': 'despesa',
}
const DEVEDORES = new Set(['ativo', 'custo', 'despesa'])

function validarContas(brutos: Bruto[], ctx: Contexto, oc: Ocorrencia[]): Conta[] {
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
  if (contas.length > 0) avisarSaldosOrfaos(ctx, new Set(contas.filter((c) => c.analitica).map((c) => c.codigo)), 'contas', oc)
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
  avisarSaldosOrfaos(ctx, codigos, 'CCs', oc)
  return centros
}

function avisarSaldosOrfaos(ctx: Contexto, codigos: Set<string>, nome: string, oc: Ocorrencia[]) {
  const orfaos = ctx.comSaldo.filter((c) => !codigos.has(c))
  if (orfaos.length)
    oc.push({ tipo: 'aviso', linha: null, valor: `${orfaos.length} ${nome}`, problema: `Com saldo mensal importado, mas sem lançamento possível neste arquivo: ${resumir(orfaos)}. Importe os saldos de novo depois desta carga` })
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

const NOMES_MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

/** Primeiro mês do exercício em que cai a data-base, como "aaaa-mm-01". */
export function inicioDoExercicio(dataBase: string, mesInicial: number): string {
  const [ano, mes] = dataBase.split('-').map(Number)
  return `${mes >= mesInicial ? ano : ano - 1}-${String(mesInicial).padStart(2, '0')}-01`
}

/** Lê "01/2026", "2026-01", "202601", "31/01/2026", "jan/26" ou "janeiro 2026"; "1" vale para o exercício. */
export function lerMes(texto: string, inicio: string): string | null {
  const t = normalizar(texto).replace(/ 00 00( 00)?$/, '') // hora que alguns ERPs acrescentam à data
  const [anoInicio, mesInicio] = inicio.split('-').map(Number)
  let ano: number
  let mes: number
  let p: RegExpMatchArray | null
  if ((p = t.match(/^(\d{1,2})$/))) {
    mes = Number(p[1])
    ano = mes >= mesInicio ? anoInicio : anoInicio + 1
  } else if ((p = t.match(/^(?:\d{1,2} )?(\d{1,2}) (\d{4})$/))) [mes, ano] = [Number(p[1]), Number(p[2])]
  else if ((p = t.match(/^(20\d{2}) ?(\d{2})(?: ?\d{2})?$/))) [ano, mes] = [Number(p[1]), Number(p[2])]
  else if ((p = t.match(/^([a-z]{3,9})(?: de)? ?(\d{4}|\d{2})$/))) {
    mes = NOMES_MESES.indexOf(p[1].slice(0, 3)) + 1
    ano = Number(p[2]) + (p[2].length === 2 ? 2000 : 0)
  } else if ((p = t.match(/^(\d{1,2}) (\d{2})$/))) [mes, ano] = [Number(p[1]), 2000 + Number(p[2])]
  else return null
  if (mes < 1 || mes > 12 || ano < 2000 || ano > 2099) return null
  return `${ano}-${String(mes).padStart(2, '0')}-01`
}

type LeituraSinal = { nome: string; valor: (l: { v: ValorLido; conta: ContaVigente }) => bigint }

type SaldoMensal = Omit<Saldo, 'linha' | 'conta' | 'valor'> & { n: number; conta: ContaVigente; v: ValorLido }

/** Confere cada linha com a estrutura vigente. `inicio` dá o ano aos meses informados só com o número. */
function lerSaldos(brutos: Bruto[], ctx: Contexto, oc: Ocorrencia[], inicio: string, foraDoPeriodo: (mes: string) => string | null): SaldoMensal[] {
  const contas = new Map((ctx.contas ?? []).map((c) => [c.codigo, c]))
  const centros = new Set(ctx.centros ?? [])
  const unidades = new Set(ctx.unidades ?? [])
  return brutos.flatMap((b) => {
    const erro = (valor: string, problema: string) => {
      oc.push({ tipo: 'erro', linha: b.n, valor, problema })
      return []
    }
    const texto = (campo: string) => b.get(campo).texto
    if (!ctx.contas) return erro(texto('conta'), 'Importe o plano de contas antes dos saldos')
    if (!ctx.centros) return erro(texto('centro'), 'Importe os centros de custo antes dos saldos')
    const conta = contas.get(texto('conta'))
    if (!conta) return erro(texto('conta'), 'Conta inexistente no plano de contas')
    if (!conta.analitica) return erro(conta.codigo, 'Conta sintética: os saldos entram só nas analíticas')
    if (!centros.has(texto('centro'))) return erro(texto('centro'), 'Centro de custo inexistente no cadastro')
    const unidade = ouNulo(b.get('unidade'))
    if (unidade && !unidades.has(unidade)) return erro(unidade, 'Unidade de negócio inexistente no cadastro')
    const mes = lerMes(texto('mes'), inicio)
    if (!mes) return erro(texto('mes'), 'Mês não reconhecido. Use, por exemplo, 01/2026')
    const fora = foraDoPeriodo(mes)
    if (fora) return erro(texto('mes'), fora)
    const celula = b.get('valor')
    const v = lerValor(celula.numero ?? celula.texto)
    if (!v) return erro(celula.texto, 'Valor não é um número válido')
    return [{ n: b.n, conta, centro: texto('centro'), mes, empresa: ouNulo(b.get('empresa')), unidade, v }]
  })
}

/** Soma as linhas com a mesma chave e aplica o sinal escolhido. */
function consolidar(lidos: SaldoMensal[], valor: LeituraSinal['valor'], oc: Ocorrencia[]): Saldo[] {
  const unicos = new Map<string, { saldo: Omit<Saldo, 'valor'>; centavos: bigint }>()
  for (const l of lidos) {
    const chave = JSON.stringify([l.conta.codigo, l.centro, l.mes, l.empresa, l.unidade])
    const igual = unicos.get(chave)
    if (igual) igual.centavos += valor(l)
    else unicos.set(chave, { saldo: { linha: l.n, conta: l.conta.codigo, centro: l.centro, mes: l.mes, empresa: l.empresa, unidade: l.unidade }, centavos: valor(l) })
  }
  if (unicos.size < lidos.length)
    oc.push({ tipo: 'aviso', linha: null, valor: `${lidos.length - unicos.size} linhas`, problema: 'Repetem conta, centro e mês de outra linha: os valores foram somados' })
  return [...unicos.values()].map(({ saldo, centavos }) => ({ ...saldo, valor: centavosParaDecimal(centavos) }))
}

const comoVeio: LeituraSinal = { nome: '', valor: (l) => (l.v.sinal === 'C' ? -l.v.centavos : l.v.centavos) }

function validarRealizado(brutos: Bruto[], ctx: Contexto, oc: Ocorrencia[]): Saldo[] {
  const inicio = ctx.inicioOrcamento
  const [ano, mes] = inicio.split('-').map(Number)
  const fim = new Date(Date.UTC(ano, mes + 10, 1)).toISOString().slice(0, 10)
  const nome = (d: string) => `${d.slice(5, 7)}/${d.slice(0, 4)}`
  const lidos = lerSaldos(brutos, ctx, oc, inicio, (m) => (m < inicio || m > fim ? `Mês fora do exercício orçado (${nome(inicio)} a ${nome(fim)})` : null))
  if (lidos.length === 0) return []
  // Sem balancete para conferir, o sinal sai das contas de custo e despesa: a maioria deve ser devedora.
  const gastos = lidos.filter((l) => (l.conta.grupo ?? 'despesa') === 'despesa' || l.conta.grupo === 'custo')
  const trocar = !lidos.some((l) => l.v.sinal) && gastos.filter((l) => l.v.centavos < 0n).length * 2 > gastos.length
  if (trocar) oc.push({ tipo: 'aviso', linha: null, valor: 'Sinal', problema: 'A maioria dos custos e despesas veio negativa: o sinal foi trocado, e gastos passaram a positivo' })
  return consolidar(lidos, trocar ? (l) => -l.v.centavos : comoVeio.valor, oc)
}

function validarSaldos(brutos: Bruto[], ctx: Contexto, oc: Ocorrencia[]): Saldo[] {
  const contas = new Map((ctx.contas ?? []).map((c) => [c.codigo, c]))
  const inicio = inicioDoExercicio(ctx.dataBase, ctx.inicioExercicio)
  const fim = `${ctx.dataBase.slice(0, 7)}-01`
  const lidos = lerSaldos(brutos, ctx, oc, inicio, (m) => (m > fim ? 'Mês depois da data-base do projeto' : null))
  if (lidos.length === 0) return []
  const geral = (valor: string, problema: string) => oc.push({ tipo: 'aviso', linha: null, valor, problema })

  // O sinal muda conforme o ERP. Vale a leitura em que mais contas batem com o balancete.
  const balancete = (c: ContaVigente) => (c.saldo_corrente === null ? null : decimalTextoParaCentavos(c.saldo_corrente))
  const doExercicio = lidos.filter((l) => l.mes >= inicio)
  const somar = (leitura: LeituraSinal) => {
    const somas = new Map<string, bigint>()
    for (const l of doExercicio) somas.set(l.conta.codigo, (somas.get(l.conta.codigo) ?? 0n) + leitura.valor(l))
    const batem = [...somas].filter(([c, s]) => s !== 0n && s === balancete(contas.get(c)!)).length
    return { leitura, somas, batem }
  }
  const leituras: LeituraSinal[] = lidos.some((l) => l.v.sinal)
    ? [comoVeio]
    : [
        comoVeio,
        { nome: 'Valores sem sinal: lidos pela natureza de cada conta, para bater com o balancete', valor: (l) => (l.conta.natureza === 'credora' ? -l.v.centavos : l.v.centavos) },
        { nome: 'Sinal trocado em relação ao balancete: débitos passaram a positivo', valor: (l) => -l.v.centavos },
      ]
  const { leitura, somas } = leituras.map(somar).reduce((a, b) => (b.batem > a.batem ? b : a))
  if (leitura.nome) geral('Sinal', leitura.nome)

  const saldos = consolidar(lidos, leitura.valor, oc)

  if (doExercicio.length > 0) {
    for (const [codigo, soma] of somas) {
      const esperado = balancete(contas.get(codigo)!)
      if (esperado !== null && soma !== esperado)
        oc.push({ tipo: 'aviso', linha: null, valor: codigo, problema: `Soma dos centros de custo no exercício (${formatarReais(soma)}) difere do balancete (${formatarReais(esperado)})` })
    }
    const faltam = [...contas.values()].filter((c) => (c.grupo === 'custo' || c.grupo === 'despesa') && (balancete(c) ?? 0n) !== 0n && !somas.has(c.codigo))
    if (faltam.length) geral(`${faltam.length} contas`, `De custo ou despesa, com saldo no balancete e fora deste arquivo: ${resumir(faltam.map((c) => c.codigo))}`)
    const meses = new Set(doExercicio.map((l) => l.mes))
    const ausentes: string[] = []
    for (let [a, m] = inicio.split('-').map(Number); `${a}-${String(m).padStart(2, '0')}-01` <= fim; m === 12 ? (a++, (m = 1)) : m++)
      if (!meses.has(`${a}-${String(m).padStart(2, '0')}-01`)) ausentes.push(`${String(m).padStart(2, '0')}/${a}`)
    if (ausentes.length) geral(`${ausentes.length} meses`, `Do exercício até a data-base, sem nenhum saldo: ${ausentes.join(', ')}`)
  } else geral('—', 'Nenhum mês do exercício da data-base no arquivo: não foi possível conferir com o balancete')
  return saldos
}
