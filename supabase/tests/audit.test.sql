begin;
create extension if not exists pgtap with schema extensions;
select plan(14);
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000a71', 'x@test.local'), ('00000000-0000-0000-0000-000000000b71', 'y@test.local');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000a71","role":"authenticated"}';
insert into public.wallets (id, name, kind, opening_balance) values ('10000000-0000-0000-0000-000000000a71', 'Airtel Money', 'mobile_money', 50000);
insert into public.wallets (id, name, kind, everyday) values ('10000000-0000-0000-0000-000000000a72', 'Épargne', 'epargne', false);
select pass('compte mobile money accepté');
select throws_ok($$ delete from public.wallets where id = '10000000-0000-0000-0000-000000000a71' $$, '42501', null, 'compte non supprimable en direct');
select throws_ok($$ update public.wallets set everyday = true where id = '10000000-0000-0000-0000-000000000a72' $$, '42501', null, 'poche non modifiable en direct');
-- idempotence des créations
insert into public.debts (direction, person, initial_amount, client_key) values ('je_dois', 'Awa', 10000, 'dette-x-000001') on conflict (user_id, client_key) do nothing;
insert into public.debts (direction, person, initial_amount, client_key) values ('je_dois', 'Awa', 10000, 'dette-x-000001') on conflict (user_id, client_key) do nothing;
select is((select count(*)::int from public.debts where client_key = 'dette-x-000001'), 1, 'réessai : une seule dette');
-- échéance payée en deux fois, puis le 1er paiement annulé
insert into public.planned_items (id, kind, label, amount, due_date, wallet_id, certainty) values ('20000000-0000-0000-0000-000000000a71', 'rentree', 'Client', 50000, '2026-12-20', '10000000-0000-0000-0000-000000000a71', 'attendue');
select public.record_operation('pa-x-0000001', 'rentree', '10000000-0000-0000-0000-000000000a71', 20000, '2026-12-01', 'Client', null, null, 0, '20000000-0000-0000-0000-000000000a71');
select public.record_operation('pa-x-0000002', 'rentree', '10000000-0000-0000-0000-000000000a71', 30000, '2026-12-02', 'Client', null, null, 0, '20000000-0000-0000-0000-000000000a71');
select public.delete_operation((select id from public.operations where client_key = 'pa-x-0000001'));
select is((select status::text || ' ' || amount from public.planned_items where id = '20000000-0000-0000-0000-000000000a71'), 'prevue 20000', 'il ne reste dû que la part annulée');
select throws_ok($$ delete from public.planned_items where id = '20000000-0000-0000-0000-000000000a71' $$, '22023', null, 'échéance liée à un paiement : pas d''effacement direct');
-- règle mensuelle
insert into public.recurring_rules (id, label, kind, amount, day, start_date, wallet_id) values ('50000000-0000-0000-0000-000000000a71', 'Loyer', 'sortie', 40000, 5, '2026-11-01', '10000000-0000-0000-0000-000000000a71');
select throws_ok($$ insert into public.recurring_rules (label, kind, amount, day, start_date, wallet_id) values ('X', 'sortie', 1, 5, '2026-11-01', '10000000-0000-0000-0000-000000000a72') $$, '22023', null, 'règle sur une poche refusée');
select public.settle_occurrence('rr-x-0000001', '50000000-0000-0000-0000-000000000a71', '2026-11-05', 40000, '10000000-0000-0000-0000-000000000a71', '2026-11-05');
select throws_ok($$ update public.recurring_rules set day = 10 where id = '50000000-0000-0000-0000-000000000a71' $$, '22023', null, 'jour figé une fois un mois payé');
select lives_ok($$ update public.recurring_rules set amount = 45000, label = 'Loyer maison' where id = '50000000-0000-0000-0000-000000000a71' $$, 'montant et nom modifiables');
-- objectif avec épargne
insert into public.goals (id, name, target_amount, target_date, pocket_wallet_id) values ('40000000-0000-0000-0000-000000000a71', 'Moto', 100000, '2027-06-30', '10000000-0000-0000-0000-000000000a72');
select public.record_goal_movement('gm-x-0000001', '40000000-0000-0000-0000-000000000a71', '10000000-0000-0000-0000-000000000a71', 5000, '2026-11-14');
select throws_ok($$ delete from public.goals where id = '40000000-0000-0000-0000-000000000a71' $$, '22023', null, 'objectif avec épargne : retirer d''abord');
-- dette remboursée puis « supprimée »
select public.record_debt_payment('dp-x-0000001', (select id from public.debts where client_key = 'dette-x-000001'), 2000, '10000000-0000-0000-0000-000000000a71', '2026-11-14');
select throws_ok($$ update public.debts set status = 'annulee' where client_key = 'dette-x-000001' $$, '22023', null, 'dette déjà remboursée en partie : pas « supprimée »');
-- profil et photos
select throws_ok($$ insert into public.user_settings (country) values ('gabon') $$, '23514', null, 'pays invalide refusé');
select throws_ok($$ insert into public.user_settings (avatar_path) values ('00000000-0000-0000-0000-000000000b71/profil-1.jpg') $$, '23514', null, 'photo dans le dossier d''un autre refusée');
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-000000000b71","role":"authenticated"}';
select is((select count(*)::int from storage.objects where bucket_id = 'avatars' and name like '00000000-0000-0000-0000-000000000a71/%'), 0, 'B ne voit pas les photos de A');
select * from finish();
rollback;
