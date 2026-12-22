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

-- =============================================================================
-- Elaboração do orçamento por centro de custo, aprovação e orçado x realizado.

-- Ciclo ---------------------------------------------------------------------------
-- Premissas usadas na proposta inicial de uma versão. Ficam gravadas para o cálculo ser reproduzível.

alter table public.versoes add constraint versoes_id_tenant unique (id, tenant_id);

create table public.ciclos (
  versao_id uuid primary key,
  tenant_id uuid not null,
  inicio date not null, -- primeiro mês do exercício orçado
  prazo date not null,
  limite_variacao numeric(5, 2) not null check (limite_variacao between 0 and 100), -- % acima da proposta sem justificativa
  ipca numeric(9, 6) not null, -- % acumulado em 12 meses
  ipca_ate date not null, -- último mês do acumulado
  meses_realizados smallint not null check (meses_realizados between 1 and 12),
  saldos_id uuid not null,
  contas_id uuid not null,
  centros_id uuid not null,
  calculado_em timestamptz not null default now(),
  calculado_por_email text not null,
  foreign key (versao_id, tenant_id) references public.versoes (id, tenant_id) on delete cascade
);

create table public.orcamento_centros (
  versao_id uuid not null,
  centro text not null,
  tenant_id uuid not null,
  finalidade text not null,
  gestor text,
  suplente text,
  status text not null default 'nao_iniciado'
    check (status in ('nao_iniciado', 'em_preenchimento', 'submetido', 'devolvido', 'aprovado')),
  submetido_em timestamptz,
  primary key (versao_id, centro),
  unique (versao_id, centro, tenant_id),
  foreign key (versao_id, tenant_id) references public.versoes (id, tenant_id) on delete cascade
);

-- Valores cheios em reais, devedor positivo. Os vetores têm os 12 meses do exercício, em ordem.
create table public.orcamento_linhas (
  versao_id uuid not null,
  centro text not null,
  conta text not null,
  tenant_id uuid not null,
  descricao text not null,
  realizado_meses numeric(18, 2)[] not null default array_fill(0::numeric, array[12]) check (cardinality(realizado_meses) = 12),
  realizado numeric(18, 2) not null default 0, -- 12 meses; os que faltam entram pela média
  proposta numeric(18, 2) not null default 0,
  meses numeric(18, 2)[] not null check (cardinality(meses) = 12 and array_position(meses, null) is null and array_position(meses, 'NaN') is null),
  orcado numeric(18, 2) not null generated always as
    (meses[1] + meses[2] + meses[3] + meses[4] + meses[5] + meses[6] + meses[7] + meses[8] + meses[9] + meses[10] + meses[11] + meses[12]) stored,
  justificativa text check (length(justificativa) <= 2000),
  primary key (versao_id, centro, conta),
  foreign key (versao_id, centro, tenant_id) references public.orcamento_centros (versao_id, centro, tenant_id) on delete cascade
);

-- Trilha: mudanças de status (conta nula) e de valores. Só recebe inclusões.
create table public.orcamento_historico (
  id bigint generated always as identity primary key,
  versao_id uuid not null,
  tenant_id uuid not null,
  centro text, -- nulo em eventos da versão inteira
  conta text,
  evento text not null check (evento in ('proposta', 'valores', 'justificativa', 'submeter', 'devolver', 'aprovar', 'congelar', 'reabrir',
    'justificar_desvio', 'aceitar_desvio', 'devolver_desvio')),
  anterior jsonb,
  novo jsonb,
  comentario text check (length(comentario) <= 2000),
  usuario_email text not null,
  criado_em timestamptz not null default now(),
  foreign key (versao_id, tenant_id) references public.versoes (id, tenant_id) on delete cascade
);
create index on public.orcamento_historico (versao_id, centro, id desc);

-- Apoio ---------------------------------------------------------------------------

create function private.carga_vigente(p_projeto uuid, p_cadastro text) returns uuid
language sql stable security definer set search_path = '' as $$
  select id from public.importacoes
   where projeto_id = p_projeto and cadastro = p_cadastro and status = 'confirmada' order by versao desc limit 1
$$;

create function private.meu_email() returns text
language sql stable security definer set search_path = '' as $$
  select email from public.membros where usuario_id = (select auth.uid())
$$;

-- Divide em 12 parcelas iguais; a diferença de centavos fica no último mês.
create function private.distribuir(p_valor numeric) returns numeric[]
language sql immutable set search_path = '' as $$
  select array_fill(trunc(p_valor / 12, 2), array[11]) || (p_valor - trunc(p_valor / 12, 2) * 11)
$$;

-- Regra única de quando a linha precisa de justificativa.
create function private.excede(p_orcado numeric, p_proposta numeric, p_limite numeric) returns boolean
language sql immutable set search_path = '' as $$
  select p_orcado > p_proposta + round(abs(p_proposta) * p_limite / 100, 2)
$$;

-- Bloqueia o centro de custo para alteração e devolve a linha, se o usuário responder por ele:
-- controladoria, gestor ou suplente.
create function private.exigir_responsavel(p_versao uuid, p_centro text) returns public.orcamento_centros
language plpgsql security definer set search_path = '' as $$
declare v public.orcamento_centros; v_membro public.membros;
begin
  select * into v_membro from public.membros where usuario_id = (select auth.uid());
  -- O bloqueio na versão impede congelar durante uma gravação.
  perform 1 from public.versoes where id = p_versao and tenant_id = v_membro.tenant_id for share;
  select * into v from public.orcamento_centros
   where versao_id = p_versao and centro = p_centro and tenant_id = v_membro.tenant_id for update;
  if not found then
    raise exception 'Centro de custo não encontrado neste ciclo.' using errcode = 'P0001';
  end if;
  if v_membro.perfil not in ('administrador', 'controladoria')
     and lower(v_membro.email) not in (coalesce(lower(v.gestor), ''), coalesce(lower(v.suplente), '')) then
    raise exception 'Só o gestor, o suplente ou a controladoria podem alterar este centro de custo.' using errcode = 'P0001';
  end if;
  return v;
end $$;

-- O mesmo, para mudar valores do orçamento.
create function private.exigir_centro(p_versao uuid, p_centro text) returns public.orcamento_centros
language plpgsql security definer set search_path = '' as $$
declare v public.orcamento_centros := private.exigir_responsavel(p_versao, p_centro);
begin
  if (select status from public.versoes where id = p_versao) <> 'em_elaboracao' then
    raise exception 'A versão não está em elaboração.' using errcode = 'P0001';
  end if;
  return v;
end $$;

-- Abre o ciclo ou refaz a proposta ----------------------------------------------------
-- Ao refazer, os centros ainda não iniciados recebem a proposta nova; nos demais, só a referência
-- muda e os valores digitados ficam.

create function public.abrir_ciclo(p_projeto uuid, p_prazo date, p_limite numeric) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := private.exigir_edicao();
  v_versao public.versoes;
  v_contas uuid := private.carga_vigente(p_projeto, 'contas');
  v_centros uuid := private.carga_vigente(p_projeto, 'centros');
  v_saldos uuid := private.carga_vigente(p_projeto, 'saldos');
  v_inicio date;
  v_base date;
  v_meses integer;
  v_carga_ipca uuid;
  v_ate date;
  v_qtd integer;
  v_fator numeric;
begin
  perform private.exigir_estrutura_aberta(p_projeto, v_tenant);
  select * into v_versao from public.versoes where projeto_id = p_projeto and tipo = 'original' for update;
  if v_versao.status not in ('rascunho', 'em_elaboracao') then
    raise exception 'A versão não está mais em elaboração.' using errcode = 'P0001';
  end if;
  if v_contas is null or v_centros is null or v_saldos is null then
    raise exception 'Importe o plano de contas, os centros de custo e os saldos por centro de custo antes de abrir o ciclo.' using errcode = 'P0001';
  end if;

  select make_date(ano_orcamento, inicio_exercicio, 1) into v_inicio from public.projetos where id = p_projeto;
  v_base := v_inicio - interval '12 months';
  select count(distinct mes) into v_meses from public.saldos_cc
   where importacao_id = v_saldos and mes >= v_base and mes < v_inicio;
  if v_meses = 0 then
    raise exception 'Os saldos importados não têm nenhum mês do exercício anterior ao orçado.' using errcode = 'P0001';
  end if;

  select i.id into v_carga_ipca from public.ipca_cargas i join public.projetos p on p.id = i.projeto_id and p.data_base = i.data_base
   where i.projeto_id = p_projeto order by i.buscado_em desc limit 1;
  select max(mes) into v_ate from public.ipca_valores where carga_id = v_carga_ipca and mes < v_inicio;
  select count(*), exp(sum(ln(1 + variacao / 100))) into v_qtd, v_fator from public.ipca_valores
   where carga_id = v_carga_ipca and mes > v_ate - interval '12 months' and mes <= v_ate;
  if v_qtd <> 12 then
    raise exception 'Faltam meses do IPCA. Busque o IPCA de novo na abertura do projeto.' using errcode = 'P0001';
  end if;

  insert into public.ciclos as c (versao_id, tenant_id, inicio, prazo, limite_variacao, ipca, ipca_ate, meses_realizados,
    saldos_id, contas_id, centros_id, calculado_por_email)
  values (v_versao.id, v_tenant, v_inicio, p_prazo, p_limite, (v_fator - 1) * 100, v_ate, v_meses,
    v_saldos, v_contas, v_centros, private.meu_email())
  on conflict (versao_id) do update set inicio = excluded.inicio, prazo = excluded.prazo, limite_variacao = excluded.limite_variacao,
    ipca = excluded.ipca, ipca_ate = excluded.ipca_ate, meses_realizados = excluded.meses_realizados, saldos_id = excluded.saldos_id,
    contas_id = excluded.contas_id, centros_id = excluded.centros_id, calculado_em = now(), calculado_por_email = excluded.calculado_por_email;
  update public.versoes set status = 'em_elaboracao' where id = v_versao.id;

  delete from public.orcamento_centros where versao_id = v_versao.id and status = 'nao_iniciado';
  insert into public.orcamento_centros as o (versao_id, centro, tenant_id, finalidade, gestor, suplente)
  select v_versao.id, codigo, v_tenant, finalidade, gestor, suplente from public.centros_custo where importacao_id = v_centros
  on conflict (versao_id, centro) do update set finalidade = excluded.finalidade, gestor = excluded.gestor, suplente = excluded.suplente;

  update public.orcamento_linhas set realizado = 0, proposta = 0, realizado_meses = default where versao_id = v_versao.id;
  insert into public.orcamento_linhas as l (versao_id, centro, conta, tenant_id, descricao, realizado_meses, realizado, proposta, meses)
  select v_versao.id, b.centro, b.conta, v_tenant, b.descricao, b.por_mes, b.realizado, round(b.realizado * v_fator, 2),
         private.distribuir(round(b.realizado * v_fator, 2))
    from (
      select x.centro, x.conta, x.descricao, array_agg(x.valor order by x.i) as por_mes, round(sum(x.valor) * 12 / v_meses, 2) as realizado
        from (
          select k.centro, k.conta, k.descricao, i, coalesce(sum(s.valor), 0) as valor
            from (
              select distinct s.centro, s.conta, c.descricao
                from public.saldos_cc s
                join public.contas c on c.importacao_id = v_contas and c.codigo = s.conta
                 and c.analitica and coalesce(c.grupo, 'despesa') in ('custo', 'despesa')
                join public.orcamento_centros o on o.versao_id = v_versao.id and o.centro = s.centro
               where s.importacao_id = v_saldos and s.mes >= v_base and s.mes < v_inicio
            ) k
            cross join generate_series(0, 11) i
            left join public.saldos_cc s on s.importacao_id = v_saldos and s.centro = k.centro and s.conta = k.conta
             and s.mes = (v_base + make_interval(months => i))::date
           group by k.centro, k.conta, k.descricao, i
        ) x
       group by x.centro, x.conta, x.descricao
    ) b
  on conflict (versao_id, centro, conta) do update set descricao = excluded.descricao, realizado_meses = excluded.realizado_meses,
    realizado = excluded.realizado, proposta = excluded.proposta;

  insert into public.orcamento_historico (versao_id, tenant_id, evento, novo, usuario_email)
  values (v_versao.id, v_tenant, 'proposta', jsonb_build_object('ipca', round((v_fator - 1) * 100, 2), 'ipca_ate', v_ate, 'meses_realizados', v_meses),
    private.meu_email());
end $$;

-- Preenchimento ---------------------------------------------------------------------
-- p_linhas: [{conta, meses: [12 valores], justificativa}], só as linhas alteradas.

create function public.salvar_orcamento(p_versao uuid, p_centro text, p_linhas jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.orcamento_centros := private.exigir_centro(p_versao, p_centro);
  v_contas uuid;
  v_email text := private.meu_email();
  l record;
  v_antes public.orcamento_linhas;
  v_descricao text;
begin
  if v.status not in ('nao_iniciado', 'em_preenchimento', 'devolvido') then
    raise exception 'O centro de custo já foi submetido. Para alterar, a controladoria precisa devolvê-lo.' using errcode = 'P0001';
  end if;
  select contas_id into v_contas from public.ciclos where versao_id = p_versao;

  for l in
    select x.conta, x.meses, nullif(trim(x.justificativa), '') as justificativa
      from jsonb_to_recordset(p_linhas) as x(conta text, meses numeric[], justificativa text)
  loop
    select * into v_antes from public.orcamento_linhas where versao_id = p_versao and centro = p_centro and conta = l.conta;
    if found then
      update public.orcamento_linhas set meses = l.meses, justificativa = l.justificativa
       where versao_id = p_versao and centro = p_centro and conta = l.conta;
    else
      select descricao into v_descricao from public.contas
       where importacao_id = v_contas and codigo = l.conta and analitica and coalesce(grupo, 'despesa') in ('custo', 'despesa');
      if not found then
        raise exception 'A conta % não é uma conta analítica de custo ou despesa.', l.conta using errcode = 'P0001';
      end if;
      insert into public.orcamento_linhas (versao_id, centro, conta, tenant_id, descricao, meses, justificativa)
      values (p_versao, p_centro, l.conta, v.tenant_id, v_descricao, l.meses, l.justificativa);
    end if;
    if v_antes.meses is distinct from l.meses::numeric(18, 2)[] then
      insert into public.orcamento_historico (versao_id, tenant_id, centro, conta, evento, anterior, novo, usuario_email)
      values (p_versao, v.tenant_id, p_centro, l.conta, 'valores', to_jsonb(v_antes.meses), to_jsonb(l.meses), v_email);
    end if;
    if v_antes.justificativa is distinct from l.justificativa then
      insert into public.orcamento_historico (versao_id, tenant_id, centro, conta, evento, anterior, novo, usuario_email)
      values (p_versao, v.tenant_id, p_centro, l.conta, 'justificativa', to_jsonb(v_antes.justificativa), to_jsonb(l.justificativa), v_email);
    end if;
  end loop;
  update public.orcamento_centros set status = 'em_preenchimento' where versao_id = p_versao and centro = p_centro;
end $$;

-- Workflow --------------------------------------------------------------------------

create function public.submeter_centro(p_versao uuid, p_centro text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.orcamento_centros := private.exigir_centro(p_versao, p_centro); v_faltam integer;
begin
  if v.status not in ('nao_iniciado', 'em_preenchimento', 'devolvido') then
    raise exception 'O centro de custo já foi submetido.' using errcode = 'P0001';
  end if;
  select count(*) into v_faltam from public.orcamento_linhas l join public.ciclos c using (versao_id)
   where l.versao_id = p_versao and l.centro = p_centro and l.justificativa is null
     and private.excede(l.orcado, l.proposta, c.limite_variacao);
  if v_faltam > 0 then
    raise exception 'Faltam justificativas em % conta(s) acima do limite.', v_faltam using errcode = 'P0001';
  end if;
  update public.orcamento_centros set status = 'submetido', submetido_em = now() where versao_id = p_versao and centro = p_centro;
  insert into public.orcamento_historico (versao_id, tenant_id, centro, evento, usuario_email)
  values (p_versao, v.tenant_id, p_centro, 'submeter', private.meu_email());
end $$;

create function public.revisar_centro(p_versao uuid, p_centro text, p_aprovar boolean, p_comentario text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid := private.exigir_edicao(); v_status text; v_comentario text := nullif(trim(p_comentario), '');
begin
  perform 1 from public.versoes where id = p_versao and tenant_id = v_tenant and status = 'em_elaboracao' for share;
  if not found then
    raise exception 'A versão não está em elaboração.' using errcode = 'P0001';
  end if;
  select status into v_status from public.orcamento_centros where versao_id = p_versao and centro = p_centro for update;
  if v_status is distinct from 'submetido' and (p_aprovar or v_status is distinct from 'aprovado') then
    raise exception 'O centro de custo não está aguardando revisão.' using errcode = 'P0001';
  end if;
  if not p_aprovar and v_comentario is null then
    raise exception 'Escreva um comentário para devolver.' using errcode = 'P0001';
  end if;
  update public.orcamento_centros set status = case when p_aprovar then 'aprovado' else 'devolvido' end
   where versao_id = p_versao and centro = p_centro;
  insert into public.orcamento_historico (versao_id, tenant_id, centro, evento, comentario, usuario_email)
  values (p_versao, v_tenant, p_centro, case when p_aprovar then 'aprovar' else 'devolver' end, v_comentario, private.meu_email());
end $$;

-- A aprovação da diretoria congela a versão, que vira a referência do orçado x realizado.
create function public.congelar_versao(p_versao uuid, p_congelar boolean, p_comentario text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_membro public.membros; v_versao public.versoes; v_comentario text := nullif(trim(p_comentario), ''); v_faltam integer;
begin
  select * into v_membro from public.membros where usuario_id = (select auth.uid());
  select * into v_versao from public.versoes where id = p_versao and tenant_id = v_membro.tenant_id for update;
  if not found then
    raise exception 'Versão não encontrada.' using errcode = 'P0001';
  end if;
  if v_membro.perfil <> 'administrador' and not (p_congelar and v_membro.perfil = 'aprovador') then
    raise exception 'Seu perfil não permite aprovar ou reabrir a versão.' using errcode = 'P0001';
  end if;
  if v_versao.status <> (case when p_congelar then 'em_elaboracao' else 'congelada' end) then
    raise exception 'A versão mudou de situação. Recarregue a página.' using errcode = 'P0001';
  end if;
  if p_congelar then
    select count(*) into v_faltam from public.orcamento_centros where versao_id = p_versao and status <> 'aprovado';
    if v_faltam > 0 then
      raise exception 'Ainda há % centro(s) de custo sem aprovação.', v_faltam using errcode = 'P0001';
    end if;
  elsif v_comentario is null then
    raise exception 'Escreva o motivo da reabertura.' using errcode = 'P0001';
  end if;
  update public.versoes set status = case when p_congelar then 'congelada' else 'em_elaboracao' end where id = p_versao;
  insert into public.orcamento_historico (versao_id, tenant_id, evento, comentario, usuario_email)
  values (p_versao, v_membro.tenant_id, case when p_congelar then 'congelar' else 'reabrir' end, v_comentario, v_membro.email);
end $$;

-- Totais por centro de custo, em texto para não perder centavos no caminho.
create function public.resumo_orcamento(p_versao uuid)
returns table (centro text, finalidade text, gestor text, suplente text, status text, submetido_em timestamptz,
  contas bigint, realizado text, proposta text, orcado text, sem_justificativa bigint)
language sql stable security definer set search_path = '' as $$
  select o.centro, o.finalidade, o.gestor, o.suplente, o.status, o.submetido_em, count(l.conta),
         coalesce(sum(l.realizado), 0)::text, coalesce(sum(l.proposta), 0)::text, coalesce(sum(l.orcado), 0)::text,
         count(*) filter (where l.justificativa is null and private.excede(l.orcado, l.proposta, c.limite_variacao))
    from public.orcamento_centros o
    join public.ciclos c on c.versao_id = o.versao_id
    left join public.orcamento_linhas l on l.versao_id = o.versao_id and l.centro = o.centro
   where o.versao_id = p_versao and o.tenant_id = (select private.meu_tenant())
   group by o.centro, o.finalidade, o.gestor, o.suplente, o.status, o.submetido_em
   order by o.centro
$$;

-- Realizado e desvios ------------------------------------------------------------------
-- O realizado usa a tabela de saldos por centro de custo, com os meses do exercício orçado.

alter table public.importacoes drop constraint importacoes_cadastro_check,
  add constraint importacoes_cadastro_check check (cadastro in ('contas', 'centros', 'unidades', 'saldos', 'realizado'));
alter table public.mapeamentos drop constraint mapeamentos_cadastro_check,
  add constraint mapeamentos_cadastro_check check (cadastro in ('contas', 'centros', 'unidades', 'saldos', 'realizado'));

create table public.desvios (
  versao_id uuid not null,
  centro text not null,
  conta text not null,
  mes date not null check (extract(day from mes) = 1),
  tenant_id uuid not null,
  justificativa text not null check (length(justificativa) between 1 and 2000),
  status text not null default 'enviada' check (status in ('enviada', 'aceita', 'devolvida')),
  comentario text check (length(comentario) <= 2000),
  primary key (versao_id, centro, conta, mes),
  foreign key (versao_id, centro, tenant_id) references public.orcamento_centros (versao_id, centro, tenant_id) on delete cascade
);

-- O bloqueio da linha serializa cargas simultâneas do mesmo projeto.
create function private.travar_projeto(p_projeto uuid, p_tenant uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.projetos where id = p_projeto and tenant_id = p_tenant for update;
  if not found then
    raise exception 'Projeto não encontrado.' using errcode = 'P0001';
  end if;
end $$;

-- Igual à versão anterior, com os saldos e o realizado. O realizado também entra com a versão congelada.
create or replace function public.confirmar_importacao(
  p_projeto uuid, p_cadastro text, p_carga jsonb, p_linhas jsonb, p_mapeamento jsonb default null
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_tenant uuid := private.exigir_edicao();
  v_id uuid;
  v_versao integer;
  v_anterior uuid;
begin
  if p_cadastro = 'realizado' then
    perform private.travar_projeto(p_projeto, v_tenant);
    v_anterior := private.carga_vigente(p_projeto, 'realizado');
  else
    perform private.exigir_estrutura_aberta(p_projeto, v_tenant);
  end if;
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
  elsif p_cadastro in ('saldos', 'realizado') then
    insert into public.saldos_cc
    select v_id, v_tenant, l.linha, l.conta, l.centro, l.mes, l.empresa, l.unidade, l.valor
      from jsonb_to_recordset(p_linhas) as l(linha integer, conta text, centro text, mes date, empresa text,
        unidade text, valor numeric);
    -- O realizado chega mês a mês: os meses que não estão no arquivo vêm da carga anterior.
    insert into public.saldos_cc
    select v_id, v_tenant, (select max(linha) from public.saldos_cc where importacao_id = v_id) + row_number() over (order by a.linha),
           a.conta, a.centro, a.mes, a.empresa, a.unidade, a.valor
      from public.saldos_cc a
     where a.importacao_id = v_anterior
       and a.mes not in (select mes from public.saldos_cc where importacao_id = v_id);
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

-- Igual à versão anterior, com a mesma exceção para o realizado.
create or replace function public.desfazer_importacao(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid := private.exigir_edicao(); v_imp public.importacoes;
begin
  select * into v_imp from public.importacoes where id = p_id and tenant_id = v_tenant;
  if not found then
    raise exception 'Carga não encontrada.' using errcode = 'P0001';
  end if;
  if v_imp.cadastro = 'realizado' then
    perform private.travar_projeto(v_imp.projeto_id, v_tenant);
  else
    perform private.exigir_estrutura_aberta(v_imp.projeto_id, v_tenant);
  end if;
  if p_id is distinct from private.carga_vigente(v_imp.projeto_id, v_imp.cadastro) then
    raise exception 'Só a carga vigente pode ser desfeita.' using errcode = 'P0001';
  end if;
  update public.importacoes set status = 'desfeita', desfeita_em = now(), desfeita_por_email = private.meu_email() where id = p_id;
end $$;

-- Orçado e realizado por conta e centro, no mês e no acumulado do exercício. Só custos e despesas,
-- que são as contas orçadas. Devolve vazio para outra organização.
create function private.comparar(p_versao uuid, p_mes date)
returns table (centro text, conta text, descricao text, linha text, orcado_mes numeric, realizado_mes numeric, orcado_ano numeric, realizado_ano numeric)
language sql stable security definer set search_path = '' as $$
  with ciclo as (
    select c.*, private.carga_vigente(v.projeto_id, 'realizado') as realizado_id,
           (extract(year from age(p_mes, c.inicio)) * 12 + extract(month from age(p_mes, c.inicio)))::integer + 1 as n
      from public.ciclos c join public.versoes v on v.id = c.versao_id
     where c.versao_id = p_versao and c.tenant_id = (select private.meu_tenant())
       and p_mes >= c.inicio and p_mes < c.inicio + interval '12 months'
  ), valores as (
    select l.centro, l.conta, l.meses[c.n] as om, 0::numeric as rm, (select sum(x) from unnest(l.meses[1:c.n]) x) as oa, 0::numeric as ra
      from ciclo c join public.orcamento_linhas l on l.versao_id = c.versao_id
    union all
    select s.centro, s.conta, 0, case when s.mes = p_mes then s.valor else 0 end, 0, s.valor
      from ciclo c join public.saldos_cc s on s.importacao_id = c.realizado_id and s.mes between c.inicio and p_mes
  )
  select v.centro, v.conta, k.descricao, k.linha_gerencial, sum(v.om), sum(v.rm), sum(v.oa), sum(v.ra)
    from valores v cross join ciclo c
    join public.contas k on k.importacao_id = c.contas_id and k.codigo = v.conta
     and k.analitica and coalesce(k.grupo, 'despesa') in ('custo', 'despesa')
   group by v.centro, v.conta, k.descricao, k.linha_gerencial
$$;

create function public.meses_realizados(p_projeto uuid) returns setof date
language sql stable security definer set search_path = '' as $$
  select distinct mes from public.saldos_cc
   where importacao_id = private.carga_vigente(p_projeto, 'realizado') and tenant_id = (select private.meu_tenant()) order by 1
$$;

-- p_visao: conta, linha, centro ou unidade. A unidade vem do centro de custo direto; os demais ficam sem unidade.
create function public.orcado_realizado(p_versao uuid, p_mes date, p_visao text, p_centro text default null)
returns table (chave text, nome text, orcado_mes text, realizado_mes text, orcado_ano text, realizado_ano text)
language sql stable security definer set search_path = '' as $$
  select x.chave, max(x.nome), sum(x.orcado_mes)::text, sum(x.realizado_mes)::text, sum(x.orcado_ano)::text, sum(x.realizado_ano)::text
    from (
      select case p_visao when 'conta' then c.conta when 'linha' then coalesce(c.linha, '') when 'centro' then c.centro else coalesce(u.codigo, '') end as chave,
             case p_visao when 'conta' then c.descricao when 'linha' then c.linha when 'centro' then o.finalidade else u.nome end as nome,
             c.orcado_mes, c.realizado_mes, c.orcado_ano, c.realizado_ano
        from private.comparar(p_versao, p_mes) c
        left join public.orcamento_centros o on o.versao_id = p_versao and o.centro = c.centro
        left join public.unidades_negocio u on p_visao = 'unidade' and c.centro = any (u.ccs_diretos)
         and u.importacao_id = private.carga_vigente((select projeto_id from public.versoes where id = p_versao), 'unidades')
       where p_centro is null or c.centro = p_centro
    ) x
   group by x.chave
   having sum(abs(x.orcado_ano)) + sum(abs(x.realizado_ano)) <> 0
   order by x.chave = '', x.chave
$$;

-- Contas que gastaram no mês mais que o orçado, além do limite do ciclo, das maiores para as menores.
create function public.listar_desvios(p_versao uuid, p_mes date)
returns table (centro text, finalidade text, gestor text, suplente text, conta text, descricao text, orcado text, realizado text,
  justificativa text, status text, comentario text)
language sql stable security definer set search_path = '' as $$
  select c.centro, o.finalidade, o.gestor, o.suplente, c.conta, c.descricao, c.orcado_mes::text, c.realizado_mes::text,
         d.justificativa, coalesce(d.status, 'pendente'), d.comentario
    from private.comparar(p_versao, p_mes) c
    join public.ciclos k on k.versao_id = p_versao
    join public.orcamento_centros o on o.versao_id = p_versao and o.centro = c.centro
    left join public.desvios d on d.versao_id = p_versao and d.centro = c.centro and d.conta = c.conta and d.mes = p_mes
   where private.excede(c.realizado_mes, c.orcado_mes, k.limite_variacao)
   order by c.realizado_mes - c.orcado_mes desc, c.centro, c.conta
$$;

create function public.justificar_desvio(p_versao uuid, p_centro text, p_conta text, p_mes date, p_justificativa text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.orcamento_centros := private.exigir_responsavel(p_versao, p_centro); v_texto text := nullif(trim(p_justificativa), '');
begin
  if v_texto is null then
    raise exception 'Escreva a justificativa.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.listar_desvios(p_versao, p_mes) d where d.centro = p_centro and d.conta = p_conta and d.status <> 'aceita') then
    raise exception 'Este desvio não existe mais ou já foi aceito. Recarregue a página.' using errcode = 'P0001';
  end if;
  insert into public.desvios as d (versao_id, centro, conta, mes, tenant_id, justificativa)
  values (p_versao, p_centro, p_conta, p_mes, v.tenant_id, v_texto)
  on conflict (versao_id, centro, conta, mes) do update set justificativa = excluded.justificativa, status = 'enviada', comentario = null;
  insert into public.orcamento_historico (versao_id, tenant_id, centro, conta, evento, novo, comentario, usuario_email)
  values (p_versao, v.tenant_id, p_centro, p_conta, 'justificar_desvio', to_jsonb(p_mes), v_texto, private.meu_email());
end $$;

create function public.revisar_desvio(p_versao uuid, p_centro text, p_conta text, p_mes date, p_aceitar boolean, p_comentario text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid := private.exigir_edicao(); v_comentario text := nullif(trim(p_comentario), '');
begin
  if not p_aceitar and v_comentario is null then
    raise exception 'Escreva um comentário para devolver.' using errcode = 'P0001';
  end if;
  update public.desvios set status = case when p_aceitar then 'aceita' else 'devolvida' end, comentario = v_comentario
   where versao_id = p_versao and centro = p_centro and conta = p_conta and mes = p_mes and tenant_id = v_tenant and status = 'enviada';
  if not found then
    raise exception 'A justificativa não está aguardando revisão.' using errcode = 'P0001';
  end if;
  insert into public.orcamento_historico (versao_id, tenant_id, centro, conta, evento, novo, comentario, usuario_email)
  values (p_versao, v_tenant, p_centro, p_conta, case when p_aceitar then 'aceitar_desvio' else 'devolver_desvio' end, to_jsonb(p_mes), v_comentario,
    private.meu_email());
end $$;

-- Permissões ------------------------------------------------------------------

do $$
declare t text; f text;
begin
  foreach t in array array['ciclos', 'orcamento_centros', 'orcamento_linhas', 'orcamento_historico', 'desvios']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy leitura_do_tenant on public.%I for select to authenticated using (tenant_id = (select private.meu_tenant()))', t);
  end loop;
  foreach f in array array['abrir_ciclo(uuid, date, numeric)', 'salvar_orcamento(uuid, text, jsonb)', 'submeter_centro(uuid, text)',
    'revisar_centro(uuid, text, boolean, text)', 'congelar_versao(uuid, boolean, text)', 'resumo_orcamento(uuid)',
    'meses_realizados(uuid)', 'orcado_realizado(uuid, date, text, text)', 'listar_desvios(uuid, date)',
    'justificar_desvio(uuid, text, text, date, text)', 'revisar_desvio(uuid, text, text, date, boolean, text)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

revoke execute on all functions in schema private from public;
