import { contasOrcaveis, linhasDoCentro, obterCiclo, obterProjeto, versaoOriginal } from '@/lib/consultas'
import { mesesDoExercicio, paraCentavos } from '@/lib/dominio/orcamento'
import { ErroImportacao, lerArquivo, LIMITE_BYTES } from '@/lib/importacao/leitor'
import { gerarMatriz, lerMatriz } from '@/lib/importacao/matriz'
import { criarCliente, obterSessao } from '@/lib/supabase/servidor'

type Contexto = { params: Promise<{ id: string; centro: string }> }

const recusar = (erro: string, status = 422) => Response.json({ erro }, { status })

async function carregar({ params }: Contexto) {
  const { id, centro } = await params
  if (!(await obterSessao())?.tenant) return null
  const versao = versaoOriginal(await obterProjeto(id))
  const ciclo = await obterCiclo(versao.id)
  const codigo = decodeURIComponent(centro)
  const { data: visivel, error } = await (await criarCliente()).from('orcamento_centros').select('centro').eq('versao_id', versao.id).eq('centro', codigo).maybeSingle()
  if (error) throw new Error(error.message)
  return ciclo && visivel && { versao, ciclo, centro: codigo, contas: await contasOrcaveis(versao.id) }
}

/** Planilha do centro de custo, com as contas já marcadas e os valores gravados. */
export async function GET(_: Request, ctx: Contexto) {
  const d = await carregar(ctx)
  if (!d) return recusar('Não encontrado.', 404)
  const linhas = (await linhasDoCentro(d.versao.id, d.centro)).map((l) => ({
    conta: l.conta, descricao: l.descricao, meses: l.meses.map(paraCentavos), justificativa: l.justificativa ?? '',
  }))
  const nome = `matriz-${d.centro.replace(/[^\w.-]+/g, '_')}.xlsx`
  return new Response((await gerarMatriz(mesesDoExercicio(d.ciclo.inicio), linhas, d.contas)) as BodyInit, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="${nome}"`,
    },
  })
}

/** Só lê e confere a planilha: quem grava é a tela, depois que o gestor revisa. */
export async function POST(req: Request, ctx: Contexto) {
  const d = await carregar(ctx)
  if (!d) return recusar('Não encontrado.', 404)
  const arquivo = (await req.formData().catch(() => null))?.get('arquivo')
  if (!(arquivo instanceof File)) return recusar('Escolha uma planilha.', 400)
  if (arquivo.size > LIMITE_BYTES) return recusar('O arquivo passa de 4 MB.')
  try {
    const abas = await lerArquivo(arquivo.name, new Uint8Array(await arquivo.arrayBuffer()))
    return Response.json({ linhas: lerMatriz(abas, new Set(d.contas.map((c) => c.codigo)), d.ciclo.inicio) })
  } catch (e) {
    if (e instanceof ErroImportacao) return recusar(e.message)
    console.error('Falha ao ler a matriz:', e)
    return recusar('Não foi possível processar a planilha.', 500)
  }
}
