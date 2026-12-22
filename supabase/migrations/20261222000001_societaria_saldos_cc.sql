-- Estrutura societária e importação de saldos por centro de custo.

-- Estrutura societária ----------------------------------------------------------
-- Cada empresa pode ter mais de uma investidora. A que não tem nenhuma é a controladora final
-- ou, na demonstração combinada, uma entidade sob controle comum.

create table public.empresas (
  id uuid primary key default gen_random_uuid(),
  projeto_id uuid not null,
  tenant_id uuid not null,
  nome text not null check (length(trim(nome)) between 2 and 200),
  cnpj text check (cnpj ~ '^[0-9A-Z]{12}[0-9]{2}$'),
  criado_em timestamptz not null default now(),
  unique (id, projeto_id, tenant_id),
  unique (projeto_id, cnpj),
  foreign key (projeto_id, tenant_id) references public.projetos (id, tenant_id) on delete cascade
);

create table public.participacoes (
  investida_id uuid not null,
  investidora_id uuid not null,
  projeto_id uuid not null,
  tenant_id uuid not null,
  capital_total numeric(7, 4) not null check (capital_total > 0 and capital_total <= 100), -- em %
  capital_votante numeric(7, 4) not null check (capital_votante >= 0 and capital_votante <= 100), -- em %
  relacao text not null check (relacao in ('controlada', 'coligada', 'controle_conjunto', 'controle_comum')),
  metodo text not null check (metodo in ('integral', 'equivalencia')),
  data_aquisicao date,
  primary key (investida_id, investidora_id),
  check (investida_id <> investidora_id),
  check (metodo = 'equivalencia' or relacao in ('controlada', 'controle_comum')),
  foreign key (investida_id, projeto_id, tenant_id) references public.empresas (id, projeto_id, tenant_id) on delete cascade,
  -- Sem cascade: uma investidora só pode sair depois de desfeitos os vínculos com as investidas.
  foreign key (investidora_id, projeto_id, tenant_id) references public.empresas (id, projeto_id, tenant_id)
    deferrable initially deferred
);
create index on public.participacoes (projeto_id);
create index on public.participacoes (investidora_id);

-- Grava a empresa e substitui os vínculos dela com as investidoras.
create function public.salvar_empresa(p_projeto uuid, p_id uuid, p_nome text, p_cnpj text, p_vinculos jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid := private.exigir_edicao(); v_id uuid := p_id;
begin
  perform private.exigir_estrutura_aberta(p_projeto, v_tenant);
  if (select tipo_entidade from public.projetos where id = p_projeto) <> 'grupo' then
    raise exception 'A estrutura societária só existe em projetos de grupo empresarial.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.empresas where projeto_id = p_projeto and cnpj = p_cnpj and id is distinct from p_id) then
    raise exception 'Já existe uma empresa com este CNPJ na estrutura.' using errcode = 'P0001';
  end if;

  if v_id is null then
    insert into public.empresas (projeto_id, tenant_id, nome, cnpj)
    values (p_projeto, v_tenant, trim(p_nome), p_cnpj) returning id into v_id;
  else
    update public.empresas set nome = trim(p_nome), cnpj = p_cnpj
     where id = v_id and projeto_id = p_projeto and tenant_id = v_tenant;
    if not found then
      raise exception 'Empresa não encontrada.' using errcode = 'P0001';
    end if;
  end if;

  delete from public.participacoes where investida_id = v_id;
  insert into public.participacoes (investida_id, investidora_id, projeto_id, tenant_id, capital_total, capital_votante,
    relacao, metodo, data_aquisicao)
  select v_id, l.investidora_id, p_projeto, v_tenant, l.capital_total, l.capital_votante, l.relacao, l.metodo, l.data_aquisicao
    from jsonb_to_recordset(p_vinculos) as l(investidora_id uuid, capital_total numeric, capital_votante numeric,
      relacao text, metodo text, data_aquisicao date);

  if (select sum(capital_total) > 100 or sum(capital_votante) > 100 from public.participacoes where investida_id = v_id) then
    raise exception 'As participações das investidoras somam mais de 100%%.' using errcode = 'P0001';
  end if;
  if exists (
    with recursive acima (id) as (
      select investidora_id from public.participacoes where investida_id = v_id
      union
      select p.investidora_id from public.participacoes p join acima a on p.investida_id = a.id
    )
    select 1 from acima where id = v_id
  ) then
    raise exception 'Participação circular: a investidora já é investida desta empresa, direta ou indiretamente.' using errcode = 'P0001';
  end if;
  return v_id;
end $$;

create function public.excluir_empresa(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid := private.exigir_edicao(); v_projeto uuid;
begin
  select projeto_id into v_projeto from public.empresas where id = p_id and tenant_id = v_tenant;
  if not found then
    raise exception 'Empresa não encontrada.' using errcode = 'P0001';
  end if;
  perform private.exigir_estrutura_aberta(v_projeto, v_tenant);
  if exists (select 1 from public.participacoes where investidora_id = p_id) then
    raise exception 'A empresa tem investidas. Remova antes os vínculos com elas.' using errcode = 'P0001';
  end if;
  delete from public.empresas where id = p_id;
end $$;

-- Saldos por centro de custo --------------------------------------------------------
-- Conta, centro e unidade são guardados pelo código, porque cada cadastro tem versões próprias.

create table public.saldos_cc (
  importacao_id uuid not null,
  tenant_id uuid not null,
  linha integer not null,
  conta text not null,
  centro text not null,
  mes date not null check (extract(day from mes) = 1),
  empresa text,
  unidade text,
  valor numeric(18, 2) not null, -- em reais; devedor positivo, credor negativo
  primary key (importacao_id, linha),
  foreign key (importacao_id, tenant_id) references public.importacoes (id, tenant_id) on delete cascade
);
create index on public.saldos_cc (importacao_id, centro, conta);

alter table public.importacoes drop constraint importacoes_cadastro_check,
  add constraint importacoes_cadastro_check check (cadastro in ('contas', 'centros', 'unidades', 'saldos'));
alter table public.mapeamentos drop constraint mapeamentos_cadastro_check,
  add constraint mapeamentos_cadastro_check check (cadastro in ('contas', 'centros', 'unidades', 'saldos'));

-- Igual à versão anterior, com o cadastro de saldos.
create or replace function public.confirmar_importacao(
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
  elsif p_cadastro = 'saldos' then
    insert into public.saldos_cc
    select v_id, v_tenant, l.linha, l.conta, l.centro, l.mes, l.empresa, l.unidade, l.valor
      from jsonb_to_recordset(p_linhas) as l(linha integer, conta text, centro text, mes date, empresa text,
        unidade text, valor numeric);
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

-- Códigos e totais da carga de saldos, sem trazer todas as linhas para a aplicação.
create function public.resumo_saldos(p_importacao uuid) returns table (centro text, contas bigint, meses bigint, total text)
language sql stable security invoker set search_path = '' as $$
  select centro, count(distinct conta), count(distinct mes), sum(valor)::text
    from public.saldos_cc where importacao_id = p_importacao group by centro order by centro
$$;

create function public.contas_com_saldo(p_importacao uuid) returns setof text
language sql stable security invoker set search_path = '' as $$
  select distinct conta from public.saldos_cc where importacao_id = p_importacao order by 1
$$;

-- Permissões ------------------------------------------------------------------

do $$
declare t text;
begin
  foreach t in array array['empresas', 'participacoes', 'saldos_cc']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy leitura_do_tenant on public.%I for select to authenticated using (tenant_id = (select private.meu_tenant()))', t);
  end loop;
end $$;

revoke execute on function public.salvar_empresa(uuid, uuid, text, text, jsonb), public.excluir_empresa(uuid),
  public.resumo_saldos(uuid), public.contas_com_saldo(uuid) from public, anon;
grant execute on function public.salvar_empresa(uuid, uuid, text, text, jsonb), public.excluir_empresa(uuid),
  public.resumo_saldos(uuid), public.contas_com_saldo(uuid) to authenticated;
