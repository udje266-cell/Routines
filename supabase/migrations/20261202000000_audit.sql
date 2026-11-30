-- Corrections de l'audit complet : comptes protégés, échéances payées en plusieurs fois, règles mensuelles,
-- objectifs, dettes, photos, et créations sans doublon après une coupure (clé d'opération).

-- 1. Comptes : ni modifiés ni supprimés en direct (l'historique et l'épargne en dépendent).
revoke update, delete on public.wallets from authenticated;
alter table public.wallets add constraint wallets_epargne_pas_quotidien check (kind <> 'epargne' or not everyday);

-- 2. Une opération libre ne touche jamais la poche d'un objectif actif, quel que soit son type.
create or replace function public.record_operation(
  p_client_key text,
  p_kind public.planned_kind,
  p_wallet_id uuid,
  p_amount bigint,
  p_op_date date,
  p_label text default '',
  p_category text default null,
  p_to_wallet_id uuid default null,
  p_fee bigint default 0,
  p_planned_item_id uuid default null,
  p_income_type public.income_type default null
) returns public.operations
language plpgsql security definer set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_op public.operations;
  v_planned public.planned_items;
begin
  if v_uid is null then raise exception 'non authentifié' using errcode = '42501'; end if;
  select * into v_op from public.operations where user_id = v_uid and client_key = p_client_key;
  if found then return v_op; end if;

  if p_kind in ('sortie', 'rentree') and exists (select 1 from public.wallets where id = p_wallet_id and user_id = v_uid and not everyday) then
    raise exception 'choisissez un portefeuille du quotidien' using errcode = '22023';
  end if;
  if public.is_goal_pocket(v_uid, p_wallet_id) or public.is_goal_pocket(v_uid, p_to_wallet_id) then
    raise exception 'pour l''épargne d''un objectif, utilisez « Ajouter un versement » ou « Retirer »' using errcode = '22023';
  end if;

  if p_planned_item_id is not null then
    select * into v_planned from public.planned_items where id = p_planned_item_id and user_id = v_uid for update;
    if not found then raise exception 'échéance introuvable' using errcode = 'P0002'; end if;
    if v_planned.status <> 'prevue' then raise exception 'échéance déjà close' using errcode = '22023'; end if;
    if v_planned.kind <> p_kind then raise exception 'l''opération ne correspond pas à l''échéance' using errcode = '22023'; end if;
  end if;

  insert into public.operations (user_id, client_key, kind, wallet_id, to_wallet_id, amount, fee, op_date, label, category, planned_item_id, income_type)
  values (v_uid, p_client_key, p_kind, p_wallet_id, p_to_wallet_id, p_amount, p_fee, p_op_date, coalesce(p_label, ''), p_category, p_planned_item_id,
          case when p_kind = 'rentree' then coalesce(p_income_type, 'principal') end)
  on conflict (user_id, client_key) do nothing
  returning * into v_op;
  if v_op.id is null then
    select * into v_op from public.operations where user_id = v_uid and client_key = p_client_key;
    return v_op;
  end if;

  if p_planned_item_id is not null then
    if p_amount >= v_planned.amount then
      update public.planned_items set status = 'reglee' where id = v_planned.id;
    else
      update public.planned_items set amount = amount - p_amount where id = v_planned.id;
    end if;
  end if;
  return v_op;
end $$;
revoke all on function public.record_operation from public, anon;
grant execute on function public.record_operation to authenticated;

-- 3. « Je ne l'ai pas reçu » sur une échéance payée en plusieurs fois : on rend exactement la part annulée.
create or replace function public.delete_operation(p_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  v_op public.operations;
  v_goal public.goals;
  v_planned public.planned_items;
  v_last public.operations;
  v_due bigint;
  v_left bigint;
begin
  select * into v_op from public.operations where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'opération introuvable' using errcode = 'P0002'; end if;
  if v_op.debt_id is not null then raise exception 'annulez ce remboursement depuis la dette' using errcode = '22023'; end if;
  if v_op.goal_id is not null then
    select * into v_goal from public.goals where id = v_op.goal_id for update;
    v_left := coalesce((select sum(case when to_wallet_id = v_goal.pocket_wallet_id then amount else -amount end)
                        from public.operations where goal_id = v_goal.id and id <> v_op.id), 0);
    if v_left < 0 then raise exception 'suppression impossible : l''épargne deviendrait négative' using errcode = '22023'; end if;
  end if;
  if v_op.planned_item_id is not null then
    select * into v_planned from public.planned_items where id = v_op.planned_item_id and user_id = v_op.user_id for update;
    if found then
      if v_planned.status = 'reglee' then
        -- Le dernier paiement est celui qui a soldé l'échéance ; planned_items.amount = ce qui restait juste avant lui.
        select * into v_last from public.operations where planned_item_id = v_planned.id
          order by created_at desc, op_date desc, id desc limit 1;
        if v_last.id = v_op.id then
          update public.planned_items set status = 'prevue' where id = v_planned.id;
        else
          -- un paiement plus ancien est annulé : il reste dû sa part (moins un éventuel trop-perçu du dernier paiement)
          v_due := v_op.amount + v_planned.amount - v_last.amount;
          if v_due > 0 then update public.planned_items set status = 'prevue', amount = v_due where id = v_planned.id; end if;
        end if;
      elsif v_planned.status = 'prevue' then
        update public.planned_items set amount = amount + v_op.amount where id = v_planned.id;
      end if;
    end if;
  end if;
  delete from public.operations where id = p_id;
end $$;
revoke all on function public.delete_operation from public, anon;
grant execute on function public.delete_operation to authenticated;

-- 4. Règles mensuelles : compte du quotidien ; jour et début figés une fois des mois payés (« les suivantes » sinon).
create function public.check_recurring_rule() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if not exists (select 1 from public.wallets where id = new.wallet_id and user_id = new.user_id and everyday) then
    raise exception 'choisissez un compte du quotidien' using errcode = '22023';
  end if;
  if tg_op = 'UPDATE' and (new.day, new.start_date) is distinct from (old.day, old.start_date)
     and exists (select 1 from public.operations where recurring_rule_id = old.id) then
    raise exception 'des mois sont déjà payés : changez le jour à partir du prochain mois' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger recurring_rules_check before insert or update on public.recurring_rules
  for each row execute function public.check_recurring_rule();

-- 5. Objectif : effaçable seulement quand son épargne est vide (sinon les versements perdraient leur lien).
create function public.check_goal_delete() returns trigger
language plpgsql set search_path = ''
as $$
declare v_left bigint;
begin
  v_left := coalesce((select sum(case when to_wallet_id = old.pocket_wallet_id then amount else -amount end)
                      from public.operations where goal_id = old.id), 0);
  if v_left <> 0 then
    raise exception 'retirez d''abord les % F de cet objectif, puis effacez-le', v_left using errcode = '22023';
  end if;
  return old;
end $$;
create trigger goals_before_delete before delete on public.goals for each row execute function public.check_goal_delete();

-- 6. Dettes : « supprimée » seulement sans remboursement ; une dette annulée ou pardonnée ne se rouvre pas.
create or replace function public.check_debt() returns trigger
language plpgsql set search_path = ''
as $$
declare v_paid bigint;
begin
  v_paid := coalesce((select sum(amount) from public.debt_payments where debt_id = new.id), 0);
  if new.initial_amount < v_paid then
    raise exception 'le montant ne peut pas être inférieur au déjà payé (% F)', v_paid using errcode = '22023';
  end if;
  if new.direction <> old.direction then raise exception 'sens de la dette non modifiable' using errcode = '22023'; end if;
  if old.status in ('annulee', 'remise') and new.status <> old.status then
    raise exception 'cette dette est close : créez-en une nouvelle si besoin' using errcode = '22023';
  end if;
  if new.status = 'annulee' and old.status <> 'annulee' and v_paid > 0 then
    raise exception 'des remboursements existent : annulez-les d''abord, ou choisissez « pardonnée »' using errcode = '22023';
  end if;
  if new.status in ('ouverte', 'reglee') then
    new.status := case when v_paid >= new.initial_amount then 'reglee' else 'ouverte' end;
  end if;
  return new;
end $$;

-- 7. Échéance prévue déjà payée (en tout ou partie) : ne s'efface pas en direct.
create function public.check_planned_delete() returns trigger
language plpgsql set search_path = ''
as $$
begin
  if exists (select 1 from public.operations where planned_item_id = old.id) then
    raise exception 'un paiement est lié à cette échéance : annulez-le d''abord (« Je ne l''ai pas reçu »)' using errcode = '22023';
  end if;
  return old;
end $$;
create trigger planned_items_before_delete before delete on public.planned_items for each row execute function public.check_planned_delete();

-- 8. Photos : chemin dans son propre dossier ; politique de remplacement explicite.
alter table public.user_settings drop constraint if exists user_settings_avatar_path_check;
alter table public.user_settings add constraint user_settings_avatar_path_check
  check (avatar_path is null or (split_part(avatar_path, '/', 1) = user_id::text and avatar_path ~ '^[0-9a-f-]{36}/profil-[0-9]+\.(jpg|png|webp)$'));
drop policy if exists "avatar : remplacer le sien" on storage.objects;
create policy "avatar : remplacer le sien" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 9. Créations sans doublon après une coupure : la même clé d'opération ne crée qu'une fois.
alter table public.wallets add column if not exists client_key text check (client_key is null or length(client_key) between 8 and 80);
alter table public.planned_items add column if not exists client_key text check (client_key is null or length(client_key) between 8 and 80);
alter table public.debts add column if not exists client_key text check (client_key is null or length(client_key) between 8 and 80);
alter table public.goals add column if not exists client_key text check (client_key is null or length(client_key) between 8 and 80);
alter table public.recurring_rules add column if not exists client_key text check (client_key is null or length(client_key) between 8 and 80);
alter table public.loans add column if not exists client_key text check (client_key is null or length(client_key) between 8 and 80);
create unique index if not exists wallets_client_key on public.wallets (user_id, client_key);
create unique index if not exists planned_items_client_key on public.planned_items (user_id, client_key);
create unique index if not exists debts_client_key on public.debts (user_id, client_key);
create unique index if not exists goals_client_key on public.goals (user_id, client_key);
create unique index if not exists recurring_rules_client_key on public.recurring_rules (user_id, client_key);
create unique index if not exists loans_client_key on public.loans (user_id, client_key);

-- 10. Versement d'épargne : jamais plus que l'argent disponible sur le compte choisi.
create function public.check_goal_deposit() returns trigger
language plpgsql set search_path = ''
as $$
declare v_pocket uuid; v_bal bigint;
begin
  select pocket_wallet_id into v_pocket from public.goals where id = new.goal_id;
  if new.to_wallet_id is distinct from v_pocket then return new; end if;
  select balance into v_bal from public.wallet_balances where wallet_id = new.wallet_id;
  if coalesce(v_bal, 0) < new.amount then
    raise exception 'pas assez d''argent sur ce compte (% F disponibles)', coalesce(v_bal, 0) using errcode = '22023';
  end if;
  return new;
end $$;
create trigger operations_goal_deposit before insert on public.operations
  for each row when (new.goal_id is not null) execute function public.check_goal_deposit();
