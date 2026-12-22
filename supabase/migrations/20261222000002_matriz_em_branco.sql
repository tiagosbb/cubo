-- O ciclo pode abrir sem histórico: cada centro de custo começa com a matriz em branco, e o gestor
-- marca as contas que usa. O realizado corrigido pelo IPCA passa a ser opcional.

alter table public.ciclos
  alter column ipca drop not null,
  alter column ipca_ate drop not null,
  alter column saldos_id drop not null, -- nulo: sem histórico
  drop constraint ciclos_meses_realizados_check,
  add constraint ciclos_meses_realizados_check check (meses_realizados between 0 and 12);
alter table public.orcamento_historico drop constraint orcamento_historico_evento_check,
  add constraint orcamento_historico_evento_check check (evento in ('proposta', 'valores', 'justificativa', 'remover_conta', 'submeter',
    'devolver', 'aprovar', 'congelar', 'reabrir', 'justificar_desvio', 'aceitar_desvio', 'devolver_desvio'));

-- Igual à versão anterior, com p_historico. Sem histórico, não há proposta nem IPCA.
drop function public.abrir_ciclo(uuid, date, numeric);
create function public.abrir_ciclo(p_projeto uuid, p_prazo date, p_limite numeric, p_historico boolean default true) returns void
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
  if v_contas is null or v_centros is null then
    raise exception 'Importe o plano de contas e os centros de custo antes de abrir o ciclo.' using errcode = 'P0001';
  end if;

  if not p_historico then
    v_saldos := null;
  elsif v_saldos is null then
    raise exception 'Para partir do realizado, importe antes os saldos por centro de custo.' using errcode = 'P0001';
  end if;

  select make_date(ano_orcamento, inicio_exercicio, 1) into v_inicio from public.projetos where id = p_projeto;
  v_base := v_inicio - interval '12 months';

  if p_historico then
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
  end if;

  insert into public.ciclos as c (versao_id, tenant_id, inicio, prazo, limite_variacao, ipca, ipca_ate, meses_realizados,
    saldos_id, contas_id, centros_id, calculado_por_email)
  values (v_versao.id, v_tenant, v_inicio, p_prazo, p_limite, (v_fator - 1) * 100, v_ate, coalesce(v_meses, 0),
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
  values (v_versao.id, v_tenant, 'proposta', jsonb_build_object('ipca', round((v_fator - 1) * 100, 2), 'ipca_ate', v_ate, 'meses_realizados', coalesce(v_meses, 0)),
    private.meu_email());
end $$;

-- Igual à versão anterior, com as contas desmarcadas em p_remover.
drop function public.salvar_orcamento(uuid, text, jsonb);
create function public.salvar_orcamento(p_versao uuid, p_centro text, p_linhas jsonb, p_remover text[] default '{}') returns void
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

  if exists (select 1 from public.orcamento_linhas where versao_id = p_versao and centro = p_centro and conta = any (p_remover) and (realizado <> 0 or proposta <> 0)) then
    raise exception 'Contas com realizado do ano anterior não saem da matriz. Deixe o valor zerado.' using errcode = 'P0001';
  end if;
  for v_antes in delete from public.orcamento_linhas where versao_id = p_versao and centro = p_centro and conta = any (p_remover) returning *
  loop
    insert into public.orcamento_historico (versao_id, tenant_id, centro, conta, evento, anterior, usuario_email)
    values (p_versao, v.tenant_id, p_centro, v_antes.conta, 'remover_conta', to_jsonb(v_antes.meses), v_email);
  end loop;
  update public.orcamento_centros set status = 'em_preenchimento' where versao_id = p_versao and centro = p_centro;
end $$;

-- Iguais às anteriores, mas sem histórico não há proposta com que comparar, e nada precisa de justificativa.
create or replace function public.submeter_centro(p_versao uuid, p_centro text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.orcamento_centros := private.exigir_centro(p_versao, p_centro); v_faltam integer;
begin
  if v.status not in ('nao_iniciado', 'em_preenchimento', 'devolvido') then
    raise exception 'O centro de custo já foi submetido.' using errcode = 'P0001';
  end if;
  select count(*) into v_faltam from public.orcamento_linhas l join public.ciclos c using (versao_id)
   where l.versao_id = p_versao and l.centro = p_centro and l.justificativa is null and c.saldos_id is not null
     and private.excede(l.orcado, l.proposta, c.limite_variacao);
  if v_faltam > 0 then
    raise exception 'Faltam justificativas em % conta(s) acima do limite.', v_faltam using errcode = 'P0001';
  end if;
  update public.orcamento_centros set status = 'submetido', submetido_em = now() where versao_id = p_versao and centro = p_centro;
  insert into public.orcamento_historico (versao_id, tenant_id, centro, evento, usuario_email)
  values (p_versao, v.tenant_id, p_centro, 'submeter', private.meu_email());
end $$;

create or replace function public.resumo_orcamento(p_versao uuid)
returns table (centro text, finalidade text, gestor text, suplente text, status text, submetido_em timestamptz,
  contas bigint, realizado text, proposta text, orcado text, sem_justificativa bigint)
language sql stable security definer set search_path = '' as $$
  select o.centro, o.finalidade, o.gestor, o.suplente, o.status, o.submetido_em, count(l.conta),
         coalesce(sum(l.realizado), 0)::text, coalesce(sum(l.proposta), 0)::text, coalesce(sum(l.orcado), 0)::text,
         count(*) filter (where l.justificativa is null and c.saldos_id is not null and private.excede(l.orcado, l.proposta, c.limite_variacao))
    from public.orcamento_centros o
    join public.ciclos c on c.versao_id = o.versao_id
    left join public.orcamento_linhas l on l.versao_id = o.versao_id and l.centro = o.centro
   where o.versao_id = p_versao and o.tenant_id = (select private.meu_tenant())
   group by o.centro, o.finalidade, o.gestor, o.suplente, o.status, o.submetido_em
   order by o.centro
$$;

revoke execute on function public.abrir_ciclo(uuid, date, numeric, boolean), public.salvar_orcamento(uuid, text, jsonb, text[]) from public, anon;
grant execute on function public.abrir_ciclo(uuid, date, numeric, boolean), public.salvar_orcamento(uuid, text, jsonb, text[]) to authenticated;
