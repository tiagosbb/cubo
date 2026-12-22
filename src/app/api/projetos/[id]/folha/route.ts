import { lerFolha, listarCargos, obterProjeto, versaoOriginal } from '@/lib/consultas'
import { paraCentavos } from '@/lib/dominio/orcamento'
import { gerarSalarios, lerSalarios } from '@/lib/importacao/folha'
import { ErroImportacao, lerArquivo, LIMITE_BYTES } from '@/lib/importacao/leitor'
import { obterSessao } from '@/lib/supabase/servidor'

type Contexto = { params: Promise<{ id: string }> }

const recusar = (erro: string, status = 422) => Response.json({ erro }, { status })

async function carregar({ params }: Contexto) {
  const { id } = await params
  if (!(await obterSessao())?.veSalarios) return null
  const projeto = await obterProjeto(id)
  return { versao: versaoOriginal(projeto), cargos: await listarCargos(id) }
}

export async function GET(_: Request, ctx: Contexto) {
  const d = await carregar(ctx)
  if (!d) return recusar('Não encontrado.', 404)
  const valores = (await lerFolha(d.versao.id)).valores.map((v) => ({ cargo: v.cargo, salario: paraCentavos(v.salario), beneficios: paraCentavos(v.beneficios) }))
  return new Response((await gerarSalarios(d.cargos, valores)) as BodyInit, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': 'attachment; filename="salarios-por-cargo.xlsx"',
    },
  })
}

/** Só lê e confere: quem grava é a tela, quando o RH/DP valoriza. */
export async function POST(req: Request, ctx: Contexto) {
  const d = await carregar(ctx)
  if (!d) return recusar('Não encontrado.', 404)
  const arquivo = (await req.formData().catch(() => null))?.get('arquivo')
  if (!(arquivo instanceof File)) return recusar('Escolha uma planilha.', 400)
  if (arquivo.size > LIMITE_BYTES) return recusar('O arquivo passa de 4 MB.')
  try {
    const abas = await lerArquivo(arquivo.name, new Uint8Array(await arquivo.arrayBuffer()))
    return Response.json({ cargos: lerSalarios(abas, new Set(d.cargos.map((c) => c.codigo))) })
  } catch (e) {
    if (e instanceof ErroImportacao) return recusar(e.message)
    console.error('Falha ao ler os salários:', e)
    return recusar('Não foi possível processar a planilha.', 500)
  }
}
