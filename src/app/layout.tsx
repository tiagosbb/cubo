import type { Metadata } from 'next'
import { Inter, Space_Grotesk } from 'next/font/google'
import './globals.css'

const texto = Inter({ subsets: ['latin'], variable: '--fonte-texto' })
const titulo = Space_Grotesk({ subsets: ['latin'], variable: '--fonte-titulo' })

export const metadata: Metadata = {
  title: { default: 'Cubo Analytics', template: '%s · Cubo Analytics' },
  icons: '/cubo-icone.svg',
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR" className={`${texto.variable} ${titulo.variable}`}>
      <body>{children}</body>
    </html>
  )
}
