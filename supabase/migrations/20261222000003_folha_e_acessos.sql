-- Folha de pagamento por quadro de pessoal, acesso dos gestores e avisos por e-mail.

-- Quem vê o quê --------------------------------------------------------------------
-- Gestores veem só os próprios centros de custo. O RH/DP vê os quadros e a folha, e o orçamento só
-- dos centros por que responde. Os demais perfis veem todo o orçamento.

alter table public.membros drop constraint membros_perfil_check,
  add constraint membros_perfil_check check (perfil in ('administrador', 'controladoria', 'gestor', 'rh', 'aprovador', 'consulta', 'auditor'));

create function private.ve_tudo() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select perfil not in ('gestor', 'rh') from public.membros where usuario_id = (select auth.uid())), false)
$$;

create function private.ve_salarios() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select perfil in ('administrador', 'controladoria', 'rh') from public.membros where usuario_id = (select auth.uid())), false)
$$;

create function private.meu_centro(p_versao uuid, p_centro text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.orcamento_centros
     where versao_id = p_versao and centro = p_centro and tenant_id = private.meu_tenant()
       and lower(private.meu_email()) in (lower(gestor), lower(suplente)))
$$;

-- Tabelas ---------------------------------------------------------------------------

alter table public.importacoes drop constraint importacoes_cadastro_check,
  add constraint importacoes_cadastro_check check (cadastro in ('contas', 'centros', 'unidades', 'cargos', 'saldos', 'realizado'));
alter table public.mapeamentos drop constraint mapeamentos_cadastro_check,
  add constraint mapeamentos_cadastro_check check (cadastro in ('contas', 'centros', 'unidades', 'cargos', 'saldos', 'realizado'));
alter table public.orcamento_historico drop constraint orcamento_historico_evento_check,
  add constraint orcamento_historico_evento_check check (evento in ('proposta', 'valores', 'justificativa', 'remover_conta', 'quadro', 'folha',
    'submeter', 'devolver', 'aprovar', 'congelar', 'reabrir', 'justificar_desvio', 'aceitar_desvio', 'devolver_desvio'));

create table public.cargos (
  importacao_id uuid not null,
  tenant_id uuid not null,
  codigo text not null,
  nome text not null,
  primary key (importacao_id, codigo),
  foreign key (importacao_id, tenant_id) references public.importacoes (id, tenant_id) on delete cascade
);

-- Quantidade de pessoas por cargo em cada um dos 12 meses do exercício. Quem informa é o gestor.
create table public.quadro (
  versao_id uuid not null,
  centro text not null,
  cargo text not null,
  tenant_id uuid not null,
  nome text not null,
  quantidades integer[] not null check (cardinality(quantidades) = 12 and array_position(quantidades, null) is null
    and 0 <= all (quantidades) and 100000 >= all (quantidades)),
  primary key (versao_id, centro, cargo),
  foreign key (versao_id, centro, tenant_id) references public.orcamento_centros (versao_id, centro, tenant_id) on delete cascade
);

-- Salários e premissas: só RH/DP, controladoria e administrador leem.
create table public.folha_cargos (
  versao_id uuid not null,
  cargo text not null,
  tenant_id uuid not null,
  salario numeric(18, 2) not null check (salario >= 0),
  beneficios numeric(18, 2) not null default 0 check (beneficios >= 0), -- por pessoa e mês
  primary key (versao_id, cargo),
  foreign key (versao_id, tenant_id) references public.versoes (id, tenant_id) on delete cascade
);
create table public.folha_parametros (
  versao_id uuid primary key,
  tenant_id uuid not null,
  encargos numeric(5, 2) not null check (encargos between 0 and 200), -- % sobre salários, 13º e 1/3 de férias
  reajuste numeric(5, 2) not null check (reajuste between 0 and 100), -- % do dissídio
  mes_reajuste smallint not null check (mes_reajuste between 1 and 12), -- posição do mês no exercício
  conta_salarios text not null,
  conta_provisoes text not null, -- 13º e 1/3 de férias
  conta_encargos text not null,
  conta_beneficios text not null,
  foreign key (versao_id, tenant_id) references public.versoes (id, tenant_id) on delete cascade
);

alter table public.orcamento_centros
  add column folha_pendente boolean not null default false, -- o quadro mudou depois da última valorização
  add column folha_em timestamptz;
alter table public.orcamento_linhas add column folha boolean not null default false; -- calculada pela folha

create table public.convites (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  email text not null check (email = lower(email) and length(email) <= 320),
  perfil text not null check (perfil in ('administrador', 'controladoria', 'gestor', 'rh', 'aprovador', 'consulta', 'auditor')),
  criado_por_email text not null,
  criado_em timestamptz not null default now(),
  primary key (tenant_id, email)
);

create table public.avisos (
  id bigint generated always as identity primary key,
  versao_id uuid not null,
  tenant_id uuid not null,
  email text not null,
  enviado boolean, -- nulo enquanto o envio não termina
  criado_em timestamptz not null default now(),
  foreign key (versao_id, tenant_id) references public.versoes (id, tenant_id) on delete cascade
);
create index on public.avisos (tenant_id, criado_em);

-- Funções que mudam por causa da folha e do acesso --------------------------------------
-- Iguais às versões anteriores, com os cargos na importação, as linhas da folha protegidas e os
-- totais limitados aos centros que o usuário pode ver.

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
  elsif p_cadastro = 'cargos' then
    insert into public.cargos
    select v_id, v_tenant, l.codigo, l.nome from jsonb_to_recordset(p_linhas) as l(codigo text, nome text);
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

create or replace function public.salvar_orcamento(p_versao uuid, p_centro text, p_linhas jsonb, p_remover text[] default '{}') returns void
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
      if v_antes.folha then -- o gestor só comenta as linhas calculadas pela folha
        l.meses := v_antes.meses;
      end if;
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

  if exists (select 1 from public.orcamento_linhas where versao_id = p_versao and centro = p_centro and conta = any (p_remover)
      and (realizado <> 0 or proposta <> 0 or folha)) then
    raise exception 'Contas da folha ou com realizado do ano anterior não saem da matriz.' using errcode = 'P0001';
  end if;
  for v_antes in delete from public.orcamento_linhas where versao_id = p_versao and centro = p_centro and conta = any (p_remover) returning *
  loop
    insert into public.orcamento_historico (versao_id, tenant_id, centro, conta, evento, anterior, usuario_email)
    values (p_versao, v.tenant_id, p_centro, v_antes.conta, 'remover_conta', to_jsonb(v_antes.meses), v_email);
  end loop;
  update public.orcamento_centros set status = 'em_preenchimento' where versao_id = p_versao and centro = p_centro;
end $$;

create or replace function public.submeter_centro(p_versao uuid, p_centro text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.orcamento_centros := private.exigir_centro(p_versao, p_centro); v_faltam integer;
begin
  if v.status not in ('nao_iniciado', 'em_preenchimento', 'devolvido') then
    raise exception 'O centro de custo já foi submetido.' using errcode = 'P0001';
  end if;
  if v.folha_pendente then
    raise exception 'O quadro de pessoal mudou, e o RH/DP ainda não valorizou a folha deste centro de custo.' using errcode = 'P0001';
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
     and ((select private.ve_tudo()) or private.meu_centro(p_versao, o.centro))
   group by o.centro, o.finalidade, o.gestor, o.suplente, o.status, o.submetido_em
   order by o.centro
$$;

create or replace function private.comparar(p_versao uuid, p_mes date)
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
   where (select private.ve_tudo()) or private.meu_centro(p_versao, v.centro)
   group by v.centro, v.conta, k.descricao, k.linha_gerencial
$$;

-- Listas para o preenchimento, sem abrir ao gestor os saldos do balancete.
create function public.contas_orcaveis(p_versao uuid) returns table (codigo text, descricao text)
language sql stable security definer set search_path = '' as $$
  select k.codigo, k.descricao from public.ciclos c join public.contas k on k.importacao_id = c.contas_id
   where c.versao_id = p_versao and c.tenant_id = (select private.meu_tenant())
     and k.analitica and coalesce(k.grupo, 'despesa') in ('custo', 'despesa')
   order by k.codigo
$$;

create function public.listar_cargos(p_projeto uuid) returns table (codigo text, nome text)
language sql stable security definer set search_path = '' as $$
  select codigo, nome from public.cargos
   where importacao_id = private.carga_vigente(p_projeto, 'cargos') and tenant_id = (select private.meu_tenant()) order by nome, codigo
$$;

-- Folha -------------------------------------------------------------------------------

-- p_linhas: [{cargo, quantidades: [12 inteiros]}], o quadro inteiro do centro de custo.
create function public.salvar_quadro(p_versao uuid, p_centro text, p_linhas jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.orcamento_centros := private.exigir_centro(p_versao, p_centro);
  v_cargos uuid;
  v_fora text;
  v_vazio boolean;
begin
  if v.status not in ('nao_iniciado', 'em_preenchimento', 'devolvido') then
    raise exception 'O centro de custo já foi submetido. Para alterar, a controladoria precisa devolvê-lo.' using errcode = 'P0001';
  end if;
  select private.carga_vigente(projeto_id, 'cargos') into v_cargos from public.versoes where id = p_versao;
  select x.cargo into v_fora from jsonb_to_recordset(p_linhas) as x(cargo text)
   where not exists (select 1 from public.cargos c where c.importacao_id = v_cargos and c.codigo = x.cargo) limit 1;
  if found then
    raise exception 'O cargo % não está no cadastro de cargos.', v_fora using errcode = 'P0001';
  end if;

  delete from public.quadro where versao_id = p_versao and centro = p_centro;
  insert into public.quadro (versao_id, centro, cargo, tenant_id, nome, quantidades)
  select p_versao, p_centro, x.cargo, v.tenant_id, c.nome, x.quantidades
    from jsonb_to_recordset(p_linhas) as x(cargo text, quantidades integer[])
    join public.cargos c on c.importacao_id = v_cargos and c.codigo = x.cargo;
  select not exists (select 1 from public.quadro where versao_id = p_versao and centro = p_centro) into v_vazio;
  if v_vazio then
    perform private.gravar_folha(p_versao, p_centro, null);
  end if;
  update public.orcamento_centros set status = 'em_preenchimento', folha_pendente = not v_vazio,
    folha_em = case when v_vazio then null else folha_em end where versao_id = p_versao and centro = p_centro;
  insert into public.orcamento_historico (versao_id, tenant_id, centro, evento, novo, usuario_email)
  values (p_versao, v.tenant_id, p_centro, 'quadro', p_linhas, private.meu_email());
end $$;

-- Calcula e grava as linhas da folha de um centro de custo. Sem parâmetros, tira a folha dele.
create function private.gravar_folha(p_versao uuid, p_centro text, p public.folha_parametros) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid; v_contas uuid; v_antigas text[];
begin
  select tenant_id, contas_id into v_tenant, v_contas from public.ciclos where versao_id = p_versao;
  -- Linhas com referência do ano anterior ficam, zeradas; as demais saem.
  select array_agg(conta) into v_antigas from public.orcamento_linhas where versao_id = p_versao and centro = p_centro and folha;
  update public.orcamento_linhas set folha = false, meses = array_fill(0::numeric, array[12]) where versao_id = p_versao and centro = p_centro and folha;
  if p.versao_id is not null then
    insert into public.orcamento_linhas as l (versao_id, centro, conta, tenant_id, descricao, meses, folha)
    with base as (
      select i, coalesce(sum(round(q.quantidades[i] * f.salario * case when i >= p.mes_reajuste then 1 + p.reajuste / 100 else 1 end, 2)), 0) as salarios,
             coalesce(sum(q.quantidades[i] * f.beneficios), 0) as beneficios
        from public.quadro q
        join public.folha_cargos f on f.versao_id = q.versao_id and f.cargo = q.cargo
        cross join generate_series(1, 12) i
       where q.versao_id = p_versao and q.centro = p_centro
       group by i
    ), provisao as (
      -- Por mês: 1/12 do 13º e 1/12 do terço de férias.
      select *, round(salarios / 12 + salarios / 36, 2) as provisoes from base
    ), componentes as (
      select i, p.conta_salarios as conta, salarios as valor from provisao
      union all select i, p.conta_provisoes, provisoes from provisao
      union all select i, p.conta_encargos, round((salarios + provisoes) * p.encargos / 100, 2) from provisao
      union all select i, p.conta_beneficios, beneficios from provisao
    ), por_mes as (
      select conta, i, sum(valor) as valor from componentes group by conta, i
    )
    select p_versao, p_centro, m.conta, v_tenant, k.descricao, array_agg(m.valor order by m.i), true
      from por_mes m join public.contas k on k.importacao_id = v_contas and k.codigo = m.conta
     group by m.conta, k.descricao having sum(m.valor) <> 0
    on conflict (versao_id, centro, conta) do update set meses = excluded.meses, folha = true;
    insert into public.orcamento_historico (versao_id, tenant_id, centro, evento, usuario_email)
    values (p_versao, v_tenant, p_centro, 'folha', private.meu_email());
  end if;
  delete from public.orcamento_linhas
   where versao_id = p_versao and centro = p_centro and not folha and orcado = 0 and realizado = 0 and proposta = 0
     and conta = any (v_antigas);
end $$;

-- O RH/DP grava salários, benefícios e premissas, e o sistema calcula a folha dos centros abertos.
-- p_cargos: [{cargo, salario, beneficios}], a lista inteira.
create function public.valorizar_folha(p_versao uuid, p_parametros jsonb, p_cargos jsonb)
returns table (valorizados integer, sem_salario integer, travados integer)
language plpgsql security definer set search_path = '' as $$
declare v_membro public.membros; v_ciclo public.ciclos; p public.folha_parametros; v_fora text; c record;
begin
  select * into v_membro from public.membros where usuario_id = (select auth.uid());
  if not private.ve_salarios() then
    raise exception 'Seu perfil não permite valorizar a folha.' using errcode = 'P0001';
  end if;
  perform 1 from public.versoes where id = p_versao and tenant_id = v_membro.tenant_id and status = 'em_elaboracao' for share;
  if not found then
    raise exception 'A versão não está em elaboração.' using errcode = 'P0001';
  end if;
  select * into v_ciclo from public.ciclos where versao_id = p_versao;

  p := jsonb_populate_record(null::public.folha_parametros, p_parametros || jsonb_build_object('versao_id', p_versao, 'tenant_id', v_membro.tenant_id));
  select x into v_fora from unnest(array[p.conta_salarios, p.conta_provisoes, p.conta_encargos, p.conta_beneficios]) x
   where not exists (select 1 from public.contas k where k.importacao_id = v_ciclo.contas_id and k.codigo = x and k.analitica
     and coalesce(k.grupo, 'despesa') in ('custo', 'despesa')) limit 1;
  if found then
    raise exception 'A conta % não é uma conta analítica de custo ou despesa.', coalesce(v_fora, 'não informada') using errcode = 'P0001';
  end if;
  delete from public.folha_parametros where versao_id = p_versao;
  insert into public.folha_parametros select p.*;
  delete from public.folha_cargos where versao_id = p_versao;
  insert into public.folha_cargos (versao_id, cargo, tenant_id, salario, beneficios)
  select p_versao, x.cargo, v_membro.tenant_id, x.salario, coalesce(x.beneficios, 0)
    from jsonb_to_recordset(p_cargos) as x(cargo text, salario numeric, beneficios numeric) where x.salario is not null;

  valorizados := 0; sem_salario := 0; travados := 0;
  for c in
    select o.centro, o.status from public.orcamento_centros o
     where o.versao_id = p_versao and exists (select 1 from public.quadro q where q.versao_id = p_versao and q.centro = o.centro)
     order by o.centro for update
  loop
    if c.status not in ('em_preenchimento', 'devolvido') then
      travados := travados + 1;
    elsif exists (select 1 from public.quadro q where q.versao_id = p_versao and q.centro = c.centro and 0 < any (q.quantidades)
        and not exists (select 1 from public.folha_cargos f where f.versao_id = p_versao and f.cargo = q.cargo)) then
      sem_salario := sem_salario + 1;
      update public.orcamento_centros set folha_pendente = true where versao_id = p_versao and centro = c.centro;
    else
      perform private.gravar_folha(p_versao, c.centro, p);
      update public.orcamento_centros set folha_pendente = false, folha_em = now() where versao_id = p_versao and centro = c.centro;
      valorizados := valorizados + 1;
    end if;
  end loop;
  return next;
end $$;

-- Acesso ------------------------------------------------------------------------------
-- O convite vale para quem confirmou o e-mail no login. Por isso, a confirmação de e-mail do Supabase
-- precisa ficar ligada.

create function private.exigir_administrador() returns public.membros
language plpgsql stable security definer set search_path = '' as $$
declare v public.membros;
begin
  select * into v from public.membros where usuario_id = (select auth.uid()) and perfil = 'administrador';
  if not found then
    raise exception 'Só um administrador pode mudar os usuários.' using errcode = 'P0001';
  end if;
  return v;
end $$;

create function public.salvar_convite(p_email text, p_perfil text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.membros := private.exigir_administrador(); v_email text := lower(trim(p_email));
begin
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'E-mail inválido.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.membros where tenant_id = v.tenant_id and lower(email) = v_email) then
    raise exception 'Esta pessoa já tem acesso.' using errcode = 'P0001';
  end if;
  insert into public.convites (tenant_id, email, perfil, criado_por_email) values (v.tenant_id, v_email, p_perfil, v.email)
  on conflict (tenant_id, email) do update set perfil = excluded.perfil, criado_por_email = excluded.criado_por_email, criado_em = now();
end $$;

create function public.excluir_convite(p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.membros := private.exigir_administrador();
begin
  delete from public.convites where tenant_id = v.tenant_id and email = p_email;
end $$;

-- p_perfil nulo tira o acesso da pessoa.
create function public.mudar_perfil(p_usuario uuid, p_perfil text) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.membros := private.exigir_administrador();
begin
  if p_usuario = v.usuario_id then
    raise exception 'Você não pode mudar o próprio acesso.' using errcode = 'P0001';
  end if;
  if p_perfil is null then
    delete from public.membros where tenant_id = v.tenant_id and usuario_id = p_usuario;
  else
    update public.membros set perfil = p_perfil where tenant_id = v.tenant_id and usuario_id = p_usuario;
  end if;
end $$;

create function private.convites_do_usuario() returns setof public.convites
language sql stable security definer set search_path = '' as $$
  select c.* from public.convites c join auth.users u on lower(u.email) = c.email
   where u.id = (select auth.uid()) and u.email_confirmed_at is not null
     and not exists (select 1 from public.membros m where m.usuario_id = u.id)
$$;

create function public.meus_convites() returns table (tenant_id uuid, organizacao text, perfil text)
language sql stable security definer set search_path = '' as $$
  select c.tenant_id, t.nome, c.perfil from private.convites_do_usuario() c join public.tenants t on t.id = c.tenant_id order by c.criado_em desc
$$;

create function public.aceitar_convite(p_tenant uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v public.convites;
begin
  select * into v from private.convites_do_usuario() c where c.tenant_id = p_tenant;
  if not found then
    raise exception 'O convite não existe mais. Peça outro a quem convidou.' using errcode = 'P0001';
  end if;
  insert into public.membros (tenant_id, usuario_id, email, perfil) values (v.tenant_id, (select auth.uid()), v.email, v.perfil);
  delete from public.convites where tenant_id = v.tenant_id and email = v.email;
end $$;

-- Avisos ------------------------------------------------------------------------------

-- Convida os gestores e suplentes com centros ainda abertos e reserva um aviso para cada um. A mesma
-- pessoa recebe no máximo um por hora em cada ciclo, e cada organização envia até 300 por dia.
create function public.reservar_avisos(p_versao uuid) returns table (id bigint, email text, centros text[])
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare v_tenant uuid := private.exigir_edicao(); v_hoje integer; v_novos integer;
begin
  perform 1 from public.tenants t where t.id = v_tenant for update; -- serializa a contagem do limite
  perform 1 from public.versoes v where v.id = p_versao and v.tenant_id = v_tenant and v.status = 'em_elaboracao';
  if not found then
    raise exception 'A versão não está em elaboração.' using errcode = 'P0001';
  end if;
  create temporary table pessoas on commit drop as
  select lower(trim(p.email)) as email, array_agg(distinct o.centro || ' ' || o.finalidade order by o.centro || ' ' || o.finalidade) as centros
    from public.orcamento_centros o cross join lateral (values (o.gestor), (o.suplente)) p(email)
   where o.versao_id = p_versao and o.status in ('nao_iniciado', 'em_preenchimento', 'devolvido')
     and trim(p.email) ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
     and not exists (select 1 from public.avisos a where a.versao_id = p_versao and a.email = lower(trim(p.email))
       and a.enviado is distinct from false and a.criado_em > now() - interval '1 hour')
   group by lower(trim(p.email));
  select count(*) into v_novos from pg_temp.pessoas;
  select count(*) into v_hoje from public.avisos a where a.tenant_id = v_tenant and a.criado_em > now() - interval '1 day';
  if v_hoje + v_novos > 300 then
    raise exception 'O limite é de 300 avisos por dia. Tente de novo amanhã.' using errcode = 'P0001';
  end if;
  insert into public.convites (tenant_id, email, perfil, criado_por_email)
  select v_tenant, p.email, 'gestor', private.meu_email() from pg_temp.pessoas p
   where not exists (select 1 from public.membros m where m.tenant_id = v_tenant and lower(m.email) = p.email)
  on conflict do nothing;
  return query
  with novos as (
    insert into public.avisos (versao_id, tenant_id, email) select p_versao, v_tenant, p.email from pg_temp.pessoas p returning avisos.id, avisos.email
  )
  select n.id, n.email, p.centros from novos n join pg_temp.pessoas p on p.email = n.email;
end $$;

create function public.concluir_avisos(p_enviados bigint[], p_falhas bigint[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_tenant uuid := private.exigir_edicao();
begin
  update public.avisos set enviado = id = any (p_enviados)
   where tenant_id = v_tenant and enviado is null and (id = any (p_enviados) or id = any (p_falhas));
end $$;

-- Permissões ------------------------------------------------------------------

do $$
declare t text; f text; v_regra text;
begin
  foreach t in array array['cargos', 'quadro', 'folha_cargos', 'folha_parametros', 'convites', 'avisos']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
  foreach t in array array['contas', 'saldos_cc', 'importacoes', 'orcamento_centros', 'orcamento_linhas', 'orcamento_historico', 'desvios']
  loop
    execute format('drop policy leitura_do_tenant on public.%I', t);
  end loop;
  foreach t in array array['contas', 'saldos_cc', 'importacoes', 'cargos', 'quadro', 'folha_cargos', 'folha_parametros', 'convites', 'avisos',
    'orcamento_centros', 'orcamento_linhas', 'orcamento_historico', 'desvios']
  loop
    v_regra := case
      when t in ('contas', 'saldos_cc', 'importacoes', 'cargos', 'avisos') then '(select private.ve_tudo())'
      when t in ('folha_cargos', 'folha_parametros') then '(select private.ve_salarios())'
      when t = 'convites' then '(select private.ve_tudo())'
      when t = 'quadro' then '((select private.ve_tudo()) or (select private.ve_salarios()) or private.meu_centro(versao_id, centro))'
      when t = 'orcamento_centros' then '((select private.ve_tudo()) or (select private.ve_salarios()) or lower((select private.meu_email())) in (lower(gestor), lower(suplente)))'
      when t = 'orcamento_linhas' then '((select private.ve_tudo()) or (folha and (select private.ve_salarios())) or private.meu_centro(versao_id, centro))'
      when t = 'orcamento_historico' then '((select private.ve_tudo()) or centro is null or private.meu_centro(versao_id, centro))'
      else '((select private.ve_tudo()) or private.meu_centro(versao_id, centro))'
    end;
    execute format('create policy leitura_por_perfil on public.%I for select to authenticated using (tenant_id = (select private.meu_tenant()) and %s)', t, v_regra);
  end loop;
  foreach f in array array['contas_orcaveis(uuid)', 'listar_cargos(uuid)', 'salvar_quadro(uuid, text, jsonb)', 'valorizar_folha(uuid, jsonb, jsonb)',
    'salvar_convite(text, text)', 'excluir_convite(text)', 'mudar_perfil(uuid, text)', 'meus_convites()', 'aceitar_convite(uuid)',
    'reservar_avisos(uuid)', 'concluir_avisos(bigint[], bigint[])']
  loop
    execute format('revoke execute on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

revoke execute on all functions in schema private from public;
grant execute on function private.ve_tudo(), private.ve_salarios(), private.meu_centro(uuid, text), private.meu_email() to authenticated;
