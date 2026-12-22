'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { salvarProjeto } from '@/app/projetos/acoes'
import type { LinhaProjeto } from '@/lib/consultas'
import { formatarCnpj } from '@/lib/dominio/cnpj'
import { MESES, UNIDADES, type EntradaProjeto } from '@/lib/dominio/projeto'
import { BuscaCnae } from './BuscaCnae'

type Props = { projeto?: LinhaProjeto; somenteLeitura?: boolean; children: React.ReactNode }

const VAZIO: EntradaProjeto = {
  tipo_entidade: 'empresa', nome: '', cnpj: '', tipo_demonstracao: 'individual', unidade_monetaria: 'milhares', data_base: '',
  inicio_exercicio: 1, ano_orcamento: '', cep: '', logradouro: '', numero: '', complemento: '', cidade: '', uf: '', pais: 'Brasil', cnaes: [],
}

function deProjeto(p: LinhaProjeto): EntradaProjeto {
  return {
    tipo_entidade: p.tipo_entidade, nome: p.nome, cnpj: formatarCnpj(p.cnpj ?? ''), tipo_demonstracao: p.tipo_demonstracao,
    unidade_monetaria: p.unidade_monetaria, data_base: p.data_base, inicio_exercicio: p.inicio_exercicio, ano_orcamento: p.ano_orcamento,
    cep: p.cep?.replace(/(\d{5})/, '$1-') ?? '', logradouro: p.logradouro ?? '', numero: p.numero ?? '', complemento: p.complemento ?? '',
    cidade: p.cidade ?? '', uf: p.uf ?? '', pais: p.pais,
    cnaes: p.projeto_cnaes.toSorted((a, b) => Number(b.principal) - Number(a.principal) || a.codigo.localeCompare(b.codigo)),
  }
}

export function FormularioProjeto({ projeto, somenteLeitura, children }: Props) {
  const [d, setD] = useState(() => (projeto ? deProjeto(projeto) : VAZIO))
  const [erros, setErros] = useState<Record<string, string>>({})
  const [erroGeral, setErroGeral] = useState<string>()
  const [avisoCep, setAvisoCep] = useState<string>()
  const [salvando, iniciar] = useTransition()
  const grupo = d.tipo_entidade === 'grupo'

  const mudar = (novo: Partial<EntradaProjeto>) => {
    setD((a) => ({ ...a, ...novo }))
    setErros((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in novo))))
  }

  const mudarDataBase = (data_base: string) => {
    const [ano, mes] = data_base.split('-').map(Number)
    // Perto do fim do ano o ciclo é o do ano seguinte; o usuário pode trocar.
    mudar(ano >= 2000 && ano < 2100 ? { data_base, ano_orcamento: mes > 6 ? ano + 1 : ano } : { data_base })
  }
  const anoBase = Number(d.data_base.slice(0, 4))
  const anos = anoBase >= 2000 && anoBase < 2100 ? [anoBase, anoBase + 1] : []

  const mudarCep = async (texto: string) => {
    const digitos = texto.replace(/\D/g, '').slice(0, 8)
    mudar({ cep: digitos.replace(/^(\d{5})(\d)/, '$1-$2') })
    setAvisoCep(undefined)
    if (digitos.length !== 8) return
    try {
      const r = await fetch(`/api/cep/${digitos}`)
      const dados = await r.json()
      if (r.ok) setD((a) => (a.cep.replace(/\D/g, '') === digitos ? { ...a, ...dados } : a))
      else setAvisoCep(`${dados.erro}. Preencha o endereço manualmente.`)
    } catch {
      setAvisoCep('Consulta de CEP indisponível. Preencha o endereço manualmente.')
    }
  }

  const salvar = (e: React.FormEvent) => {
    e.preventDefault()
    setErroGeral(undefined)
    iniciar(async () => {
      try {
        const r = await salvarProjeto(projeto?.id ?? null, d)
        // Em caso de sucesso, a ação redireciona e não devolve nada.
        if (r) {
          setErros(r.campos)
          setErroGeral(r.erro)
        }
      } catch (erro) {
        if (typeof erro === 'object' && erro && 'digest' in erro && String(erro.digest).startsWith('NEXT_')) throw erro
        setErroGeral('Não foi possível salvar. Verifique sua conexão e tente de novo.')
      }
    })
  }

  const campo = (nome: keyof EntradaProjeto, rotulo: string, extra: React.InputHTMLAttributes<HTMLInputElement> = {}, dica?: string) => (
    <div className="campo">
      <label htmlFor={nome}>{rotulo}</label>
      <input
        id={nome}
        className="entrada"
        value={d[nome] as string}
        onChange={(e) => mudar({ [nome]: e.target.value })}
        aria-invalid={!!erros[nome]}
        aria-describedby={`${nome}-ajuda`}
        {...extra}
      />
      <span id={`${nome}-ajuda`}>
        {erros[nome] ? <span className="erro">{erros[nome]}</span> : dica && <span className="dica">{dica}</span>}
      </span>
    </div>
  )

  const segmentos = <C extends keyof EntradaProjeto>(nome: C, rotulo: string, opcoes: Record<string, string>, dica: string, desativadas: string[] = [], aoMudar?: (v: string) => void) => (
    <div role="radiogroup" aria-label={rotulo}>
      <span className="rotulo">{rotulo}</span>
      <div className="segmentos">
        {Object.entries(opcoes).map(([v, r]) => (
          <label key={v}>
            <input type="radio" name={nome} checked={d[nome] === v} disabled={desativadas.includes(v)} onChange={() => (aoMudar ? aoMudar(v) : mudar({ [nome]: v }))} />
            {r}
          </label>
        ))}
      </div>
      {erros[nome] ? <span className="erro">{erros[nome]}</span> : <span className="dica">{dica}</span>}
    </div>
  )

  return (
    <form onSubmit={salvar} className="pilha" noValidate>
      <div className="cabecalho">
        <div>
          <h1>Abertura de projeto</h1>
          <p>Cadastre a entidade, a moeda e a data-base. Ao salvar, o IPCA dos últimos 10 anos é buscado no Banco Central.</p>
        </div>
        <div className="acoes">
          <Link className="botao" href="/">{projeto ? 'Voltar' : 'Cancelar'}</Link>
          {!somenteLeitura && <button className="botao p" disabled={salvando}>{salvando ? 'Salvando…' : projeto ? 'Salvar alterações' : 'Salvar e buscar IPCA'}</button>}
        </div>
      </div>
      {erroGeral && <p className="aviso falha" role="alert">{erroGeral}</p>}
      <div className="colunas">
        <fieldset disabled={somenteLeitura} className="principal pilha" style={{ border: 0, margin: 0, padding: 0 }}>
          <section className="cartao">
            <h2>Entidade</h2>
            {segmentos('tipo_entidade', 'Tipo de entidade', { empresa: 'Empresa', grupo: 'Grupo Empresarial' }, 'Grupo permite as demonstrações Consolidada e Combinada.', [], (v) =>
              mudar({ tipo_entidade: v as 'empresa' | 'grupo', tipo_demonstracao: v === 'grupo' ? 'consolidada' : 'individual' }))}
            <div className="linha">
              {campo('nome', grupo ? 'Nome do grupo' : 'Nome da empresa', { maxLength: 200 })}
              {campo('cnpj', grupo ? 'CNPJ da controladora (opcional)' : 'CNPJ', { onChange: (e) => mudar({ cnpj: formatarCnpj(e.target.value) }), placeholder: '00.000.000/0000-00' })}
            </div>
            {segmentos('tipo_demonstracao', 'Tipo de demonstração', { individual: 'Individual', consolidada: 'Consolidada', combinada: 'Combinada' },
              grupo ? 'Consolidada: controladora e controladas. Combinada: entidades sob controle comum.' : 'Para empresa, a demonstração é sempre individual.',
              grupo ? [] : ['consolidada', 'combinada'])}
          </section>

          <section className="cartao">
            <h2>Moeda e período</h2>
            <div className="linha">
              <div className="campo">
                <label htmlFor="moeda">Moeda de apresentação</label>
                <input id="moeda" className="entrada" value="BRL · Real brasileiro" disabled />
                <span className="dica">No MVP, todas as empresas usam o real.</span>
              </div>
              {segmentos('unidade_monetaria', 'Unidade monetária', UNIDADES, 'Muda só a exibição; o sistema guarda o valor cheio.')}
            </div>
            <div className="linha">
              {campo('data_base', 'Data-base', { type: 'date', onChange: (e) => mudarDataBase(e.target.value) }, 'Último mês realizado e referência do IPCA.')}
              <div className="campo">
                <label htmlFor="inicio_exercicio">Início do exercício social</label>
                <select id="inicio_exercicio" className="entrada" value={String(d.inicio_exercicio)} onChange={(e) => mudar({ inicio_exercicio: e.target.value })}>
                  {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
                </select>
              </div>
              <div className="campo">
                <label htmlFor="ano_orcamento">Horizonte</label>
                <select id="ano_orcamento" className="entrada" value={String(d.ano_orcamento)} disabled={anos.length === 0} onChange={(e) => mudar({ ano_orcamento: e.target.value })}>
                  {anos.length === 0 && <option value="">Informe a data-base</option>}
                  {anos.map((a) => <option key={a} value={a}>Anual · {a}</option>)}
                </select>
                {erros.ano_orcamento && !erros.data_base && <span className="erro">{erros.ano_orcamento}</span>}
              </div>
            </div>
          </section>

          <section className="cartao">
            <h2>Atividade (CNAE)</h2>
            <BuscaCnae cnaes={d.cnaes} aoMudar={(cnaes) => mudar({ cnaes })} somenteLeitura={somenteLeitura} />
            {erros.cnaes && <span className="erro">{erros.cnaes}</span>}
          </section>

          <section className="cartao">
            <h2>Endereço</h2>
            <div className="linha">
              {campo('cep', 'CEP', { onChange: (e) => mudarCep(e.target.value), inputMode: 'numeric' }, avisoCep ?? 'Preenche o restante automaticamente.')}
              <div style={{ flex: '3 1 300px' }}>{campo('logradouro', 'Logradouro')}</div>
              {campo('numero', 'Número')}
            </div>
            <div className="linha">
              {campo('complemento', 'Complemento')}
              {campo('cidade', 'Cidade')}
              <div style={{ flex: '0 1 90px' }}>{campo('uf', 'UF', { maxLength: 2 })}</div>
              {campo('pais', 'País')}
            </div>
          </section>
        </fieldset>
        <aside className="lado pilha">{children}</aside>
      </div>
    </form>
  )
}
