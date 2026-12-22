import type { NextRequest } from 'next/server'
import cnaes from '@/dados/cnae-subclasses.json'
import { normalizar } from '@/lib/importacao/cadastros'

const lista = (cnaes as [codigo: string, descricao: string][]).map(([codigo, descricao]) => ({
  codigo, descricao, busca: normalizar(descricao),
}))

/** Busca nas subclasses da CNAE por código (com ou sem máscara) ou por palavras da descrição. */
export function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get('q') ?? '').slice(0, 100)
  const digitos = q.replace(/[\s./-]/g, '')
  const palavras = normalizar(q).split(' ').filter(Boolean)
  if (palavras.length === 0) return Response.json([])
  const achadas = /^\d+$/.test(digitos)
    ? lista.filter((c) => c.codigo.startsWith(digitos))
    : lista.filter((c) => palavras.every((p) => c.busca.includes(p)))
  return Response.json(achadas.slice(0, 30).map(({ codigo, descricao }) => ({ codigo, descricao })))
}
