'use client'

import { useState, useTransition } from 'react'
import { avisarGestores } from '@/app/projetos/[id]/elaboracao/acoes'
import type { Aviso } from '@/lib/consultas'
import { formatarDataHora } from '@/lib/dominio/projeto'

type Props = { projeto: string; versao: string; configurado: boolean; avisos: Aviso[]; centros: { centro: string; pessoas: string[] }[] }

const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/

export function AvisarGestores({ projeto, versao, configurado, avisos, centros }: Props) {
  const [armado, setArmado] = useState(false)
  const [mensagem, setMensagem] = useState<{ tipo: 'ok' | 'falha'; texto: string }>()
  const [pendente, iniciar] = useTransition()
  const pessoas = new Set(centros.flatMap((c) => c.pessoas).map((p) => p.trim().toLowerCase()).filter((p) => EMAIL.test(p)))
  const semEmail = centros.filter((c) => !c.pessoas.some((p) => EMAIL.test(p.trim())))
  const enviar = () => {
    setArmado(false)
    iniciar(async () => {
      const r = await avisarGestores(projeto, versao)
      if (r.erro) return setMensagem({ tipo: 'falha', texto: r.erro })
      const enviados = r.enviados === 1 ? '1 aviso enviado.' : `${r.enviados} avisos enviados.`
      if (r.falhas?.length) return setMensagem({ tipo: 'falha', texto: `${enviados} Não saíram: ${r.falhas.join(', ')}.` })
      setMensagem({ tipo: 'ok', texto: r.enviados ? enviados : 'Todos já foram avisados há menos de uma hora.' })
    })
  }
  return (
    <section className="cartao">
      <div className="entre">
        <h2>Aviso aos gestores</h2>
        <div className="acoes">
          {armado && <button type="button" className="botao" onClick={() => setArmado(false)}>Cancelar</button>}
          <button type="button" className="botao p" disabled={!configurado || pendente || pessoas.size === 0} onClick={() => (armado ? enviar() : setArmado(true))}>
            {pendente ? 'Enviando…' : armado ? `Confirmar envio para ${pessoas.size === 1 ? '1 pessoa' : `${pessoas.size} pessoas`}` : 'Avisar por e-mail'}
          </button>
        </div>
      </div>
      <p>Cada gestor e suplente com centro de custo aberto recebe o prazo, a lista dos seus centros e o convite para entrar.</p>
      {!configurado && <p className="aviso atencao">O envio ainda não está ligado: falta configurar o servidor de e-mail.</p>}
      {semEmail.length > 0 && <p className="aviso atencao">Sem e-mail de gestor válido: {semEmail.slice(0, 5).map((c) => c.centro).join(', ')}{semEmail.length > 5 && ` e mais ${semEmail.length - 5}`}. Corrija no cadastro de centros de custo e salve as alterações do ciclo.</p>}
      {mensagem && <p className={`aviso ${mensagem.tipo}`} role={mensagem.tipo === 'ok' ? 'status' : 'alert'}>{mensagem.texto}</p>}
      {avisos.length > 0 && (
        <details>
          <summary>Últimos avisos</summary>
          <ul className="historico" style={{ marginTop: 12 }}>
            {avisos.map((a) => <li key={a.email}>{a.email}<small>{a.enviado === false ? 'Falhou' : a.enviado ? 'Enviado' : 'Sem confirmação'} em {formatarDataHora(a.criado_em)}</small></li>)}
          </ul>
        </details>
      )}
    </section>
  )
}
