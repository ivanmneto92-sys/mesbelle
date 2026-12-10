-- Trava de vendas (negocios) para quem não é admin.
-- Motivo: a política de UPDATE só exigia can_write_crm, sem limitar colunas. Pela API, uma vendedora podia
--   * inflar valor/desconto de uma venda já aprovada (a comissão é calculada sobre o valor),
--   * passar uma venda para o nome de outra pessoa ou "pegar" uma venda sem vendedora (vendedor_id nulo),
--   * registrar venda já no nome de outra pessoa.
-- O fluxo normal continua igual: a vendedora registra a venda já aprovada (Minha Venda) e aprova negociações
-- abertas. Depois de aprovada, valor, desconto, status e vendedora só mudam com admin.
--
-- Só vale para chamadas diretas do app (papel "authenticated"). Gatilhos e funções do sistema
-- (security definer) e a service role não passam por aqui.

create or replace function public.fn_negocios_trava()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user <> 'authenticated' or public.has_role(auth.uid(), 'admin'::public.app_role) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.vendedor_id is distinct from auth.uid() then
      raise exception 'Você só pode registrar vendas no seu próprio nome.' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.vendedor_id is distinct from old.vendedor_id then
    raise exception 'Só um admin pode trocar a vendedora de uma venda.' using errcode = '42501';
  end if;

  if old.status_negociacao = 'aprovado' and (
       new.status_negociacao is distinct from old.status_negociacao
    or new.valor_negociado   is distinct from old.valor_negociado
    or new.desconto          is distinct from old.desconto
  ) then
    raise exception 'Venda já aprovada: só um admin pode alterar valor, desconto ou status.' using errcode = '42501';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_negocios_trava on public.negocios;
create trigger trg_negocios_trava
  before insert or update on public.negocios
  for each row execute function public.fn_negocios_trava();
