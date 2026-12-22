export type Cadastro = 'contas' | 'centros' | 'unidades' | 'cargos' | 'saldos' | 'realizado'

/** Cadastros que formam a estrutura do projeto; o realizado chega depois, mês a mês. */
export const ESTRUTURA: Cadastro[] = ['contas', 'centros', 'unidades', 'cargos', 'saldos']

export type Campo = {
  chave: string
  rotulo: string
  obrigatorio?: boolean
  /** Códigos precisam de colunas de texto: no Excel, 1.10 numérico vira 1.1. */
  codigo?: boolean
  ajuda: string
  sinonimos: string[]
  exemplos: [string, string, string]
}

export type DefCadastro = { titulo: string; singular: string; plural: string; campos: Campo[] }

/** Sinônimos em minúsculas, sem acento nem pontuação (ver `normalizar`). */
export const CADASTROS: Record<Cadastro, DefCadastro> = {
  contas: {
    titulo: 'Plano de contas',
    singular: 'conta',
    plural: 'contas',
    campos: [
      { chave: 'codigo', rotulo: 'Conta', obrigatorio: true, codigo: true, ajuda: 'Código da conta contábil.',
        sinonimos: ['conta', 'conta contabil', 'codigo', 'codigo da conta', 'cod conta', 'codigo conta', 'cod', 'classificacao', 'classificacao contabil', 'nr conta', 'numero da conta'],
        exemplos: ['3', '3.1', '3.1.001'] },
      { chave: 'descricao', rotulo: 'Descrição', obrigatorio: true, ajuda: 'Nome da conta.',
        sinonimos: ['descricao', 'descricao da conta', 'desc conta', 'nome da conta', 'nome', 'denominacao', 'titulo', 'historico'],
        exemplos: ['Despesas', 'Despesas administrativas', 'Viagens e estadias'] },
      { chave: 'saldo_corrente', rotulo: 'Saldo do período corrente', ajuda: 'Saldo até a data-base. Aceita sinal, parênteses ou D/C.',
        sinonimos: ['saldo atual', 'saldo corrente', 'saldo do periodo corrente', 'saldo', 'saldo final', 'valor', 'saldo periodo atual'],
        exemplos: ['', '', '18.240,55'] },
      { chave: 'saldo_comparativo', rotulo: 'Saldo do período comparativo', ajuda: 'Saldo do mesmo período do ano anterior.',
        sinonimos: ['saldo anterior', 'saldo comparativo', 'saldo do periodo comparativo', 'saldo ano anterior', 'saldo periodo anterior'],
        exemplos: ['', '', '16.900,00'] },
      { chave: 'conta_superior', rotulo: 'Conta superior', codigo: true, ajuda: 'Se ficar vazia, é deduzida pelo código.',
        sinonimos: ['conta superior', 'conta pai', 'superior', 'conta sintetica', 'cta superior', 'conta totalizadora'],
        exemplos: ['', '3', '3.1'] },
      { chave: 'tipo', rotulo: 'Sintética/analítica', ajuda: 'S ou A. Se ficar vazia, é deduzida pela hierarquia.',
        sinonimos: ['tipo', 'tipo da conta', 'tipo conta', 'classe', 'classe da conta', 'sintetica analitica', 'analitica sintetica', 's a', 'a s'],
        exemplos: ['Sintética', 'Sintética', 'Analítica'] },
      { chave: 'natureza', rotulo: 'Natureza', ajuda: 'Devedora (D) ou credora (C).',
        sinonimos: ['natureza', 'natureza da conta', 'natureza saldo', 'd c', 'dc', 'condicao normal', 'cond normal'],
        exemplos: ['Devedora', 'Devedora', 'Devedora'] },
      { chave: 'grupo', rotulo: 'Grupo', ajuda: 'Ativo, Passivo, PL, Receita, Custo ou Despesa.',
        sinonimos: ['grupo', 'grupo da conta', 'grupo contabil', 'grupo de contas'],
        exemplos: ['Despesa', 'Despesa', 'Despesa'] },
      { chave: 'linha_gerencial', rotulo: 'Linha da DRE/Balanço gerencial', ajuda: 'Linha do relatório gerencial em que a conta aparece.',
        sinonimos: ['linha da dre', 'linha dre', 'linha gerencial', 'dre gerencial', 'linha da dre balanco gerencial', 'linha do balanco'],
        exemplos: ['', '', 'Despesas administrativas'] },
    ],
  },
  centros: {
    titulo: 'Centros de custo',
    singular: 'centro de custo',
    plural: 'centros de custo',
    campos: [
      { chave: 'codigo', rotulo: 'Código', obrigatorio: true, codigo: true, ajuda: 'Código do centro de custo.',
        sinonimos: ['codigo', 'centro de custo', 'c custo', 'cc', 'cod cc', 'codigo cc', 'codigo do centro de custo', 'centro custo', 'cod', 'cod centro de custo'],
        exemplos: ['4000', '4100', '4101'] },
      { chave: 'finalidade', rotulo: 'Finalidade', obrigatorio: true, ajuda: 'Nome ou finalidade do centro de custo.',
        sinonimos: ['finalidade', 'descricao', 'nome', 'denominacao', 'desc cc', 'descricao do centro de custo', 'descricao cc', 'nome do centro de custo'],
        exemplos: ['Diretoria administrativa', 'Tecnologia', 'Suporte de TI'] },
      { chave: 'papel_rateio', rotulo: 'Papel no rateio', ajuda: 'Recebe, Rateado ou Ambos.',
        sinonimos: ['papel no rateio', 'rateio', 'papel rateio', 'tipo de rateio'],
        exemplos: ['Recebe', 'Ambos', 'Rateado'] },
      { chave: 'gestor', rotulo: 'Gestor', ajuda: 'E-mail do gestor.',
        sinonimos: ['gestor', 'e mail do gestor', 'email do gestor', 'gestor do cc', 'responsavel', 'gerente', 'email gestor'],
        exemplos: ['ana@empresa.com.br', 'bruno@empresa.com.br', 'bruno@empresa.com.br'] },
      { chave: 'suplente', rotulo: 'Suplente do gestor', ajuda: 'E-mail do suplente.',
        sinonimos: ['suplente', 'suplente do gestor', 'gestor suplente', 'substituto'],
        exemplos: ['', 'carla@empresa.com.br', ''] },
      { chave: 'centro_superior', rotulo: 'CC superior', codigo: true, ajuda: 'Código do centro de custo acima na hierarquia.',
        sinonimos: ['cc superior', 'centro de custo superior', 'centro superior', 'superior', 'cc pai', 'centro de custo pai'],
        exemplos: ['', '4000', '4100'] },
      { chave: 'empresa', rotulo: 'Empresa', ajuda: 'Empresa a que o centro de custo pertence.',
        sinonimos: ['empresa', 'filial', 'nome da empresa', 'entidade'],
        exemplos: ['Alfa Ltda', 'Alfa Ltda', 'Alfa Ltda'] },
      { chave: 'tipo', rotulo: 'Tipo', ajuda: 'Produtivo, Apoio, Administrativo ou Comercial.',
        sinonimos: ['tipo', 'tipo do cc', 'tipo cc', 'tipo do centro de custo', 'classificacao'],
        exemplos: ['Administrativo', 'Apoio', 'Apoio'] },
    ],
  },
  unidades: {
    titulo: 'Unidades de negócio',
    singular: 'unidade de negócio',
    plural: 'unidades de negócio',
    campos: [
      { chave: 'codigo', rotulo: 'Código', obrigatorio: true, codigo: true, ajuda: 'Código da unidade ou do segmento.',
        sinonimos: ['codigo', 'unidade de negocio', 'unidade', 'cod', 'cod unidade', 'codigo da unidade', 'segmento codigo'],
        exemplos: ['UN01', 'UN02', 'UN03'] },
      { chave: 'nome', rotulo: 'Nome', obrigatorio: true, ajuda: 'Nome da unidade.',
        sinonimos: ['nome', 'descricao', 'nome da unidade', 'denominacao', 'descricao da unidade'],
        exemplos: ['Varejo', 'Atacado', 'Serviços'] },
      { chave: 'ccs_diretos', rotulo: 'CCs diretos', codigo: true, ajuda: 'Códigos separados por ponto e vírgula. Cada CC direto pertence a uma só unidade.',
        sinonimos: ['ccs diretos', 'cc direto', 'centros de custo diretos', 'cc diretos', 'centros diretos'],
        exemplos: ['4101', '', ''] },
      { chave: 'ccs_rateados', rotulo: 'CCs rateados', codigo: true, ajuda: 'Códigos separados por ponto e vírgula.',
        sinonimos: ['ccs rateados', 'cc rateado', 'centros de custo rateados', 'cc rateados', 'centros rateados'],
        exemplos: ['4000; 4100', '4000; 4100', '4000'] },
      { chave: 'criterio_rateio', rotulo: 'Critério de rateio', ajuda: 'Percentual fixo, Headcount, m², Horas, Receita ou Consumo.',
        sinonimos: ['criterio de rateio', 'criterio', 'base de rateio', 'rateio', 'criterio rateio'],
        exemplos: ['Receita', 'Receita', 'Headcount'] },
      { chave: 'responsavel', rotulo: 'Responsável', ajuda: 'Responsável pela unidade.',
        sinonimos: ['responsavel', 'gestor', 'diretor', 'responsavel pela unidade'],
        exemplos: ['Daniela Reis', 'Eduardo Lima', ''] },
      { chave: 'segmento', rotulo: 'Segmento (CPC 22)', ajuda: 'Segmento operacional divulgado.',
        sinonimos: ['segmento', 'segmento cpc 22', 'segmento operacional', 'segmento ifrs 8'],
        exemplos: ['Comércio', 'Comércio', 'Serviços'] },
    ],
  },
  cargos: {
    titulo: 'Cargos',
    singular: 'cargo',
    plural: 'cargos',
    campos: [
      { chave: 'nome', rotulo: 'Cargo', obrigatorio: true, ajuda: 'Nome do cargo. Os salários não entram aqui: o RH/DP informa na tela da Folha.',
        sinonimos: ['cargo', 'nome', 'nome do cargo', 'descricao', 'descricao do cargo', 'funcao', 'titulo'],
        exemplos: ['Analista financeiro', 'Coordenador de TI', 'Gerente comercial'] },
      { chave: 'codigo', rotulo: 'Código', codigo: true, ajuda: 'Código do cargo na folha. Se ficar vazio, vale o nome.',
        sinonimos: ['codigo', 'cod', 'cod cargo', 'codigo do cargo', 'codigo cargo'],
        exemplos: ['101', '102', '103'] },
    ],
  },
  saldos: {
    titulo: 'Saldos por centro de custo',
    singular: 'saldo mensal',
    plural: 'saldos mensais',
    campos: [
      { chave: 'conta', rotulo: 'Conta', obrigatorio: true, codigo: true, ajuda: 'Código da conta analítica, como no plano de contas.',
        sinonimos: ['conta', 'conta contabil', 'codigo da conta', 'cod conta', 'codigo conta', 'nr conta', 'numero da conta', 'classificacao contabil'],
        exemplos: ['3.1.001', '3.1.001', '3.1.001'] },
      { chave: 'centro', rotulo: 'Centro de custo', obrigatorio: true, codigo: true, ajuda: 'Código do centro de custo, como no cadastro.',
        sinonimos: ['centro de custo', 'c custo', 'cc', 'cod cc', 'codigo cc', 'codigo do centro de custo', 'centro custo', 'cod centro de custo'],
        exemplos: ['4101', '4101', '4100'] },
      { chave: 'mes', rotulo: 'Mês', obrigatorio: true, ajuda: 'Mês e ano: 01/2026, jan/2026 ou uma data. Só 1 a 12 vale para o exercício da data-base.',
        sinonimos: ['mes', 'periodo', 'competencia', 'mes ano', 'data', 'mes de referencia', 'mes competencia', 'data de lancamento', 'data lancamento'],
        exemplos: ['01/2026', '02/2026', '01/2026'] },
      { chave: 'valor', rotulo: 'Valor', obrigatorio: true, ajuda: 'Movimento do mês, não o saldo acumulado. Aceita sinal, parênteses ou D/C.',
        sinonimos: ['valor', 'saldo', 'movimento', 'valor do mes', 'saldo do mes', 'movimento do mes', 'realizado', 'valor r', 'montante'],
        exemplos: ['1.520,00', '1.480,55', '310,00'] },
      { chave: 'empresa', rotulo: 'Empresa', ajuda: 'Empresa do lançamento.',
        sinonimos: ['empresa', 'filial', 'nome da empresa', 'entidade'],
        exemplos: ['Alfa Ltda', 'Alfa Ltda', 'Alfa Ltda'] },
      { chave: 'unidade', rotulo: 'Unidade de negócio', codigo: true, ajuda: 'Código da unidade de negócio, como no cadastro.',
        sinonimos: ['unidade de negocio', 'unidade', 'cod unidade', 'codigo da unidade'],
        exemplos: ['', '', ''] },
    ],
  },
  realizado: {
    titulo: 'Realizado do ano orçado',
    singular: 'valor realizado',
    plural: 'valores realizados',
    campos: [
      { chave: 'conta', rotulo: 'Conta', obrigatorio: true, codigo: true, ajuda: 'Código da conta analítica, como no plano de contas.',
        sinonimos: ['conta', 'conta contabil', 'codigo da conta', 'cod conta', 'codigo conta', 'nr conta', 'numero da conta', 'classificacao contabil'],
        exemplos: ['3.1.001', '3.1.001', '3.1.001'] },
      { chave: 'centro', rotulo: 'Centro de custo', obrigatorio: true, codigo: true, ajuda: 'Código do centro de custo, como no cadastro.',
        sinonimos: ['centro de custo', 'c custo', 'cc', 'cod cc', 'codigo cc', 'codigo do centro de custo', 'centro custo', 'cod centro de custo'],
        exemplos: ['4101', '4101', '4100'] },
      { chave: 'mes', rotulo: 'Mês', obrigatorio: true, ajuda: 'Mês e ano: 01/2027, jan/2027 ou uma data. Só 1 a 12 vale para o exercício orçado.',
        sinonimos: ['mes', 'periodo', 'competencia', 'mes ano', 'data', 'mes de referencia', 'mes competencia', 'data de lancamento', 'data lancamento'],
        exemplos: ['01/2027', '02/2027', '01/2027'] },
      { chave: 'valor', rotulo: 'Valor', obrigatorio: true, ajuda: 'Movimento do mês, não o saldo acumulado. Aceita sinal, parênteses ou D/C.',
        sinonimos: ['valor', 'saldo', 'movimento', 'valor do mes', 'saldo do mes', 'movimento do mes', 'realizado', 'valor r', 'montante'],
        exemplos: ['1.520,00', '1.480,55', '310,00'] },
      { chave: 'empresa', rotulo: 'Empresa', ajuda: 'Empresa do lançamento.',
        sinonimos: ['empresa', 'filial', 'nome da empresa', 'entidade'],
        exemplos: ['Alfa Ltda', 'Alfa Ltda', 'Alfa Ltda'] },
      { chave: 'unidade', rotulo: 'Unidade de negócio', codigo: true, ajuda: 'Código da unidade de negócio, como no cadastro.',
        sinonimos: ['unidade de negocio', 'unidade', 'cod unidade', 'codigo da unidade'],
        exemplos: ['', '', ''] },
    ],
  },
}

/** Os saldos têm uma linha por conta, centro e mês, e por isso aceitam arquivos mais longos. */
export const limiteLinhas = (c: Cadastro) => (c === 'saldos' || c === 'realizado' ? 60_000 : 20_000)

export function ehCadastro(v: string): v is Cadastro {
  return Object.hasOwn(CADASTROS, v)
}

export function normalizar(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}
