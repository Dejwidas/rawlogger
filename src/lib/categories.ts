import { supabase } from '@/lib/supabase'

// Kategorie ćwiczeń (partie mięśniowe). Ćwiczenie ma najwyżej jedną;
// bez kategorii trafia do „Pozostałe”, której nie ma w bazie.

export interface Category { id: string; name: string; position: number }

export const OTHER_KEY = 'other'
export const OTHER_LABEL = 'Pozostałe'
export const CATEGORY_NAME_MAX = 40

export interface CategoryGroup<T> { key: string; name: string; items: T[] }

export async function loadCategories(): Promise<Category[]> {
  const { data, error } = await supabase.from('exercise_categories')
    .select('id, name, position').order('position').order('created_at')
  if (error) throw error
  return data ?? []
}

// Kategoria aktywnych ćwiczeń, po nazwie ćwiczenia.
export async function loadExerciseCategoryIds(): Promise<Map<string, string | null>> {
  const { data, error } = await supabase.from('exercises').select('name, category_id').is('archived_at', null)
  if (error) throw error
  return new Map((data ?? []).map((e: any) => [e.name as string, (e.category_id ?? null) as string | null]))
}

// Grupuje w kolejności kategorii, „Pozostałe” na końcu, bez pustych grup.
// Kolejność wewnątrz grupy zostaje taka, jak w items.
export function groupByCategory<T>(
  items: T[], nameOf: (item: T) => string, categoryOf: Map<string, string | null>, categories: Category[],
): CategoryGroup<T>[] {
  const known = new Set(categories.map(c => c.id))
  const groups: CategoryGroup<T>[] = [
    ...categories.map(c => ({ key: c.id, name: c.name, items: [] as T[] })),
    { key: OTHER_KEY, name: OTHER_LABEL, items: [] as T[] },
  ]
  const byKey = new Map(groups.map(g => [g.key, g]))
  for (const item of items) {
    const id = categoryOf.get(nameOf(item))
    byKey.get(id && known.has(id) ? id : OTHER_KEY)!.items.push(item)
  }
  return groups.filter(g => g.items.length > 0)
}

export async function setExerciseCategory(userId: string, exerciseName: string, categoryId: string | null) {
  const { error } = await supabase.from('exercises').update({ category_id: categoryId })
    .eq('user_id', userId).eq('name', exerciseName)
  if (error) throw error
}

export async function addCategory(userId: string, name: string, position: number): Promise<Category> {
  const { data, error } = await supabase.from('exercise_categories')
    .insert({ user_id: userId, name, position }).select('id, name, position').single()
  if (error) throw error
  return data
}

export async function renameCategory(id: string, name: string) {
  const { error } = await supabase.from('exercise_categories').update({ name }).eq('id', id)
  if (error) throw error
}

// Ćwiczenia z usuniętej kategorii przechodzą do „Pozostałe” (klucz obcy).
export async function deleteCategory(id: string) {
  const { error } = await supabase.from('exercise_categories').delete().eq('id', id)
  if (error) throw error
}

// Zapisuje kolejność jako gęste pozycje 0..n-1.
export async function saveCategoryOrder(ordered: Category[]) {
  const results = await Promise.all(ordered.map((c, i) =>
    supabase.from('exercise_categories').update({ position: i }).eq('id', c.id)))
  const failed = results.find(r => r.error)
  if (failed) throw failed.error
}

// Komunikat dla użytkownika z błędu zapisu kategorii.
export function categoryErrorText(e: any): string {
  if (e?.code === '23505') return 'Taka kategoria już istnieje.'
  if (e?.code === '23514') return `Nazwa kategorii musi mieć od 1 do ${CATEGORY_NAME_MAX} znaków.`
  return e?.message ?? 'nieznany błąd'
}
