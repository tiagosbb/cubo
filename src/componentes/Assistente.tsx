'use client'

import { useRouter } from 'next/navigation'
import { useRef, useState } from 'react'
import { CADASTROS, limiteLinhas, type Cadastro } from '@/lib/importacao/cadastros'
import type { Ocorrencia, Registro } from '@/lib/importacao/validacao'
import { TabelaRegistros } from './TabelaRegistros'

type Leitura = { abas: string[]; aba: number; cabecalho: number; colunas: { nome: string; exemplo: string }[]; linhas: number; mapeamento: Record<string, number> }
type Validacao = { total: number; validas: number; erros: number; avisos: number; ocorrencias: Ocorrencia[]; amostra: Registro[] }
type Props = { projeto: string; cadastro: Cadastro; versaoVigente: number | null }

const ETAPAS = ['Arquivo', 'Mapeamento', 'Validação', 'Confirmação']
const TAMANHO_MAXIMO = 4 * 1024 * 1024
const OCORRENCIAS_VISIVEIS = 200
const fmt = (n: number) => n.toLocaleString('pt-BR')

export function Assistente({ projeto, cadastro, versaoVigente }: Props) {
  const def = CADASTROS[cadastro]
  const router = useRouter()
  const seletor = useRef<HTMLInputElement>(null)
  const [arquivo, setArquivo] = useState<File>()
  const [leitura, setLeitura] = useState<Leitura>()
  const [validacao, setValidacao] = useState<Validacao>()
  const [gravado, setGravado] = useState<{ versao: number; gravadas: number }>()
  const [salvarMapa, setSalvarMapa] = useState(true)
  const [ocupado, setOcupado] = useState(false)
  const [sobre, setSobre] = useState(false)
  const [erro, setErro] = useState<string>()
  const etapa = gravado ? 4 : validacao ? 3 : leitura ? 2 : 1

  async function enviar<T>(corpo: Record<string, string | number>, f: File): Promise<T | null> {
    const form = new FormData()
    form.set('arquivo', f)
    for (const [k, v] of Object.entries(corpo)) form.set(k, String(v))
    setOcupado(true)
    setErro(undefined)
    try {
      const r = await fetch(`/api/projetos/${projeto}/importacoes/${cadastro}`, { method: 'POST', body: form })
      const dados = await r.json()
      if (r.ok) return dados
      setErro(dados.erro)
    } catch {
      setErro('Não foi possível enviar o arquivo. Se ele foi alterado depois de escolhido, escolha-o de novo.')
    } finally {
      setOcupado(false)
    }
    return null
  }

  const recomecar = () => {
    setArquivo(undefined)
    setLeitura(undefined)
    setValidacao(undefined)
    setGravado(undefined)
    setErro(undefined)
  }

  async function ler(f: File, opcoes: { aba?: number; cabecalho?: number } = {}) {
    if (f.size > TAMANHO_MAXIMO) return setErro('O arquivo passa de 4 MB. Divida-o ou salve sem formatação.')
    const r = await enviar<Leitura>({ etapa: 'ler', ...opcoes }, f)
    if (!r) return
    setArquivo(f)
    setLeitura(r)
  }

  const pedido = (l: Leitura) => ({ aba: l.aba, cabecalho: l.cabecalho, mapeamento: JSON.stringify(l.mapeamento) })

  async function validar() {
    const r = await enviar<Validacao>({ etapa: 'validar', ...pedido(leitura!) }, arquivo!)
    if (r) setValidacao(r)
  }

  async function confirmar() {
    const r = await enviar<{ versao: number; gravadas: number }>({ etapa: 'confirmar', ...pedido(leitura!), salvarMapeamento: salvarMapa ? 'sim' : 'nao' }, arquivo!)
    if (!r) return
    setGravado(r)
    router.refresh()
  }

  function mapear(campo: string, coluna: string) {
    setLeitura((l) => {
      if (!l) return l
      // Cada coluna alimenta um só campo: escolher uma já usada tira dela o uso anterior.
      const mapeamento = Object.fromEntries(Object.entries(l.mapeamento).filter(([c, i]) => c !== campo && String(i) !== coluna))
      if (coluna !== '') mapeamento[campo] = Number(coluna)
      return { ...l, mapeamento }
    })
  }

  return (
    <section className="cartao" aria-busy={ocupado}>
      <div className="entre">
        <h2>{def.titulo}</h2>
        <ol className="etapas">
          {ETAPAS.map((nome, i) => (
            <li key={nome} className={i + 1 < etapa || gravado ? 'feita' : undefined} aria-current={i + 1 === etapa && !gravado ? 'step' : undefined}>
              <b>{i + 1 < etapa || gravado ? '✓' : i + 1}</b>{nome}
            </li>
          ))}
        </ol>
      </div>

      {erro && <p className="aviso falha" role="alert">{erro}</p>}

      {etapa === 1 && (
        <div
          className={`soltar${sobre ? ' sobre' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setSobre(true) }}
          onDragLeave={() => setSobre(false)}
          onDrop={(e) => { e.preventDefault(); setSobre(false); const f = e.dataTransfer.files[0]; if (f && !ocupado) ler(f) }}
        >
          <p>Arraste a planilha para cá ou escolha no computador.</p>
          <button type="button" className="botao p" disabled={ocupado} onClick={() => seletor.current?.click()}>{ocupado ? 'Lendo…' : 'Escolher arquivo'}</button>
          <input ref={seletor} type="file" accept=".xlsx,.xlsm,.csv" className="escondido" tabIndex={-1} aria-label="Arquivo para importar"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) ler(f) }} />
          <span className="dica">.xlsx ou .csv, até 4 MB e {fmt(limiteLinhas(cadastro))} linhas</span>
        </div>
      )}

      {leitura && arquivo && !gravado && (
        <div className="entre" style={{ padding: 14, border: '1px solid var(--linha)', borderRadius: 10, background: '#f8fafc' }}>
          <div>
            <strong>{arquivo.name}</strong>
            <span className="dica">{fmt(leitura.linhas)} linhas · aba &quot;{leitura.abas[leitura.aba]}&quot; · cabeçalho na linha {leitura.cabecalho}</span>
          </div>
          <button type="button" className="botao" disabled={ocupado} onClick={recomecar}>Trocar arquivo</button>
        </div>
      )}

      {etapa === 2 && leitura && arquivo && (
        <>
          <div className="linha">
            {leitura.abas.length > 1 && (
              <div className="campo">
                <label htmlFor="aba">Aba da planilha</label>
                <select id="aba" className="entrada" value={leitura.aba} disabled={ocupado} onChange={(e) => ler(arquivo, { aba: Number(e.target.value) })}>
                  {leitura.abas.map((a, i) => <option key={a} value={i}>{a}</option>)}
                </select>
              </div>
            )}
            <form className="campo" key={`${leitura.aba}-${leitura.cabecalho}`} onSubmit={(e) => { e.preventDefault(); ler(arquivo, { aba: leitura.aba, cabecalho: Number(new FormData(e.currentTarget).get('linha')) }) }}>
              <label htmlFor="linha">Linha com os nomes das colunas</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input id="linha" name="linha" type="number" min={1} required className="entrada" defaultValue={leitura.cabecalho} />
                <button className="botao" disabled={ocupado}>Reler</button>
              </div>
            </form>
          </div>
          <div className="rolagem">
            <table>
              <thead><tr><th scope="col">Campo do sistema</th><th scope="col">Coluna do arquivo</th><th scope="col">Exemplo</th></tr></thead>
              <tbody>
                {def.campos.map((c) => {
                  const i = leitura.mapeamento[c.chave]
                  return (
                    <tr key={c.chave}>
                      <td><label htmlFor={`m-${c.chave}`}><strong>{c.rotulo}</strong>{c.obrigatorio && ' (obrigatório)'}</label><span className="dica">{c.ajuda}</span></td>
                      <td style={{ minWidth: 220 }}>
                        <select id={`m-${c.chave}`} className="entrada" value={i ?? ''} onChange={(e) => mapear(c.chave, e.target.value)} aria-invalid={c.obrigatorio && i === undefined}>
                          <option value="">Não importar</option>
                          {leitura.colunas.map((col, n) => <option key={n} value={n}>{col.nome}</option>)}
                        </select>
                      </td>
                      <td className="mono">{i === undefined ? '—' : leitura.colunas[i].exemplo || '—'}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <div className="entre">
            <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input type="checkbox" checked={salvarMapa} onChange={(e) => setSalvarMapa(e.target.checked)} />
              Salvar este mapeamento para as próximas cargas
            </label>
            <button type="button" className="botao p" disabled={ocupado || def.campos.some((c) => c.obrigatorio && !(c.chave in leitura.mapeamento))} onClick={validar}>{ocupado ? 'Validando…' : 'Validar'}</button>
          </div>
        </>
      )}

      {etapa === 3 && validacao && (
        <>
          <div className="linha">
            <div className="contagem" style={{ background: '#f0fdf4', color: '#166534' }}><b className="titulo">{fmt(validacao.validas)}</b>linhas válidas</div>
            <div className="contagem" style={{ background: '#fffbeb', color: '#92400e' }}><b className="titulo">{fmt(validacao.avisos)}</b>avisos</div>
            <div className="contagem" style={{ background: '#fef2f2', color: '#991b1b' }}><b className="titulo">{fmt(validacao.erros)}</b>erros (linhas que não serão gravadas)</div>
          </div>
          {validacao.ocorrencias.length > 0 && (
            <>
              <div className="rolagem alta" tabIndex={0}>
                <table>
                  <thead><tr><th scope="col">Tipo</th><th scope="col" className="num">Linha</th><th scope="col">Valor</th><th scope="col">Problema</th></tr></thead>
                  <tbody>
                    {validacao.ocorrencias.slice(0, OCORRENCIAS_VISIVEIS).map((o, i) => (
                      <tr key={i}>
                        <td><span className={`etiqueta ${o.tipo === 'erro' ? 'vermelho' : 'amarelo'}`}>{o.tipo === 'erro' ? 'Erro' : 'Aviso'}</span></td>
                        <td className="num">{o.linha === null ? '—' : fmt(o.linha)}</td>
                        <td className="mono">{o.valor}</td>
                        <td>{o.problema}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {validacao.ocorrencias.length > OCORRENCIAS_VISIVEIS && <span className="dica">Mostrando as primeiras {OCORRENCIAS_VISIVEIS}. Baixe a lista para ver as demais.</span>}
            </>
          )}
          {validacao.amostra.length > 0 && (
            <>
              <h3>Como será gravado</h3>
              <TabelaRegistros cadastro={cadastro} registros={validacao.amostra} />
            </>
          )}
          <p className="dica">
            {!versaoVigente ? '' : cadastro === 'realizado' ? 'Os meses que estão no arquivo substituem os já importados; os outros meses ficam. ' : `Esta carga substitui a versão ${versaoVigente} inteira, não só as linhas do arquivo. `}
            A carga fica no histórico e pode ser desfeita enquanto o orçamento não estiver congelado.
          </p>
          <div className="entre">
            <button type="button" className="botao" disabled={ocupado} onClick={() => { setValidacao(undefined); setErro(undefined) }}>Voltar ao mapeamento</button>
            <div className="acoes">
              {validacao.ocorrencias.length > 0 && <button type="button" className="botao" onClick={() => baixarOcorrencias(validacao.ocorrencias, cadastro)}>Baixar erros e avisos</button>}
              <button type="button" className="botao p" disabled={ocupado || validacao.validas === 0} onClick={confirmar}>{ocupado ? 'Importando…' : `Importar ${fmt(validacao.validas)} linhas`}</button>
            </div>
          </div>
        </>
      )}

      {gravado && (
        <>
          <p className="aviso ok" role="status">{fmt(gravado.gravadas)} linhas gravadas na versão {gravado.versao}.</p>
          <div><button type="button" className="botao" onClick={recomecar}>Importar outro arquivo</button></div>
        </>
      )}
    </section>
  )
}

function baixarOcorrencias(ocorrencias: Ocorrencia[], cadastro: Cadastro) {
  // O apóstrofo impede o Excel de executar como fórmula um texto vindo do arquivo.
  const cel = (v: string | number | null) => `"${String(v ?? '').replace(/^[=+\-@\t\r]/, "'$&").replace(/"/g, '""')}"`
  const linhas = [['Tipo', 'Linha', 'Valor', 'Problema'], ...ocorrencias.map((o) => [o.tipo, o.linha, o.valor, o.problema])]
  const url = URL.createObjectURL(new Blob(['\uFEFF' + linhas.map((l) => l.map(cel).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = `cubo-erros-${cadastro}.csv`
  a.click()
  URL.revokeObjectURL(url)
}
