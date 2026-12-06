-- Ćwiczenia alternatywne w planie.
--
-- Pozycja planu (plan_exercises) ma ćwiczenie główne i dowolnie wiele
-- alternatyw. Wybór pada przy uruchomieniu planu albo później w dzienniku,
-- dlatego seria pamięta pozycję planu, z której pochodzi (plan_exercise_id).
--
-- Same dodatki: nowa tabela, nowa kolumna, nowe wersje funkcji.
-- Uruchomić w całości w Supabase SQL Editor, przed wdrożeniem kodu.

begin;

-- 1. Alternatywy. Właściciel taki sam jak pozycji planu i ćwiczenia,
--    pilnują tego klucze złożone (jak w plan_exercises).
alter table public.plan_exercises
  drop constraint if exists plan_exercises_id_user_id_key;
alter table public.plan_exercises
  add constraint plan_exercises_id_user_id_key unique (id, user_id);

create table if not exists public.plan_exercise_alternatives (
  id               uuid primary key default gen_random_uuid(),
  plan_exercise_id uuid not null,
  user_id          uuid not null,
  exercise_id      uuid not null,
  position         integer not null default 0,
  created_at       timestamptz not null default now(),
  constraint plan_exercise_alternatives_slot_fkey
    foreign key (plan_exercise_id, user_id)
    references public.plan_exercises (id, user_id) on delete cascade,
  constraint plan_exercise_alternatives_exercise_fkey
    foreign key (user_id, exercise_id)
    references public.exercises (user_id, id) on delete restrict,
  constraint plan_exercise_alternatives_unique
    unique (plan_exercise_id, exercise_id)
);

create index if not exists plan_exercise_alternatives_exercise_idx
  on public.plan_exercise_alternatives (exercise_id);

alter table public.plan_exercise_alternatives enable row level security;
drop policy if exists own on public.plan_exercise_alternatives;
create policy own on public.plan_exercise_alternatives
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);


-- 2. Seria pamięta pozycję planu. Usunięcie pozycji zostawia historię.
alter table public.training_sets
  add column if not exists plan_exercise_id uuid;
alter table public.training_sets
  drop constraint if exists training_sets_plan_exercise_fkey;
alter table public.training_sets
  add constraint training_sets_plan_exercise_fkey
  foreign key (plan_exercise_id) references public.plan_exercises (id) on delete set null;
create index if not exists training_sets_plan_exercise_idx
  on public.training_sets (plan_exercise_id) where plan_exercise_id is not null;


-- 3. Podgląd udostępnionego planu: alternatywy jako lista nazw.
create or replace function public.get_shared_plan(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_plan public.training_plans;
  v_votes int;
  v_imports int;
begin
  select * into v_plan
  from public.training_plans tp
  where tp.share_token = p_token and (tp.link_shared or tp.is_public);

  if not found then
    return null;
  end if;

  select count(*) into v_votes from public.plan_votes pv where pv.plan_id = v_plan.id;
  select count(*) into v_imports from public.plan_imports pi where pi.plan_id = v_plan.id;

  return jsonb_build_object(
    'token',     v_plan.share_token,
    'title',     v_plan.title,
    'is_public', v_plan.is_public,
    'author',    public.display_name(v_plan.user_id),
    'is_mine',   coalesce(v_plan.user_id = v_uid, false),
    'my_vote',   exists (select 1 from public.plan_votes pv
                         where pv.plan_id = v_plan.id and pv.user_id = v_uid),
    'votes',     v_votes,
    'imports',   v_imports,
    'score',     v_votes + 2 * v_imports,
    'exercises', coalesce((
      select jsonb_agg(jsonb_build_object(
               'name', e.name,
               'note', pe.note,
               'alternatives', coalesce((
                 select jsonb_agg(ae.name order by pa.position, pa.id)
                 from public.plan_exercise_alternatives pa
                 join public.exercises ae on ae.id = pa.exercise_id
                 where pa.plan_exercise_id = pe.id
               ), '[]'::jsonb))
             order by pe.position, pe.id)
      from public.plan_exercises pe
      join public.exercises e on e.id = pe.exercise_id
      where pe.plan_id = v_plan.id
    ), '[]'::jsonb)
  );
end $$;

revoke all on function public.get_shared_plan(text) from public;
grant execute on function public.get_shared_plan(text) to anon, authenticated;


-- 4. Import kopiuje też alternatywy. Brakujące ćwiczenia trafiają do
--    katalogu importującego, zarchiwizowane wracają.
create or replace function public.import_plan(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_src  public.training_plans;
  v_new  uuid;
  v_ex   uuid;
  v_slot uuid;
  v_alt  uuid;
  v_pos  int := 0;
  r      record;
  a      record;
begin
  if v_uid is null then
    raise exception 'brak uwierzytelnienia' using errcode = '28000';
  end if;

  select * into v_src
  from public.training_plans tp
  where tp.share_token = p_token and (tp.link_shared or tp.is_public);

  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  insert into public.training_plans (user_id, title, content)
  values (v_uid, v_src.title, '')
  returning id into v_new;

  for r in
    select pe.id, e.name, pe.note
    from public.plan_exercises pe
    join public.exercises e on e.id = pe.exercise_id
    where pe.plan_id = v_src.id
    order by pe.position, pe.id
  loop
    insert into public.exercises as e (user_id, name)
    values (v_uid, r.name)
    on conflict (user_id, lower(name)) do update set archived_at = null
    returning e.id into v_ex;

    insert into public.plan_exercises (plan_id, user_id, exercise_id, position, note)
    values (v_new, v_uid, v_ex, v_pos, r.note)
    returning id into v_slot;
    v_pos := v_pos + 1;

    for a in
      select ae.name, pa.position
      from public.plan_exercise_alternatives pa
      join public.exercises ae on ae.id = pa.exercise_id
      where pa.plan_exercise_id = r.id
      order by pa.position, pa.id
    loop
      insert into public.exercises as e (user_id, name)
      values (v_uid, a.name)
      on conflict (user_id, lower(name)) do update set archived_at = null
      returning e.id into v_alt;

      if v_alt <> v_ex then
        insert into public.plan_exercise_alternatives (plan_exercise_id, user_id, exercise_id, position)
        values (v_slot, v_uid, v_alt, a.position)
        on conflict do nothing;
      end if;
    end loop;
  end loop;

  if v_src.user_id <> v_uid then
    insert into public.plan_imports (plan_id, user_id)
    values (v_src.id, v_uid)
    on conflict do nothing;
  end if;

  return jsonb_build_object('ok', true, 'plan_id', v_new);
end $$;

revoke all on function public.import_plan(text) from public;
grant execute on function public.import_plan(text) to authenticated;


-- 5. Scalanie ćwiczeń przepina też alternatywy. Alternatywa równa
--    ćwiczeniu głównemu pozycji albo zdublowana w pozycji znika.
create or replace function public.merge_exercise(p_from text, p_into text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid  uuid := auth.uid();
  v_from text := btrim(p_from);
  v_into text := btrim(p_into);
  v_from_id uuid;
  v_into_id uuid;
  v_canon text;
  v_sets int;
  v_plans_removed int;
begin
  if v_uid is null then
    raise exception 'brak uwierzytelnienia' using errcode = '28000';
  end if;

  if v_from = '' or v_into = '' then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  if lower(v_from) = lower(v_into) then
    return jsonb_build_object('ok', false, 'reason', 'same');
  end if;

  select e.id, e.name into v_into_id, v_canon
  from public.exercises e
  where e.user_id = v_uid and lower(e.name) = lower(v_into);

  if v_into_id is null then
    return jsonb_build_object('ok', false, 'reason', 'target_not_found');
  end if;

  select e.id into v_from_id
  from public.exercises e
  where e.user_id = v_uid and lower(e.name) = lower(v_from);

  if v_from_id is null then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;

  -- 1. historia serii
  update public.training_sets ts
  set exercise_id = v_into_id
  where ts.user_id = v_uid and ts.exercise_id = v_from_id;
  get diagnostics v_sets = row_count;

  -- 2. jeden display_order na dzień dla scalonej grupy
  update public.training_sets ts
  set display_order = f.mo
  from (
    select ts2.date, min(ts2.display_order) as mo
    from public.training_sets ts2
    where ts2.user_id = v_uid and ts2.exercise_id = v_into_id
    group by ts2.date
  ) f
  where ts.user_id = v_uid
    and ts.exercise_id = v_into_id
    and ts.date = f.date
    and ts.display_order <> f.mo;

  -- 3. ulubione: gwiazdka przechodzi, jeśli miało ją którekolwiek z dwóch
  if exists (
    select 1 from public.favorite_exercises f
    where f.user_id = v_uid and f.exercise_id = v_into_id
  ) then
    delete from public.favorite_exercises f
    where f.user_id = v_uid and f.exercise_id = v_from_id;
  else
    update public.favorite_exercises f
    set exercise_id = v_into_id
    where f.user_id = v_uid and f.exercise_id = v_from_id;
  end if;

  -- 4. plany: zostaje wpis o najmniejszej position
  update public.plan_exercises pe
  set exercise_id = v_into_id
  where pe.user_id = v_uid and pe.exercise_id = v_from_id;

  with ranked as (
    select pe.id,
           row_number() over (partition by pe.plan_id order by pe.position, pe.id) as rn
    from public.plan_exercises pe
    where pe.user_id = v_uid and pe.exercise_id = v_into_id
  )
  delete from public.plan_exercises pe
  using ranked r
  where pe.id = r.id and r.rn > 1;
  get diagnostics v_plans_removed = row_count;

  -- 4b. alternatywy: najpierw usuń te, które po scaleniu byłyby duplikatem
  --     w pozycji albo samym ćwiczeniem głównym, potem przepnij resztę
  delete from public.plan_exercise_alternatives pa
  where pa.user_id = v_uid and pa.exercise_id = v_from_id
    and (exists (select 1 from public.plan_exercise_alternatives pa2
                 where pa2.plan_exercise_id = pa.plan_exercise_id
                   and pa2.exercise_id = v_into_id)
         or exists (select 1 from public.plan_exercises pe
                    where pe.id = pa.plan_exercise_id
                      and pe.exercise_id = v_into_id));

  update public.plan_exercise_alternatives pa
  set exercise_id = v_into_id
  where pa.user_id = v_uid and pa.exercise_id = v_from_id;

  delete from public.plan_exercise_alternatives pa
  using public.plan_exercises pe
  where pa.user_id = v_uid
    and pe.id = pa.plan_exercise_id
    and pa.exercise_id = pe.exercise_id;

  -- 5. słownik: źródło przestaje istnieć, cel wraca z archiwum
  delete from public.exercises e
  where e.user_id = v_uid and e.id = v_from_id;

  update public.exercises e
  set archived_at = null
  where e.user_id = v_uid and e.id = v_into_id and e.archived_at is not null;

  return jsonb_build_object(
    'ok', true, 'into', v_canon,
    'sets', v_sets, 'plans_removed', v_plans_removed
  );
end $$;

revoke all on function public.merge_exercise(text, text) from public, anon;
grant execute on function public.merge_exercise(text, text) to authenticated;

commit;

notify pgrst, 'reload schema';


-- Weryfikacja: ma zwrócić jeden wiersz z tabela = 1, kolumna = 1, klucze = 4.
select
  (select count(*) from information_schema.tables
   where table_schema = 'public' and table_name = 'plan_exercise_alternatives') as tabela,
  (select count(*) from information_schema.columns
   where table_schema = 'public' and table_name = 'training_sets'
     and column_name = 'plan_exercise_id') as kolumna,
  (select count(*) from pg_constraint
   where conname in ('plan_exercises_id_user_id_key',
                     'plan_exercise_alternatives_slot_fkey',
                     'plan_exercise_alternatives_exercise_fkey',
                     'training_sets_plan_exercise_fkey')) as klucze;
