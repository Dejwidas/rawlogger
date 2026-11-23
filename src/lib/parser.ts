export type ParsedGroup =
  | { type: 'weighted'; weight: number; repsArr: number[] }
  | { type: 'bw'; reps: number }
  | { type: 'timed'; seconds: number[] }
  | { type: 'wt'; weight: number; seconds: number }

export interface ParsedSet {
  groups: ParsedGroup[]
  rest: string | null
}

function parseSingleGroup(raw: string): ParsedGroup | null {
  // Przecinek dziesiętny tylko między cyframi ("20,5"), bo "60s,55s" to lista czasów.
  raw = raw.trim().replace(/(\d),(\d)/g, '$1.$2')
  
	  // weighted-timed e.g. "10x20s" or "10*20s"
	const wtMatch = raw.match(/^(\d+(?:\.\d+)?)[x*×](\d+(?:\.\d+)?)s$/i)
	if (wtMatch) return { type:'wt', weight: parseFloat(wtMatch[1]), seconds: parseFloat(wtMatch[2]) }

  // timed comma-separated e.g. "60s,55s,45s"
  if (/^[\d.,s]+s$/i.test(raw.replace(/\s/g, ''))) {
    const times = raw.split(/[,，]/).map(t => {
      const m = t.trim().match(/^(\d+(?:\.\d+)?)s$/i)
      return m ? parseFloat(m[1]) : null
    })
    if (times.every(t => t !== null)) return { type:'timed', seconds: times as number[] }
  }

  // single time e.g. "60s"
  const tm = raw.match(/^(\d+(?:\.\d+)?)s$/i)
  if (tm) return { type:'timed', seconds:[parseFloat(tm[1])] }

  // weighted e.g. "100x5x5"
  if (/[x*×]/i.test(raw)) {
    const parts = raw.split(/[x*×]/i).map(p => p.trim()).filter(Boolean)
    if (parts.length < 2) return null
    const weight = parseFloat(parts[0])
    if (isNaN(weight)) return null
    const repsArr = parts.slice(1).map(Number)
    if (repsArr.some(isNaN)) return null
    return { type:'weighted', weight, repsArr }
  }

  // bodyweight e.g. "10"
  if (/^\d+$/.test(raw)) return { type:'bw', reps: parseInt(raw) }

  return null
}

export function parseSetStr(raw: string): ParsedSet | null {
  raw = raw.trim()
  let rest: string | null = null
  const rm = raw.match(/\(([^)]+)\)\s*$/)
  if (rm) { rest = rm[1].trim(); raw = raw.slice(0, rm.index!).trim() }
  // Spacje wokół x/*/× i przecinków oraz przed "s" nic nie znaczą:
  // "20 x 8 x 8" = "20x8x8", "60 s, 55 s" = "60s,55s". Pozostałe spacje
  // nadal rozdzielają grupy, np. "100x5 80x8".
  raw = raw.replace(/\s*([x*×,，])\s*/gi, '$1').replace(/(\d)\s+s\b/gi, '$1s')
  const groups = raw.split(/\s+/).map(parseSingleGroup)
  if (groups.some(g => g === null)) return null
  return { groups: groups as ParsedGroup[], rest }
}

export function groupLabel(g: ParsedGroup): string {
  if (g.type === 'timed')    return g.seconds.map(s => s+'s').join(' · ')
  if (g.type === 'bw')       return g.reps + ' powt.'
  if (g.type === 'wt')       return `${g.weight} kg × ${g.seconds}s`
  return `${g.weight} kg · ${g.repsArr.join('·')} powt.`
}

export function volOf(weight: number, repsArr: number[]): number {
  return repsArr.reduce((a, r) => a + r * weight, 0)
}

export function groupVolLabel(g: ParsedGroup): string {
  if (g.type === 'weighted') return g.repsArr.reduce((a,r)=>a+r*g.weight,0) + ' kg'
  if (g.type === 'timed')    return g.seconds.reduce((a,s)=>a+s,0) + 's'
  if (g.type === 'bw')       return g.reps + ' powt.'
  return ''
}
// Pola jednej serii w training_sets.
export interface SetFields {
  weight: number | null
  reps_arr: number[]
  set_type: ParsedGroup['type']
  bw_reps: number | null
  timed_seconds: number[] | null
  wt_seconds: number | null
}

// Rozbija wpis na osobne serie: "20x8x8" → dwie serie 20x8.
export function toSetRows(p: ParsedSet): SetFields[] {
  const rows: SetFields[] = []
  for (const g of p.groups) {
    if (g.type === 'weighted') {
      for (const reps of g.repsArr)
        rows.push({ weight: g.weight, reps_arr: [reps], set_type: 'weighted', bw_reps: null, timed_seconds: null, wt_seconds: null })
    } else {
      rows.push({
        weight: g.type === 'wt' ? g.weight : null,
        reps_arr: g.type === 'bw' ? [g.reps] : [],
        set_type: g.type,
        bw_reps: g.type === 'bw' ? g.reps : null,
        timed_seconds: g.type === 'timed' ? g.seconds : null,
        wt_seconds: g.type === 'wt' ? g.seconds : null,
      })
    }
  }
  return rows
}
