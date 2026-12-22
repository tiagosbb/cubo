-- Elaboração do orçamento por centro de custo e aprovação.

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
  evento text not null check (evento in ('proposta', 'valores', 'justificativa', 'submeter', 'devolver', 'aprovar', 'congelar', 'reabrir')),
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

-- Bloqueia o centro de custo para alteração e devolve a linha, se o usuário puder preenchê-lo:
-- controladoria, gestor ou suplente.
create function private.exigir_centro(p_versao uuid, p_centro text) returns public.orcamento_centros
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

-- Permissões ------------------------------------------------------------------

do $$
declare t text; f text;
begin
  foreach t in array array['ciclos', 'orcamento_centros', 'orcamento_linhas', 'orcamento_historico']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy leitura_do_tenant on public.%I for select to authenticated using (tenant_id = (select private.meu_tenant()))', t);
  end loop;
  foreach f in array array['abrir_ciclo(uuid, date, numeric)', 'salvar_orcamento(uuid, text, jsonb)', 'submeter_centro(uuid, text)',
    'revisar_centro(uuid, text, boolean, text)', 'congelar_versao(uuid, boolean, text)', 'resumo_orcamento(uuid)']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

revoke execute on all functions in schema private from public;
