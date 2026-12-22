import 'server-only'
import { headers } from 'next/headers'
import nodemailer from 'nodemailer'
import { obterCiclo, obterProjeto, versaoOriginal } from './consultas'
import { formatarData } from './dominio/projeto'
import { exigirSessao } from './supabase/servidor'

const SIMULTANEOS = 3

function configuracao() {
  const { SMTP_HOST: host, SMTP_PORTA: porta = '587', SMTP_USUARIO: user, SMTP_SENHA: pass, EMAIL_REMETENTE: de } = process.env
  return host && user && pass && de ? { host, port: Number(porta), auth: { user, pass }, de } : null
}

export const emailConfigurado = () => configuracao() !== null

type Mensagem = { chave: number; para: string; assunto: string; texto: string }

/** Envia uma mensagem por pessoa e devolve as chaves das que falharam. */
export async function enviarEmails(mensagens: Mensagem[]): Promise<Set<number>> {
  const cfg = configuracao()
  const falhas = new Set<number>()
  if (!cfg) return new Set(mensagens.map((m) => m.chave))
  const { de, ...smtp } = cfg
  const transporte = nodemailer.createTransport({ ...smtp, secure: smtp.port === 465, requireTLS: smtp.port !== 465, pool: true, maxConnections: SIMULTANEOS, connectionTimeout: 10_000 })
  try {
    await Promise.all(mensagens.map(async (m) => {
      try {
        await transporte.sendMail({ from: { name: 'Cubo Analytics', address: de }, to: { name: '', address: m.para }, subject: m.assunto, text: m.texto })
      } catch (e) {
        console.error('Falha ao enviar aviso:', e instanceof Error ? e.message : e)
        falhas.add(m.chave)
      }
    }))
  } finally {
    transporte.close()
  }
  return falhas
}

type Dados = { organizacao: string; projeto: string; ano: number; prazo: string; endereco: string }

export async function ciclosParaAviso(projeto: string, versao: string): Promise<Dados | { erro: string }> {
  const { podeEditar, tenant } = await exigirSessao()
  if (!podeEditar) return { erro: 'Seu perfil não permite avisar os gestores.' }
  if (!emailConfigurado()) return { erro: 'O envio de e-mails ainda não foi configurado.' }
  const p = await obterProjeto(projeto)
  const ciclo = versaoOriginal(p).id === versao ? await obterCiclo(versao) : null
  if (!ciclo) return { erro: 'O ciclo ainda não foi aberto.' }
  const producao = process.env.VERCEL_PROJECT_PRODUCTION_URL
  const endereco = producao ? `https://${producao}` : ((await headers()).get('origin') ?? '')
  return { organizacao: tenant.nome, projeto: p.nome, ano: p.ano_orcamento, prazo: formatarData(ciclo.prazo), endereco }
}

export function textoDoAviso(d: Dados, centros: string[]): { assunto: string; texto: string } {
  return {
    assunto: `Orçamento ${d.ano} de ${d.projeto}: preencha até ${d.prazo}`,
    texto: `Olá,

A matriz orçamentária de ${d.ano} de ${d.projeto} está aberta. O prazo para preencher e submeter é ${d.prazo}.

${centros.length === 1 ? 'Seu centro de custo' : 'Seus centros de custo'}:
${centros.map((c) => `- ${c}`).join('\n')}

1. Acesse ${d.endereco} e entre com este e-mail. No primeiro acesso, escolha "Criar uma conta".
2. Marque as contas que o centro de custo usa e preencha os valores de cada mês, na tela ou por planilha.
3. Informe a quantidade de pessoas por cargo, se houver.
4. Submeta para revisão.

Mensagem enviada por ${d.organizacao} pelo Cubo Analytics. Se não é com você, avise quem cuida do orçamento.
`,
  }
}
