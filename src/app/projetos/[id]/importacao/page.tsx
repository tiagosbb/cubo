import { redirect } from 'next/navigation'

export default async function Pagina({ params }: { params: Promise<{ id: string }> }) {
  redirect(`/projetos/${(await params).id}/importacao/contas`)
}
