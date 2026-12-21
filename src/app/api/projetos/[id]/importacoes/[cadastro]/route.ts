import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { cargaVigente, lerTudo } from '@/lib/consultas'
import { CADASTROS, ehCadastro, type Cadastro } from '@/lib/importacao/cadastros'
import { acharCabecalho, ErroImportacao, lerArquivo, LIMITE_BYTES, LIMITE_LINHAS } from '@/lib/importacao/leitor'
import { cabecalhos, sugerirMapeamento, type Mapeamento } from '@/lib/importacao/mapeamento'
import { validar, type Contexto } from '@/lib/importacao/validacao'
import { criarCliente, mensagemDoBanco, obterSessao } from '@/lib/supabase/servidor'

const Pedido = z.object({
  etapa: z.enum(['ler', 'validar', 'confirmar']),
  arquivo: z.file().max(LIMITE_BYTES, 'O arquivo passa de 4 MB.'),
  aba: z.coerce.number().int().min(0).default(0),
  /** Número da linha do cabeçalho no arquivo; vazio para detectar. */
  cabecalho: z.coerce.number().int().positive().optional(),
  mapeamento: z.string().max(5_000).default('{}').transform((t, ctx) => {
    try {
      return z.record(z.string(), z.number().int().min(0)).parse(JSON.parse(t))
    } catch {
      ctx.addIssue({ code: 'custom', message: 'Mapeamento inválido.' })
      return z.NEVER
    }
  }),
  salvarMapeamento: z.enum(['sim', 'nao']).default('nao'),
})

const recusar = (erro: string, status = 422) => Response.json({ erro }, { status })

/**
 * As três etapas recebem o arquivo de novo e refazem a leitura: assim nada fica guardado entre elas e
 * o que se grava é sempre o que o servidor validou.
 */
export async function POST(req: Request, { params }: { params: Promise<{ id: string; cadastro: string }> }) {
  const { id, cadastro } = await params
  if (!ehCadastro(cadastro) || !z.uuid().safeParse(id).success) return recusar('Não encontrado.', 404)
  const sessao = await obterSessao()
  if (!sessao?.podeEditar) return recusar('Seu perfil não permite importar estruturas.', 403)
  const sb = await criarCliente()
  const { data: projeto } = await sb.from('projetos').select('id').eq('id', id).maybeSingle()
  if (!projeto) return recusar('Projeto não encontrado.', 404)

  const pedido = Pedido.safeParse(Object.fromEntries(await req.formData().catch(() => new FormData())))
  if (!pedido.success) return recusar(pedido.error.issues[0].message, 400)
  const { etapa, arquivo, mapeamento, salvarMapeamento } = pedido.data

  try {
    const abas = await lerArquivo(arquivo.name, new Uint8Array(await arquivo.arrayBuffer()))
    const aba = abas[pedido.data.aba]
    if (!aba) throw new ErroImportacao('Aba não encontrada no arquivo.')
    const informado = pedido.data.cabecalho
    const cab = informado ? aba.linhas.findIndex((l) => l.n === informado) : acharCabecalho(aba, cadastro)
    if (cab < 0) throw new ErroImportacao(`A linha ${informado} está vazia. Escolha a linha com os nomes das colunas.`)
    const colunas = cabecalhos(aba, cab)
    const linhas = aba.linhas.slice(cab + 1)

    if (etapa === 'ler') {
      const { data: salvo } = await sb.from('mapeamentos').select('colunas').eq('cadastro', cadastro).maybeSingle()
      return Response.json({
        abas: abas.map((a) => a.nome),
        aba: pedido.data.aba,
        cabecalho: aba.linhas[cab].n,
        colunas: colunas.map((nome, i) => ({ nome, exemplo: linhas.find((l) => l.celulas[i]?.texto)?.celulas[i].texto.slice(0, 80) ?? '' })),
        linhas: linhas.length,
        mapeamento: sugerirMapeamento(cadastro, colunas, salvo?.colunas),
      })
    }

    if (linhas.length > LIMITE_LINHAS) throw new ErroImportacao(`O arquivo tem mais de ${LIMITE_LINHAS.toLocaleString('pt-BR')} linhas.`)
    conferirMapeamento(cadastro, mapeamento, colunas.length)
    const r = validar(cadastro, linhas, mapeamento, await contexto(id, cadastro))
    if (etapa === 'validar')
      return Response.json({ total: r.total, validas: r.registros.length, erros: r.erros, avisos: r.avisos, ocorrencias: r.ocorrencias.slice(0, 2_000), amostra: r.registros.slice(0, 8) })

    if (r.registros.length === 0) throw new ErroImportacao('Nenhuma linha válida para importar.')
    const { data: versao, error } = await sb.rpc('confirmar_importacao', {
      p_projeto: id,
      p_cadastro: cadastro,
      p_carga: { arquivo: arquivo.name.slice(0, 255), aba: aba.nome, total_linhas: r.total, avisos: r.avisos, erros: r.erros, ocorrencias: r.ocorrencias.slice(0, 500) },
      p_linhas: r.registros,
      p_mapeamento: salvarMapeamento === 'sim' ? Object.fromEntries(Object.entries(mapeamento).map(([campo, i]) => [campo, colunas[i]])) : null,
    })
    if (error) return recusar(mensagemDoBanco(error))
    revalidatePath(`/projetos/${id}`, 'layout')
    return Response.json({ versao, gravadas: r.registros.length })
  } catch (e) {
    if (e instanceof ErroImportacao) return recusar(e.message)
    console.error('Falha na importação:', e)
    return recusar('Não foi possível processar o arquivo.', 500)
  }
}

function conferirMapeamento(cadastro: Cadastro, mapa: Mapeamento, colunas: number) {
  const { campos } = CADASTROS[cadastro]
  const falta = campos.find((c) => c.obrigatorio && !(c.chave in mapa))
  if (falta) throw new ErroImportacao(`Indique a coluna do campo "${falta.rotulo}".`)
  const indices = Object.values(mapa)
  if (new Set(indices).size !== indices.length) throw new ErroImportacao('A mesma coluna foi usada em dois campos.')
  if (indices.some((i) => i >= colunas) || Object.keys(mapa).some((k) => !campos.some((c) => c.chave === k)))
    throw new ErroImportacao('O mapeamento não corresponde ao arquivo.')
}

async function contexto(projeto: string, cadastro: Cadastro): Promise<Contexto> {
  const sb = await criarCliente()
  const ctx: Contexto = { centros: null, usuarios: [], centrosEmUso: [] }
  if (cadastro === 'unidades') {
    const carga = await cargaVigente(projeto, 'centros')
    if (carga) {
      const centros = await lerTudo<{ codigo: string }>((de, ate) =>
        sb.from('centros_custo').select('codigo').eq('importacao_id', carga.id).order('codigo').range(de, ate))
      ctx.centros = centros.map((c) => c.codigo)
    }
  } else if (cadastro === 'centros') {
    const membros = await lerTudo<{ email: string }>((de, ate) => sb.from('membros').select('email').order('usuario_id').range(de, ate))
    ctx.usuarios = membros.map((m) => m.email.toLowerCase())
    const carga = await cargaVigente(projeto, 'unidades')
    if (carga) {
      const unidades = await lerTudo<{ ccs_diretos: string[]; ccs_rateados: string[] }>((de, ate) =>
        sb.from('unidades_negocio').select('ccs_diretos, ccs_rateados').eq('importacao_id', carga.id).order('codigo').range(de, ate))
      ctx.centrosEmUso = unidades.flatMap((u) => [...u.ccs_diretos, ...u.ccs_rateados])
    }
  }
  return ctx
}
