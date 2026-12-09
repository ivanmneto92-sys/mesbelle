-- Integração CRM -> painel de tráfego (painel-mesbele.vercel.app, uso próprio do dono).
-- Versão segura do script do painel:
--  * só as colunas que o painel precisa (lista abaixo); CPF, endereço, assinatura, IP, e-mail de contrato,
--    token de assinatura (signing_token) e observações NUNCA saem do banco;
--  * o token do painel fica no Vault (nome 'mesbele_painel_token'), não no código nem no git;
--  * qualquer falha no envio é ignorada: salvar lead/agendamento/contrato nunca pode dar erro por causa do painel;
--  * sem token no Vault, nada é enviado (a integração fica "desligada");
--  * update que não muda nenhuma coluna da lista não dispara envio.
-- Para ligar:  select vault.create_secret('<TOKEN recebido do painel>', 'mesbele_painel_token');
-- Para desligar: delete from vault.secrets where name = 'mesbele_painel_token';  (ou drop trigger mesbele_painel on public.<tabela>)

create extension if not exists pg_net;

-- Colunas que podem sair do banco, por tabela.
create or replace function public.mesbele_painel_colunas(_tabela text)
returns text[]
language sql immutable set search_path = ''
as $$
  select case _tabela
    when 'leads' then array['id','nome','telefone','telefone_normalizado','email','tipo_evento','data_evento','status_funil',
                            'prova_data','prova_hora','vendedor_responsavel','criado_em','created_at','updated_at']
    when 'agendamentos' then array['id','tipo','data_hora','duracao_minutos','cliente_nome','cliente_telefone','negocio_id',
                                   'vestido_id','lead_id','status','criado_em','atualizado_em']
    when 'negocios' then array['id','cliente_id','cliente_nome','cliente_telefone','vestido_nome','valor_negociado','desconto',
                               'metodo_pagamento','status_negociacao','data_evento','tipo_negocio','parcelas','vendedor_id',
                               'criado_em','created_at','updated_at','aprovado_em']
    when 'contratos' then array['id','numero','lead_id','negocio_id','nome_cliente','data_evento','data_criacao','valor_total',
                                'status_assinatura','data_assinatura','created_at','updated_at','vendedor_id']
    when 'transacoes_financeiras' then array['id','tipo','data','descricao','categoria','valor','status','created_at','tipo_custo',
                                             'lead_id','negocio_id','vendedor_nome']
    when 'alugueis_logistica' then array['id','vestido_nome','cliente_nome','cliente_telefone','data_saida','data_retorno',
                                         'status_logistica','created_at','updated_at','data_assinatura']
    when 'reservas_agenda' then array['id','vestido_id','data_inicio','data_fim','status_reserva','created_at','negocio_id']
    when 'jornada_aluguel' then array['id','reserva_id','nome_etapa','is_concluido','ordem','updated_at','created_at']
    when 'avaliacoes_clientes' then array['id','funcionario_id','data','nota','comentario','created_at']
    else array[]::text[]
  end;
$$;

-- Deixa só as colunas permitidas (e, em leads, marca se o lead nasceu pelo WhatsApp do CRM).
create or replace function public.mesbele_painel_filtrar(_tabela text, _linha jsonb)
returns jsonb
language sql immutable set search_path = ''
as $$
  select case when _linha is null then null else
    coalesce((select jsonb_object_agg(k, v) from jsonb_each(_linha) as e(k, v)
              where k = any (public.mesbele_painel_colunas(_tabela))), '{}'::jsonb)
    || case when _tabela = 'leads'
            then jsonb_build_object('origem_whatsapp', coalesce(_linha->>'notas_internas', '') like 'Origem: WhatsApp%')
            else '{}'::jsonb end
  end;
$$;

-- Envia uma linha ao painel (assíncrono, via pg_net). Sem token no Vault: não envia.
create or replace function public.mesbele_painel_enviar(_tipo text, _tabela text, _novo jsonb, _antigo jsonb)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  tk text;
begin
  select decrypted_secret into tk from vault.decrypted_secrets where name = 'mesbele_painel_token' limit 1;
  if tk is null or tk = '' then return; end if;
  perform net.http_post(
    url     := 'https://painel-mesbele.vercel.app/api/webhook/loja',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || tk),
    body    := jsonb_build_object('type', _tipo, 'table', _tabela, 'schema', 'public',
                                  'record', public.mesbele_painel_filtrar(_tabela, _novo),
                                  'old_record', public.mesbele_painel_filtrar(_tabela, _antigo))
  );
exception when others then
  null; -- o painel nunca pode atrapalhar o CRM
end;
$$;

create or replace function public.mesbele_painel_webhook()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  novo jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  antigo jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
begin
  begin
    -- update que não muda nada do que o painel recebe (ex.: só uma coluna interna): não envia
    if tg_op = 'UPDATE'
       and public.mesbele_painel_filtrar(tg_table_name, novo) = public.mesbele_painel_filtrar(tg_table_name, antigo) then
      return new;
    end if;
    perform public.mesbele_painel_enviar(tg_op, tg_table_name, novo, antigo);
  exception when others then
    null;
  end;
  return coalesce(new, old);
end;
$$;

-- Histórico: reenvia todas as linhas (rode uma vez, depois de guardar o token). Reenviar não duplica no painel.
create or replace function public.mesbele_painel_historico()
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  t text;
  r record;
  n integer := 0;
begin
  foreach t in array array['leads','agendamentos','negocios','contratos','transacoes_financeiras','alugueis_logistica',
                           'reservas_agenda','jornada_aluguel','avaliacoes_clientes'] loop
    for r in execute format('select to_jsonb(x) as j from public.%I x', t) loop
      perform public.mesbele_painel_enviar('UPDATE', t, r.j, null);
      n := n + 1;
    end loop;
  end loop;
  return n;
end;
$$;

-- Ninguém do site (anon/authenticated) chama estas funções; só o banco (gatilhos) e o dono.
revoke all on function public.mesbele_painel_colunas(text) from public, anon, authenticated;
revoke all on function public.mesbele_painel_filtrar(text, jsonb) from public, anon, authenticated;
revoke all on function public.mesbele_painel_enviar(text, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.mesbele_painel_webhook() from public, anon, authenticated;
revoke all on function public.mesbele_painel_historico() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['leads','agendamentos','negocios','contratos','transacoes_financeiras','alugueis_logistica',
                           'reservas_agenda','jornada_aluguel','avaliacoes_clientes'] loop
    execute format('drop trigger if exists mesbele_painel on public.%I', t);
    execute format('create trigger mesbele_painel after insert or update or delete on public.%I
                    for each row execute function public.mesbele_painel_webhook()', t);
  end loop;
end $$;
