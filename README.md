# Cubo Analytics

Sistema de orçamento empresarial (SaaS). Este repositório tem o protótipo funcional do MVP do módulo de Orçamento.

## O que já funciona

- Conta por e-mail e senha, com uma organização por usuário e dados separados por organização.
- **Abertura de projeto**: entidade, CNPJ (numérico e alfanumérico), CNAE, endereço pelo CEP, data-base e ano orçado. Ao salvar, grava os 120 meses do IPCA (Banco Central, série 433).
- **Importação** de Excel (.xlsx) e CSV: plano de contas, centros de custo e unidades de negócio. Reconhece as colunas, valida, mostra os erros e só então grava. Cada carga é uma versão da estrutura e pode ser desfeita.
- **Saldos por centro de custo**: importação do movimento mensal por conta e centro, conferido com o balancete do plano de contas.
- **Estrutura societária** (projetos de grupo): empresas, investidoras, organograma e participação efetiva por todos os caminhos.
- **Elaboração**: matriz por centro de custo, em reais com centavos. O gestor marca as contas que usa e preenche os 12 meses na tela ou por planilha. O ciclo começa em branco ou, se houver saldos do ano anterior, com o realizado corrigido pelo IPCA.
- **Folha**: o gestor informa a quantidade de pessoas por cargo e mês; o RH/DP informa salários, benefícios, encargos e dissídio, e o custo entra na matriz do centro de custo. Salário por cargo só aparece para administrador, controladoria e RH/DP.
- **Usuários e avisos**: convites por perfil, e e-mail aos gestores com o prazo e a lista dos seus centros de custo. O gestor vê só os próprios centros.
- **Aprovações**: submissão, devolução com comentário, aprovação e congelamento da versão, com histórico.
- **Orçado x realizado** de custos e despesas: importação mês a mês, comparação por conta, linha gerencial, centro de custo e unidade de negócio, e justificativa dos desvios.

## Stack

Next.js (App Router) e TypeScript na Vercel, região São Paulo (`gru1`); PostgreSQL e login no Supabase.

| Pasta | Conteúdo |
| --- | --- |
| `src/lib/dominio` | Regras do projeto, CNPJ, IPCA e valores em reais |
| `src/lib/importacao` | Leitura de arquivos, mapeamento de colunas, validação e modelos |
| `src/app`, `src/componentes` | Telas e rotas |
| `supabase/migrations` | Tabelas, segurança por linha (RLS) e funções de gravação |
| `src/dados` | Lista de subclasses da CNAE do IBGE (`npm run cnae` atualiza) |

Convenções: valores são gravados cheios, em reais, com saldo devedor positivo e credor negativo. O navegador e a API só leem as tabelas; toda gravação passa por funções do banco que conferem o perfil do usuário.

## Colocar no ar

1. No [Supabase](https://supabase.com/dashboard), crie um projeto na região **South America (São Paulo)**.
2. Em **SQL Editor**, execute os arquivos de `supabase/migrations`, em ordem.
3. Na [Vercel](https://vercel.com/new), importe este repositório e preencha as variáveis de `.env.example`.
4. No Supabase, em **Authentication > URL Configuration**, informe o endereço da Vercel em *Site URL* e acrescente `https://SEU-ENDERECO/auth/confirmar` em *Redirect URLs*.
5. Para os e-mails, use um servidor SMTP: os mesmos dados vão em **Authentication > Emails > SMTP Settings** no Supabase (confirmação de conta) e nas variáveis `SMTP_*` e `EMAIL_REMETENTE` na Vercel (avisos aos gestores). O envio padrão do Supabase só atende a equipe do projeto. Mantenha ligada a confirmação de e-mail, porque é ela que garante que o convite vai para a pessoa certa.

## Desenvolver

```bash
npm install
cp .env.example .env.local   # preencha com os dados do Supabase
npm run dev
npm test                     # regras de domínio e importação
npm run tipos                # verificação de tipos
```
