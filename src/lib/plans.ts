import { supabase } from '@/lib/supabase'
import { WITH_NAME, flattenExercise } from '@/lib/exercises'
import type { TrainingSet } from '@/lib/types'

// Pozycja planu ma ćwiczenie główne i alternatywy (plan_exercise_alternatives).
// Seria uruchomiona z planu pamięta pozycję (training_sets.plan_exercise_id),
// więc w dzienniku można ją jeszcze zamienić na inne ćwiczenie z tej pozycji.

export interface ExerciseRef { id: string; name: string }
export interface PlanAlternative { id: string; plan_exercise_id: string; exercise_id: string; exercise_name: string; position: number }

export const EMPTY_SET = { set_type:'bw', weight:null, reps_arr:[], bw_reps:0, timed_seconds:null, wt_seconds:null }

// Podpowiedź do uruchomienia planu: ostatnia seria ćwiczenia z wcześniejszej
// sesji, w tym samym typie, ale z zerem powtórzeń lub sekund. Puste serie
// z poprzednich uruchomień planu nic nie mówią, więc są pomijane.
export async function lastSetHint(exerciseId: string, today: string) {
  const { data, error } = await supabase.from('training_sets')
    .select('set_type, weight, bw_reps, timed_seconds')
    .eq('exercise_id', exerciseId).lt('date', today)
    .order('date', { ascending:false }).order('created_at', { ascending:false })
    .limit(10)
  if (error) { console.error('last set hint failed', error); return null }
  const last = data?.find(s =>
    s.set_type === 'weighted' || s.set_type === 'wt' ? s.weight != null
    : s.set_type === 'timed' ? s.timed_seconds?.some((t: number) => t > 0)
    : (s.bw_reps ?? 0) > 0)
  if (!last) return null
  if (last.set_type === 'weighted') return { ...EMPTY_SET, set_type:'weighted', weight:last.weight, reps_arr:[0], bw_reps:null }
  if (last.set_type === 'wt')       return { ...EMPTY_SET, set_type:'wt', weight:last.weight, wt_seconds:0, bw_reps:null }
  if (last.set_type === 'timed')    return { ...EMPTY_SET, set_type:'timed', timed_seconds:[0], bw_reps:null }
  return null
}

// Seria wstawiona przy uruchomieniu planu, jeszcze niewykonana.
export function isPlaceholderSet(s: Pick<TrainingSet, 'set_type' | 'reps_arr' | 'bw_reps' | 'timed_seconds' | 'wt_seconds'>) {
  if (s.set_type === 'weighted') return (s.reps_arr ?? []).every(r => !r)
  if (s.set_type === 'timed')    return (s.timed_seconds ?? []).every(t => !t)
  if (s.set_type === 'wt')       return !s.wt_seconds
  return !s.bw_reps
}

// Alternatywy pozycji planu, pogrupowane po pozycji i posortowane.
export async function loadAlternatives(planExerciseIds: string[]): Promise<Map<string, PlanAlternative[]>> {
  const out = new Map<string, PlanAlternative[]>()
  if (planExerciseIds.length === 0) return out
  const { data, error } = await supabase.from('plan_exercise_alternatives')
    .select('id, plan_exercise_id, exercise_id, position, exercises(name)')
    .in('plan_exercise_id', planExerciseIds)
    .order('position').order('created_at')
  if (error) throw error
  for (const row of data ?? []) {
    const alt = { ...flattenExercise(row) } as PlanAlternative
    out.set(alt.plan_exercise_id, [...(out.get(alt.plan_exercise_id) ?? []), alt])
  }
  return out
}

// Ćwiczenia do wyboru w pozycji planu: najpierw główne, potem alternatywy.
// Pozycje bez alternatyw są pomijane, bo nie ma czego zamieniać.
export async function loadSlotOptions(planExerciseIds: string[]): Promise<Map<string, ExerciseRef[]>> {
  const out = new Map<string, ExerciseRef[]>()
  if (planExerciseIds.length === 0) return out
  const [{ data, error }, alts] = await Promise.all([
    supabase.from('plan_exercises').select('id, exercise_id, exercises(name)').in('id', planExerciseIds),
    loadAlternatives(planExerciseIds),
  ])
  if (error) throw error
  for (const slot of data ?? []) {
    const list = alts.get(slot.id)
    if (!list?.length) continue
    const main = flattenExercise(slot)
    out.set(slot.id, [{ id: main.exercise_id, name: main.exercise_name }, ...list.map(a => ({ id: a.exercise_id, name: a.exercise_name }))])
  }
  return out
}

// Zamienia ćwiczenie w dzienniku na inne z tej samej pozycji planu.
// Jeśli seria to wciąż pusta podpowiedź z planu, dostaje podpowiedź
// dla nowego ćwiczenia; wykonane serie tylko zmieniają ćwiczenie.
// Zwraca nowe wiersze grupy.
export async function swapLoggedExercise(group: TrainingSet[], planExerciseId: string, toExerciseId: string): Promise<TrainingSet[]> {
  const ids = group.map(s => s.id)
  const { user_id, date, display_order } = group[0]

  if (group.every(isPlaceholderSet)) {
    const hint = await lastSetHint(toExerciseId, date)
    const { data, error } = await supabase.from('training_sets')
      .insert({ user_id, date, exercise_id: toExerciseId, plan_exercise_id: planExerciseId, display_order,
        ...(hint ?? EMPTY_SET), rest_note: null, set_note: null })
      .select(WITH_NAME).single()
    if (error) throw error
    const { error: delError } = await supabase.from('training_sets').delete().in('id', ids)
    if (delError) throw delError
    return [flattenExercise(data)]
  }

  const { data, error } = await supabase.from('training_sets')
    .update({ exercise_id: toExerciseId }).in('id', ids).select(WITH_NAME)
  if (error) throw error
  return (data ?? []).map(flattenExercise)
}
