import { supabase } from '@/lib/supabase'

// Objętość serii, także z doliczoną masą ciała.
//
// Ćwiczenie ma w katalogu bodyweight_factor (0 = nie dolicza, 1 = cała masa).
// Seria dostaje bw_kg: masę ciała z dnia treningu × współczynnik, albo null.
// Dla własnych serii bw_kg dokleja withBodyweight, dla serii znajomego
// przychodzi gotowe z friend_training_day (ta sama reguła w SQL).

export interface BodyWeightEntry { date: string; weight: number }

interface SetLike {
  set_type: string
  weight: number | null
  reps_arr: number[] | null
  bw_reps: number | null
  timed_seconds?: number[] | null
  wt_seconds?: number | null
  bw_kg?: number | null
}

const sum = (a: number[] | null | undefined) => (a ?? []).reduce((s, n) => s + n, 0)
export const round1 = (n: number) => Math.round(n * 10) / 10

// Ostatni wpis z dnia treningu lub wcześniejszy, a gdy go nie ma,
// pierwszy późniejszy. entries posortowane rosnąco po dacie.
export function bodyWeightOn(entries: BodyWeightEntry[], date: string): number | null {
  let before: number | null = null
  for (const e of entries) {
    if (e.date <= date) before = e.weight
    else return before ?? e.weight
  }
  return before
}

export async function loadBodyWeights(): Promise<BodyWeightEntry[]> {
  const { data, error } = await supabase.from('body_weight').select('date, weight')
    .order('date', { ascending: true })
  if (error) console.error('load body weight failed', error)
  return (data ?? []) as BodyWeightEntry[]
}

// Masa doliczana przy danym współczynniku i dniu; null, gdy nie dolicza
// albo brak wpisów masy.
export function bwKgFor(factor: number | null | undefined, entries: BodyWeightEntry[], date: string): number | null {
  if (!factor || factor <= 0) return null
  const bw = bodyWeightOn(entries, date)
  return bw === null ? null : round1(bw * factor)
}

export function withBodyweight<T extends { date: string; bodyweight_factor?: number | null }>(
  sets: T[], entries: BodyWeightEntry[],
): (T & { bw_kg: number | null })[] {
  return sets.map(s => ({ ...s, bw_kg: bwKgFor(s.bodyweight_factor, entries, s.date) }))
}

// Ciężar łączny jednego powtórzenia: doczepiony + masa ciała.
export const totalLoad = (s: SetLike) => (s.weight ?? 0) + (s.bw_kg ?? 0)

// Powtórzenia serii liczonej w kg; pusta lista, gdy seria nie ma kilogramów.
export function kgReps(s: SetLike): number[] {
  if (s.set_type === 'weighted') return s.reps_arr ?? []
  if (s.set_type === 'bw' && s.bw_kg != null) return [s.bw_reps ?? s.reps_arr?.[0] ?? 0]
  return []
}

export const countsInKg = (s: SetLike) =>
  s.set_type === 'weighted' || (s.set_type === 'bw' && s.bw_kg != null)

export const setVolume = (s: SetLike) => round1(totalLoad(s) * sum(kgReps(s)))

// Objętość wszystkich serii jednego ćwiczenia w jednostce, jaką mają serie.
export function exerciseVolumeLabel(items: SetLike[]): string {
  if (items.some(countsInKg))
    return round1(items.reduce((a, s) => a + setVolume(s), 0)) + ' kg'
  if (items.some(s => s.set_type === 'wt'))
    return items.reduce((a, s) => a + (s.weight ?? 0) * (s.wt_seconds ?? 0), 0) + ' kg·s'
  if (items.some(s => s.set_type === 'timed'))
    return items.reduce((a, s) => a + sum(s.timed_seconds), 0) + 's'
  return items.reduce((a, s) => a + (s.bw_reps ?? s.reps_arr?.[0] ?? 0), 0) + ' powt.'
}
