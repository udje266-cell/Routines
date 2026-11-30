-- Profil (prénom, nom, photo), pays et devise ; nouveaux types de comptes pour les autres pays.

alter type public.wallet_kind add value if not exists 'mobile_money';
alter type public.wallet_kind add value if not exists 'carte';

alter table public.user_settings
  add column if not exists first_name text check (first_name is null or length(first_name) between 1 and 40),
  add column if not exists last_name text check (last_name is null or length(last_name) between 1 and 40),
  add column if not exists country text not null default 'CI' check (country ~ '^[A-Z]{2}$'),
  add column if not exists currency text not null default 'XOF' check (currency ~ '^[A-Z]{3}$'),
  add column if not exists avatar_path text check (avatar_path is null or length(avatar_path) <= 200);

-- Photos de profil : dossier privé par compte (avatars/<id du compte>/…).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "avatar : lire le sien" on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatar : déposer le sien" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatar : remplacer le sien" on storage.objects for update to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "avatar : effacer le sien" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = (select auth.uid())::text);
