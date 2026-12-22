import Link from 'next/link'

export default function NaoEncontrado() {
  return (
    <div className="entrada-pagina">
      <div className="cartao">
        <h1>Página não encontrada</h1>
        <Link className="botao p" href="/">Ver projetos</Link>
      </div>
    </div>
  )
}
