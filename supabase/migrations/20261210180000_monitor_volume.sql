-- Alerta de volume anormal nas funções públicas (começa pela whatsapp-sync).
-- Motivo: em 10/12/2026 um loop entre o conector e o banco gerou ~15 mil chamadas a cada 5 min por 2 h sem ninguém
-- perceber, e o CRM ficou lento a ponto de travar o login. Agora:
--   1. a função registra cada chamada recebida (monitor_chamadas, só insert: sem disputa de linha);
--   2. a cada 5 min o pg_cron soma a janela e, passando do limite, grava um alerta e manda e-mail aos admins
--      (edge function alerta-volume), no máximo 1 por origem por hora;
--   3. os registros com mais de 2 dias são apagados.

create table if not exists public.monitor_chamadas (
  id bigint generated always as identity primary key,
  origem text not null,
  em timestamptz not null default now()
);
create index if not exists monitor_chamadas_origem_em on public.monitor_chamadas (origem, em);
alter table public.monitor_chamadas enable row level security;
-- sem políticas: só a service role e as funções abaixo mexem aqui

create table if not exists public.monitor_alertas (
  id bigint generated always as identity primary key,
  origem text not null,
  chamadas integer not null,
  limite integer not null,
  criado_em timestamptz not null default now()
);
alter table public.monitor_alertas enable row level security;
drop policy if exists "Alertas leitura admin" on public.monitor_alertas;
create policy "Alertas leitura admin" on public.monitor_alertas
  for select to authenticated using (public.has_role(auth.uid(), 'admin'::public.app_role));

-- Chamada pelas edge functions (service role) a cada requisição recebida.
create or replace function public.monitor_contar(_origem text)
returns void
language sql security definer set search_path = public
as $$
  insert into public.monitor_chamadas (origem) values (left(coalesce(_origem, '?'), 60));
$$;
revoke all on function public.monitor_contar(text) from public, anon, authenticated;
grant execute on function public.monitor_contar(text) to service_role;

-- Limites por janela de 5 min. Normal da whatsapp-sync: ~55. Loop de 10/12: ~15.000.
-- O histórico do pareamento (modo "todos") sobe bem acima do normal, por isso a folga.
create or replace function public.monitor_limite(_origem text)
returns integer
language sql immutable set search_path = public
as $$
  select case
    when _origem like '%:negado' then 300   -- chamadas sem o segredo certo: alguém tentando adivinhar
    else 3000
  end;
$$;

create or replace function public.monitor_verificar()
returns void
language plpgsql security definer set search_path = public
as $$
declare
  r record;
  v_limite integer;
  v_url text;
  v_chave text;
begin
  delete from public.monitor_chamadas where em < now() - interval '2 days';

  for r in
    select origem, count(*)::integer as n
    from public.monitor_chamadas
    where em > now() - interval '5 minutes'
    group by origem
  loop
    v_limite := public.monitor_limite(r.origem);
    continue when r.n <= v_limite;
    continue when exists (
      select 1 from public.monitor_alertas
      where origem = r.origem and criado_em > now() - interval '1 hour'
    );

    insert into public.monitor_alertas (origem, chamadas, limite) values (r.origem, r.n, v_limite);

    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'SUPABASE_URL';
    select decrypted_secret into v_chave from vault.decrypted_secrets where name = 'SUPABASE_SERVICE_ROLE_KEY';
    if v_url is null or v_chave is null then
      raise warning 'monitor_verificar: segredos do Vault ausentes; alerta gravado sem e-mail';
      continue;
    end if;

    perform net.http_post(
      url     := v_url || '/functions/v1/alerta-volume',
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_chave),
      body    := jsonb_build_object('origem', r.origem, 'chamadas', r.n, 'limite', v_limite)
    );
  end loop;
end;
$$;
revoke all on function public.monitor_verificar() from public, anon, authenticated;

select cron.unschedule('monitor-volume-5min') where exists (select 1 from cron.job where jobname = 'monitor-volume-5min');
select cron.schedule('monitor-volume-5min', '*/5 * * * *', 'select public.monitor_verificar()');
