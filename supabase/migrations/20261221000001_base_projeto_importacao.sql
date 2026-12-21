-- Base do Cubo Analytics: clientes (tenants), projetos orçamentários, IPCA e importação de estruturas.
--
-- Regra geral de segurança: toda tabela tem tenant_id e RLS. Usuários só têm SELECT nas tabelas;
-- qualquer gravação passa pelas funções deste arquivo, que conferem o perfil do usuário.

create schema if not exists private;
grant usage on schema private to authenticated;

-- Clientes e usuários ---------------------------------------------------------

create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(trim(nome)) between 2 and 200),
  criado_em timestamptz not null default now()
);

create table public.membros (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  -- No protótipo, cada usuário pertence a um único cliente.
  usuario_id uuid not null unique references auth.users (id) on delete cascade,
  email text not null,
  perfil text not null check (perfil in ('administrador', 'controladoria', 'gestor', 'aprovador', 'consulta', 'auditor')),
  criado_em timestamptz not null default now(),
  primary key (tenant_id, usuario_id)
);

create function private.meu_tenant() returns uuid
language sql stable security definer set search_path = '' as $$
  select tenant_id from public.membros where usuario_id = (select auth.uid())
$$;

-- Devolve o tenant do usuário, ou interrompe se ele não puder editar a estrutura.
create function private.exigir_edicao() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_tenant uuid;
begin
  select tenant_id into v_tenant from public.membros
   where usuario_id = (select auth.uid()) and perfil in ('administrador', 'controladoria');
  if v_tenant is null then
    raise exception 'Seu perfil não permite alterar a estrutura do projeto.' using errcode = 'P0001';
  end if;
  return v_tenant;
end $$;

-- Projetos --------------------------------------------------------------------

create table public.projetos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  tipo_entidade text not null check (tipo_entidade in ('empresa', 'grupo')),
  nome text not null check (length(trim(nome)) between 2 and 200),
  cnpj text check (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  tipo_demonstracao text not null check (tipo_demonstracao in ('individual', 'consolidada', 'combinada')),
  moeda_apresentacao text not null default 'BRL' check (moeda_apresentacao = 'BRL'),
  unidade_monetaria text not null check (unidade_monetaria in ('unidades', 'milhares', 'milhoes')),
  data_base date not null,
  inicio_exercicio smallint not null default 1 check (inicio_exercicio between 1 and 12),
  ano_orcamento smallint not null check (ano_orcamento between 2000 and 2100),
  cep text check (cep ~ '^[0-9]{8}$'),
  logradouro text,
  numero text,
  complemento text,
  cidade text,
  uf text check (uf ~ '^[A-Z]{2}$'),
  pais text not null default 'Brasil',
  criado_por uuid references auth.users (id) on delete set null,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (id, tenant_id),
  check (tipo_entidade = 'grupo' or tipo_demonstracao = 'individual'),
  check (tipo_entidade = 'grupo' or cnpj is not null)
);
create index on public.projetos (tenant_id);

create table public.projeto_cnaes (
  projeto_id uuid not null,
  tenant_id uuid not null,
  codigo text not null check (codigo ~ '^[0-9]{7}$'),
  descricao text not null,
  principal boolean not null default false,
  primary key (projeto_id, codigo),
  foreign key (projeto_id, tenant_id) references public.projetos (id, tenant_id) on delete cascade
);
create unique index projeto_cnaes_uma_principal on public.projeto_cnaes (projeto_id) where principal;

create table public.versoes (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null,
  tenant_id uuid not null,
  tipo text not null check (tipo in ('realizado', 'original', 'revisao', 'forecast', 'simulacao')),
  nome text not null,
  ano smallint not null,
  status text not null default 'rascunho'
    check (status in ('rascunho', 'em_elaboracao', 'em_aprovacao', 'aprovada', 'congelada')),
  criado_em timestamptz not null default now(),
  foreign key (projeto_id, tenant_id) references public.projetos (id, tenant_id) on delete cascade
);
create index on public.versoes (projeto_id);
create unique index versoes_um_original on public.versoes (projeto_id) where tipo = 'original';

-- IPCA: cada busca é uma carga nova; as anteriores ficam como histórico ---------

create table public.ipca_cargas (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null,
  tenant_id uuid not null,
  data_base date not null,
  buscado_em timestamptz not null default clock_timestamp(),
  buscado_por_email text not null,
  unique (id, tenant_id),
  foreign key (projeto_id, tenant_id) references public.projetos (id, tenant_id) on delete cascade
);
create index on public.ipca_cargas (projeto_id, buscado_em desc);

create table public.ipca_valores (
  carga_id uuid not null,
  tenant_id uuid not null,
  mes date not null check (extract(day from mes) = 1),
  variacao numeric(8, 4) not null, -- % no mês, como publicado
  primary key (carga_id, mes),
  foreign key (carga_id, tenant_id) references public.ipca_cargas (id, tenant_id) on delete cascade
);

-- Importação ------------------------------------------------------------------
-- Cada carga confirmada é uma versão da estrutura. A vigente é a de maior versão não desfeita.

create table public.importacoes (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null,
  tenant_id uuid not null,
  cadastro text not null check (cadastro in ('contas', 'centros', 'unidades')),
  versao integer not null,
  arquivo text not null,
  aba text not null,
  total_linhas integer not null,
  linhas_validas integer not null check (linhas_validas > 0),
  avisos integer not null,
  erros integer not null,
  ocorrencias jsonb not null default '[]',
  status text not null default 'confirmada' check (status in ('confirmada', 'desfeita')),
  criado_por_email text not null,
  criado_em timestamptz not null default now(),
  desfeita_por_email text,
  desfeita_em timestamptz,
  unique (id, tenant_id),
  unique (projeto_id, cadastro, versao),
  foreign key (projeto_id, tenant_id) references public.projetos (id, tenant_id) on delete cascade
);

create table public.mapeamentos (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  cadastro text not null check (cadastro in ('contas', 'centros', 'unidades')),
  colunas jsonb not null, -- campo do sistema -> cabeçalho da coluna no arquivo
  atualizado_em timestamptz not null default now(),
  primary key (tenant_id, cadastro)
);

create table public.contas (
  importacao_id uuid not null,
  tenant_id uuid not null,
  codigo text not null,
  descricao text not null,
  conta_superior text,
  nivel smallint not null,
  analitica boolean not null,
  natureza text check (natureza in ('devedora', 'credora')),
  grupo text check (grupo in ('ativo', 'passivo', 'pl', 'receita', 'custo', 'despesa')),
  linha_gerencial text,
  -- Valores cheios em reais; saldo devedor positivo, credor negativo.
  saldo_corrente numeric(18, 2),
  saldo_comparativo numeric(18, 2),
  primary key (importacao_id, codigo),
  foreign key (importacao_id, conta_superior) references public.contas (importacao_id, codigo)
    deferrable initially deferred,
  foreign key (importacao_id, tenant_id) references public.importacoes (id, tenant_id) on delete cascade
);

create table public.centros_custo (
  importacao_id uuid not null,
  tenant_id uuid not null,
  codigo text not null,
  finalidade text not null,
  papel_rateio text check (papel_rateio in ('recebe', 'rateado', 'ambos')),
  gestor text,
  suplente text,
  centro_superior text,
  empresa text,
  tipo text check (tipo in ('produtivo', 'apoio', 'administrativo', 'comercial')),
  primary key (importacao_id, codigo),
  foreign key (importacao_id, centro_superior) references public.centros_custo (importacao_id, codigo)
    deferrable initially deferred,
  foreign key (importacao_id, tenant_id) references public.importacoes (id, tenant_id) on delete cascade
);

create table public.unidades_negocio (
  importacao_id uuid not null,
  tenant_id uuid not null,
  codigo text not null,
  nome text not null,
  ccs_diretos text[] not null default '{}',
  ccs_rateados text[] not null default '{}',
  criterio_rateio text check (criterio_rateio in ('percentual_fixo', 'headcount', 'area', 'horas', 'receita', 'consumo')),
  responsavel text,
  segmento text,
  primary key (importacao_id, codigo),
  foreign key (importacao_id, tenant_id) references public.importacoes (id, tenant_id) on delete cascade
);

-- Funções de gravação ------------------------------------------------------------

create function public.criar_tenant(p_nome text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_email text;
begin
  select email into v_email from auth.users where id = (select auth.uid());
  if v_email is null then
    raise exception 'Entre no sistema para continuar.' using errcode = 'P0001';
  end if;
  if private.meu_tenant() is not null then
    raise exception 'Seu usuário já pertence a uma organização.' using errcode = 'P0001';
  end if;
  insert into public.tenants (nome) values (trim(p_nome)) returning id into v_id;
  insert into public.membros (tenant_id, usuario_id, email, perfil)
  values (v_id, (select auth.uid()), v_email, 'administrador');
  return v_id;
end $$;

create function public.salvar_projeto(p_id uuid, p_dados jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := private.exigir_edicao();
  v_id uuid := p_id;
  d record;
begin
  select * into d from jsonb_to_record(p_dados) as x(
    tipo_entidade text, nome text, cnpj text, tipo_demonstracao text, unidade_monetaria text,
    data_base date, inicio_exercicio smallint, ano_orcamento smallint, cep text, logradouro text,
    numero text, complemento text, cidade text, uf text, pais text, cnaes jsonb);

  if v_id is null then
    insert into public.projetos (tenant_id, tipo_entidade, nome, cnpj, tipo_demonstracao, unidade_monetaria,
      data_base, inicio_exercicio, ano_orcamento, cep, logradouro, numero, complemento, cidade, uf, pais, criado_por)
    values (v_tenant, d.tipo_entidade, trim(d.nome), d.cnpj, d.tipo_demonstracao, d.unidade_monetaria,
      d.data_base, d.inicio_exercicio, d.ano_orcamento, d.cep, d.logradouro, d.numero, d.complemento,
      d.cidade, d.uf, coalesce(d.pais, 'Brasil'), (select auth.uid()))
    returning id into v_id;
    insert into public.versoes (projeto_id, tenant_id, tipo, nome, ano)
    values (v_id, v_tenant, 'original', 'Orçamento original', d.ano_orcamento);
  else
    if exists (select 1 from public.versoes where projeto_id = v_id and tenant_id = v_tenant and status = 'congelada') then
      raise exception 'O projeto tem uma versão congelada e não pode mais ser alterado.' using errcode = 'P0001';
    end if;
    update public.projetos set
      tipo_entidade = d.tipo_entidade, nome = trim(d.nome), cnpj = d.cnpj,
      tipo_demonstracao = d.tipo_demonstracao, unidade_monetaria = d.unidade_monetaria,
      data_base = d.data_base, inicio_exercicio = d.inicio_exercicio, ano_orcamento = d.ano_orcamento,
      cep = d.cep, logradouro = d.logradouro, numero = d.numero, complemento = d.complemento,
      cidade = d.cidade, uf = d.uf, pais = coalesce(d.pais, 'Brasil'), atualizado_em = now()
    where id = v_id and tenant_id = v_tenant;
    if not found then
      raise exception 'Projeto não encontrado.' using errcode = 'P0001';
    end if;
    update public.versoes set ano = d.ano_orcamento where projeto_id = v_id and tipo = 'original';
  end if;

  delete from public.projeto_cnaes where projeto_id = v_id;
  insert into public.projeto_cnaes (projeto_id, tenant_id, codigo, descricao, principal)
  select v_id, v_tenant, c.codigo, c.descricao, coalesce(c.principal, false)
    from jsonb_to_recordset(coalesce(d.cnaes, '[]')) as c(codigo text, descricao text, principal boolean);
  return v_id;
end $$;

create function public.gravar_ipca(p_projeto uuid, p_data_base date, p_valores jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid := private.exigir_edicao(); v_carga uuid;
begin
  if not exists (select 1 from public.projetos where id = p_projeto and tenant_id = v_tenant and data_base = p_data_base) then
    raise exception 'A data-base do projeto mudou durante a busca do IPCA. Busque novamente.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_valores) = 0 then
    raise exception 'O Banco Central não devolveu nenhum mês do IPCA.' using errcode = 'P0001';
  end if;
  insert into public.ipca_cargas (projeto_id, tenant_id, data_base, buscado_por_email)
  values (p_projeto, v_tenant, p_data_base, (select email from public.membros where usuario_id = (select auth.uid())))
  returning id into v_carga;
  insert into public.ipca_valores (carga_id, tenant_id, mes, variacao)
  select v_carga, v_tenant, v.mes, v.variacao
    from jsonb_to_recordset(p_valores) as v(mes date, variacao numeric);
  return v_carga;
end $$;

create function private.exigir_estrutura_aberta(p_projeto uuid, p_tenant uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- O bloqueio da linha também serializa cargas simultâneas do mesmo projeto.
  perform 1 from public.projetos where id = p_projeto and tenant_id = p_tenant for update;
  if not found then
    raise exception 'Projeto não encontrado.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.versoes where projeto_id = p_projeto and status = 'congelada') then
    raise exception 'O projeto tem uma versão congelada: a estrutura não pode mais mudar.' using errcode = 'P0001';
  end if;
end $$;

create function public.confirmar_importacao(
  p_projeto uuid, p_cadastro text, p_carga jsonb, p_linhas jsonb, p_mapeamento jsonb default null
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := private.exigir_edicao();
  v_id uuid;
  v_versao integer;
begin
  perform private.exigir_estrutura_aberta(p_projeto, v_tenant);
  select coalesce(max(versao), 0) + 1 into v_versao
    from public.importacoes where projeto_id = p_projeto and cadastro = p_cadastro;

  insert into public.importacoes (projeto_id, tenant_id, cadastro, versao, arquivo, aba, total_linhas,
    linhas_validas, avisos, erros, ocorrencias, criado_por_email)
  values (p_projeto, v_tenant, p_cadastro, v_versao, p_carga ->> 'arquivo', p_carga ->> 'aba',
    (p_carga ->> 'total_linhas')::integer, jsonb_array_length(p_linhas), (p_carga ->> 'avisos')::integer,
    (p_carga ->> 'erros')::integer, coalesce(p_carga -> 'ocorrencias', '[]'),
    (select email from public.membros where usuario_id = (select auth.uid())))
  returning id into v_id;

  if p_cadastro = 'contas' then
    insert into public.contas
    select v_id, v_tenant, l.codigo, l.descricao, l.conta_superior, l.nivel, l.analitica, l.natureza, l.grupo,
           l.linha_gerencial, l.saldo_corrente, l.saldo_comparativo
      from jsonb_to_recordset(p_linhas) as l(codigo text, descricao text, conta_superior text, nivel smallint,
        analitica boolean, natureza text, grupo text, linha_gerencial text,
        saldo_corrente numeric, saldo_comparativo numeric);
  elsif p_cadastro = 'centros' then
    insert into public.centros_custo
    select v_id, v_tenant, l.codigo, l.finalidade, l.papel_rateio, l.gestor, l.suplente, l.centro_superior,
           l.empresa, l.tipo
      from jsonb_to_recordset(p_linhas) as l(codigo text, finalidade text, papel_rateio text, gestor text,
        suplente text, centro_superior text, empresa text, tipo text);
  else
    insert into public.unidades_negocio
    select v_id, v_tenant, l.codigo, l.nome, coalesce(l.ccs_diretos, '{}'), coalesce(l.ccs_rateados, '{}'),
           l.criterio_rateio, l.responsavel, l.segmento
      from jsonb_to_recordset(p_linhas) as l(codigo text, nome text, ccs_diretos text[], ccs_rateados text[],
        criterio_rateio text, responsavel text, segmento text);
  end if;

  if p_mapeamento is not null then
    insert into public.mapeamentos (tenant_id, cadastro, colunas) values (v_tenant, p_cadastro, p_mapeamento)
    on conflict (tenant_id, cadastro) do update set colunas = excluded.colunas, atualizado_em = now();
  end if;
  return v_versao;
end $$;

create function public.desfazer_importacao(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid := private.exigir_edicao(); v_imp public.importacoes;
begin
  select * into v_imp from public.importacoes where id = p_id and tenant_id = v_tenant;
  if not found then
    raise exception 'Carga não encontrada.' using errcode = 'P0001';
  end if;
  perform private.exigir_estrutura_aberta(v_imp.projeto_id, v_tenant);
  if p_id is distinct from (
    select id from public.importacoes
     where projeto_id = v_imp.projeto_id and cadastro = v_imp.cadastro and status = 'confirmada'
     order by versao desc limit 1
  ) then
    raise exception 'Só a carga vigente pode ser desfeita.' using errcode = 'P0001';
  end if;
  update public.importacoes set status = 'desfeita', desfeita_em = now(),
    desfeita_por_email = (select email from public.membros where usuario_id = (select auth.uid()))
  where id = p_id;
end $$;

-- Permissões ------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['tenants', 'membros', 'projetos', 'projeto_cnaes', 'versoes', 'ipca_cargas',
    'ipca_valores', 'importacoes', 'mapeamentos', 'contas', 'centros_custo', 'unidades_negocio']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy leitura_do_tenant on public.%I for select to authenticated using (%I = (select private.meu_tenant()))',
      t, case when t = 'tenants' then 'id' else 'tenant_id' end);
  end loop;
end $$;

revoke execute on all functions in schema private from public;
grant execute on function private.meu_tenant() to authenticated;

revoke execute on function public.criar_tenant(text), public.salvar_projeto(uuid, jsonb),
  public.gravar_ipca(uuid, date, jsonb), public.confirmar_importacao(uuid, text, jsonb, jsonb, jsonb),
  public.desfazer_importacao(uuid) from public, anon;
grant execute on function public.criar_tenant(text), public.salvar_projeto(uuid, jsonb),
  public.gravar_ipca(uuid, date, jsonb), public.confirmar_importacao(uuid, text, jsonb, jsonb, jsonb),
  public.desfazer_importacao(uuid) to authenticated;
