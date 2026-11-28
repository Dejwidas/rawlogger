-- Objętość z masą ciała.
--
-- exercises.bodyweight_factor: jaką część masy ciała dolicza ćwiczenie
-- do każdego powtórzenia. 0 = nie dolicza (domyślnie), 1 = cała masa.
-- UI na razie ustawia tylko 0 albo 1; ułamki (np. 0.65 dla pompek)
-- będzie można dodać bez kolejnej migracji.
--
-- Masa ciała na dzień treningu: ostatni wpis z body_weight z tego dnia
-- lub wcześniejszy, a gdy go nie ma, pierwszy późniejszy. Tę samą regułę
-- stosuje klient (src/lib/volume.ts).
--
-- friend_training_day dostaje pole bw_kg w każdej serii: masa × współczynnik,
-- albo null, gdy ćwiczenie nie dolicza masy lub brak wpisów masy.
-- Znajomy widzi więc doliczoną masę ciała (zgoda użytkownika z 2026-11-02).

begin;

alter table public.exercises
  add column if not exists bodyweight_factor numeric(3,2) not null default 0;

alter table public.exercises
  drop constraint if exists exercises_bodyweight_factor_range;
alter table public.exercises
  add constraint exercises_bodyweight_factor_range
  check (bodyweight_factor >= 0 and bodyweight_factor <= 1);


create or replace function public.friend_training_day(p_friend uuid, p_date date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_bw numeric;
begin
  if not public.are_friends(auth.uid(), p_friend) then
    raise exception 'nie jesteście znajomymi' using errcode = '42501';
  end if;

  v_bw := coalesce(
    (select bw.weight from public.body_weight bw
      where bw.user_id = p_friend and bw.date <= p_date
      order by bw.date desc limit 1),
    (select bw.weight from public.body_weight bw
      where bw.user_id = p_friend and bw.date > p_date
      order by bw.date asc limit 1));

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'exercise_name', e.name,
      'set_type', ts.set_type,
      'weight', ts.weight,
      'reps_arr', ts.reps_arr,
      'bw_reps', ts.bw_reps,
      'timed_seconds', ts.timed_seconds,
      'wt_seconds', ts.wt_seconds,
      'bw_kg', case when e.bodyweight_factor > 0 and v_bw is not null
                    then round(v_bw * e.bodyweight_factor, 1) end
    ) order by ts.display_order nulls last, ts.created_at)
    from public.training_sets ts
    join public.exercises e on e.id = ts.exercise_id
    where ts.user_id = p_friend and ts.date = p_date
  ), '[]'::jsonb);
end $$;

commit;

notify pgrst, 'reload schema';
