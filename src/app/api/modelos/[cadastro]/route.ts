import { ehCadastro } from '@/lib/importacao/cadastros'
import { gerarModelo } from '@/lib/importacao/modelo'

export async function GET(_: Request, { params }: { params: Promise<{ cadastro: string }> }) {
  const { cadastro } = await params
  if (!ehCadastro(cadastro)) return new Response('Não encontrado', { status: 404 })
  return new Response(await gerarModelo(cadastro) as BodyInit, {
    headers: {
      'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'Content-Disposition': `attachment; filename="cubo-modelo-${cadastro}.xlsx"`,
    },
  })
}
