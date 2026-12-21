'use client'

export default function Erro({ reset }: { reset: () => void }) {
  return (
    <div className="entrada-pagina">
      <div className="cartao">
        <h1>Algo deu errado</h1>
        <p>Não foi possível carregar esta página. Tente de novo; se continuar, avise o administrador.</p>
        <button className="botao p" onClick={reset}>Tentar de novo</button>
      </div>
    </div>
  )
}
