-- Kategorie ćwiczeń (partie mięśniowe).
--
-- Każde ćwiczenie ma najwyżej jedną kategorię. Brak kategorii to
-- „Pozostałe” w aplikacji — nie ma takiego wiersza w bazie. Kategorie są
-- własne dla każdego konta: startowy zestaw dostają istniejące konta
-- w tej migracji, a nowe przy rejestracji (trigger na auth.users).
--
-- Same dodatki. Uruchomić w całości w Supabase SQL Editor przed wdrożeniem kodu.

begin;

-- 1. Kategorie
create table if not exists public.exercise_categories (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null,
  position   integer not null default 0,
  created_at timestamptz not null default now(),
  constraint exercise_categories_name_len check (char_length(btrim(name)) between 1 and 40),
  constraint exercise_categories_id_user_id_key unique (id, user_id)
);

create unique index if not exists exercise_categories_user_name_key
  on public.exercise_categories (user_id, lower(name));

alter table public.exercise_categories enable row level security;
drop policy if exists own on public.exercise_categories;
create policy own on public.exercise_categories
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


-- 2. Kategoria ćwiczenia. Klucz złożony pilnuje, że kategoria należy do
--    właściciela ćwiczenia; usunięcie kategorii zeruje tylko category_id.
alter table public.exercises
  add column if not exists category_id uuid;
alter table public.exercises
  drop constraint if exists exercises_category_fkey;
alter table public.exercises
  add constraint exercises_category_fkey
  foreign key (category_id, user_id)
  references public.exercise_categories (id, user_id)
  on delete set null (category_id);
create index if not exists exercises_category_idx
  on public.exercises (category_id) where category_id is not null;


-- 3. Zestaw startowy. Wstawia tylko brakujące nazwy, więc można wołać
--    wielokrotnie.
create or replace function public.seed_exercise_categories(p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.exercise_categories (user_id, name, position)
  select p_user, d.name, d.pos
  from (values ('Klatka', 0), ('Plecy', 1), ('Nogi', 2), ('Barki', 3),
               ('Biceps', 4), ('Triceps', 5), ('Brzuch', 6)) as d(name, pos)
  where not exists (select 1 from public.exercise_categories c
                    where c.user_id = p_user and lower(c.name) = lower(d.name))
$$;

revoke all on function public.seed_exercise_categories(uuid) from public, anon, authenticated;

create or replace function public.seed_categories_for_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.seed_exercise_categories(new.id);
  return new;
end $$;

revoke all on function public.seed_categories_for_new_user() from public, anon, authenticated;

drop trigger if exists seed_exercise_categories on auth.users;
create trigger seed_exercise_categories
  after insert on auth.users
  for each row execute function public.seed_categories_for_new_user();

-- istniejące konta
select public.seed_exercise_categories(u.id) from auth.users u;

commit;

notify pgrst, 'reload schema';


-- Weryfikacja: kategorie = 7 × liczba kont, kolumna = 1, trigger = 1.
select
  (select count(*) from public.exercise_categories) as kategorie,
  (select count(*) from auth.users) as konta,
  (select count(*) from information_schema.columns
   where table_schema = 'public' and table_name = 'exercises' and column_name = 'category_id') as kolumna,
  (select count(*) from pg_trigger where tgname = 'seed_exercise_categories') as trigger_;
