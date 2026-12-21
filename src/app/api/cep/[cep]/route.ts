import { z } from 'zod'

const ViaCep = z.object({ logradouro: z.string(), localidade: z.string(), uf: z.string() })

export async function GET(_: Request, { params }: { params: Promise<{ cep: string }> }) {
  const { cep } = await params
  if (!/^\d{8}$/.test(cep)) return Response.json({ erro: 'CEP inválido' }, { status: 400 })
  try {
    const r = await fetch(`https://viacep.com.br/ws/${cep}/json/`, { signal: AbortSignal.timeout(5_000) })
    const dados = ViaCep.safeParse(await r.json())
    if (!dados.success) return Response.json({ erro: 'CEP não encontrado' }, { status: 404 })
    return Response.json({ logradouro: dados.data.logradouro, cidade: dados.data.localidade, uf: dados.data.uf })
  } catch {
    return Response.json({ erro: 'Consulta de CEP indisponível' }, { status: 502 })
  }
}
