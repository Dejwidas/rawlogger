export interface TrainingSet {
  id: string
  user_id: string
  exercise_id: string
  // Pozycja planu, z której seria pochodzi (do zamiany na alternatywę).
  plan_exercise_id: string | null
  // Do wyświetlania, z osadzonego exercises(name) przez flattenExercise.
  exercise_name: string
  date: string
  weight: number | null
  reps_arr: number[]
  set_type: 'weighted' | 'bw' | 'timed' | 'wt'
  bw_reps: number | null
  timed_seconds: number[] | null
  rest_note: string | null
  set_note: string | null
  created_at: string
  wt_seconds: number | null
  display_order: number | null
  // Z katalogu ćwiczeń i z withBodyweight (src/lib/volume.ts).
  bodyweight_factor?: number
  bw_kg?: number | null
}

export interface TrainingNote {
  id: string
  date: string
  note: string | null
  title: string | null
}