import { formatarData } from '@/lib/dominio/projeto'
import type { Cadastro } from '@/lib/importacao/cadastros'
import type { Cargo, Centro, Conta, Registro, Saldo, Unidade } from '@/lib/importacao/validacao'

const NOMES: Record<string, string> = {
  devedora: 'Devedora', credora: 'Credora', ativo: 'Ativo', passivo: 'Passivo', pl: 'PL', receita: 'Receita', custo: 'Custo', despesa: 'Despesa',
  recebe: 'Recebe', rateado: 'É rateado', ambos: 'Ambos', produtivo: 'Produtivo', apoio: 'Apoio', administrativo: 'Administrativo', comercial: 'Comercial',
  percentual_fixo: 'Percentual fixo', headcount: 'Headcount', area: 'm²', horas: 'Horas', consumo: 'Consumo',
}
const nome = (v: string | null) => (v ? (NOMES[v] ?? v) : '—')

export function saldo(v: string | number | null) {
  if (v === null) return '—'
  const n = Number(v)
  return `${Math.abs(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${n < 0 ? 'C' : 'D'}`
}

type Coluna = { titulo: string; num?: boolean; valor: (r: Registro) => React.ReactNode }

const SALDOS = [
  { titulo: 'Conta', valor: (s: Saldo) => <span className="mono">{s.conta}</span> },
  { titulo: 'Centro de custo', valor: (s: Saldo) => <span className="mono">{s.centro}</span> },
  { titulo: 'Mês', valor: (s: Saldo) => formatarData(s.mes).slice(3) },
  { titulo: 'Unidade', valor: (s: Saldo) => s.unidade ?? '—' },
  { titulo: 'Empresa', valor: (s: Saldo) => s.empresa ?? '—' },
  { titulo: 'Valor (R$)', num: true, valor: (s: Saldo) => saldo(s.valor) },
] as Coluna[]

const COLUNAS: Record<Cadastro, Coluna[]> = {
  contas: ([
    { titulo: 'Conta', valor: (c: Conta) => <span className="mono">{c.codigo}</span> },
    { titulo: 'Descrição', valor: (c: Conta) => <span style={{ paddingLeft: (c.nivel - 1) * 14, fontWeight: c.analitica ? 400 : 600 }}>{c.descricao}</span> },
    { titulo: 'Tipo', valor: (c: Conta) => (c.analitica ? 'Analítica' : 'Sintética') },
    { titulo: 'Natureza', valor: (c: Conta) => nome(c.natureza) },
    { titulo: 'Grupo', valor: (c: Conta) => nome(c.grupo) },
    { titulo: 'Saldo corrente (R$)', num: true, valor: (c: Conta) => saldo(c.saldo_corrente) },
    { titulo: 'Comparativo (R$)', num: true, valor: (c: Conta) => saldo(c.saldo_comparativo) },
  ]) as Coluna[],
  centros: ([
    { titulo: 'Código', valor: (c: Centro) => <span className="mono">{c.codigo}</span> },
    { titulo: 'Finalidade', valor: (c: Centro) => c.finalidade },
    { titulo: 'CC superior', valor: (c: Centro) => c.centro_superior ?? '—' },
    { titulo: 'Rateio', valor: (c: Centro) => nome(c.papel_rateio) },
    { titulo: 'Tipo', valor: (c: Centro) => nome(c.tipo) },
    { titulo: 'Gestor', valor: (c: Centro) => c.gestor ?? '—' },
    { titulo: 'Empresa', valor: (c: Centro) => c.empresa ?? '—' },
  ]) as Coluna[],
  unidades: ([
    { titulo: 'Código', valor: (u: Unidade) => <span className="mono">{u.codigo}</span> },
    { titulo: 'Nome', valor: (u: Unidade) => u.nome },
    { titulo: 'CCs diretos', valor: (u: Unidade) => u.ccs_diretos.join(', ') || '—' },
    { titulo: 'CCs rateados', valor: (u: Unidade) => u.ccs_rateados.join(', ') || '—' },
    { titulo: 'Critério', valor: (u: Unidade) => nome(u.criterio_rateio) },
    { titulo: 'Responsável', valor: (u: Unidade) => u.responsavel ?? '—' },
  ]) as Coluna[],
  cargos: ([
    { titulo: 'Código', valor: (c: Cargo) => <span className="mono">{c.codigo}</span> },
    { titulo: 'Cargo', valor: (c: Cargo) => c.nome },
  ]) as Coluna[],
  saldos: SALDOS,
  realizado: SALDOS,
}

export function TabelaRegistros({ cadastro, registros }: { cadastro: Cadastro; registros: Registro[] }) {
  const colunas = COLUNAS[cadastro]
  return (
    <div className="rolagem alta" tabIndex={0}>
      <table>
        <thead><tr>{colunas.map((c) => <th key={c.titulo} scope="col" className={c.num ? 'num' : undefined}>{c.titulo}</th>)}</tr></thead>
        <tbody>
          {registros.map((r) => (
            <tr key={'codigo' in r ? r.codigo : r.linha}>{colunas.map((c) => <td key={c.titulo} className={c.num ? 'num' : undefined}>{c.valor(r)}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
