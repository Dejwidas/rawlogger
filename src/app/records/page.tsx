'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { WITH_NAME_INNER, flattenExercise, loadActiveExerciseNames, loadFavoriteNames } from '@/lib/exercises'
import Nav from '@/components/Nav'
import { countsInKg, kgReps, loadBodyWeights, setVolume, totalLoad, withBodyweight } from '@/lib/volume'

const T = { bg:'#0e0e0e',surface:'#181818',surface2:'#222',border:'#2a2a2a',border2:'#383838',text:'#e8e8e8',muted:'#555',muted2:'#888',accent:'#c8f135' }
const card: React.CSSProperties = { background:T.surface, border:`1px solid ${T.border}`, borderRadius:10, padding:'14px 16px', marginBottom:10 }
const inp: React.CSSProperties = { width:'100%', background:T.surface2, border:`1px solid ${T.border2}`, borderRadius:7, padding:'8px 10px', fontSize:13, color:T.text, fontFamily:'monospace', outline:'none', boxSizing:'border-box' }
const lbl: React.CSSProperties = { fontSize:11, color:T.muted2, marginBottom:4, letterSpacing:'0.04em', textTransform:'uppercase' as const }
const fmtDate = (s: string) => { const [y,m,d]=s.split('-'); return `${d}.${m}.${y}` }
const sumReps = (arr: number[] | null | undefined) => (arr ?? []).reduce((s, n) => s + n, 0)

// "20 + 82 MC" przy masie ciała, "100" bez niej.
const loadText = (r: any) => r.bw_kg == null ? `${r.weight}` : `${r.weight ?? 0} + ${r.bw_kg} MC`

const DEFAULT_RECORD_COUNT = 5

function RecordSection({
  title, valueUnit, items, showAll, onToggle,
}: {
  title: string
  // weight: doczepiony ciężar, total: z masą ciała, volume: objętość serii
  valueUnit: 'weight' | 'total' | 'volume'
  items: any[]
  showAll: boolean
  onToggle: () => void
}) {
  const visible = showAll ? items : items.slice(0, DEFAULT_RECORD_COUNT)
  const hidden = items.length - DEFAULT_RECORD_COUNT

  return (
    <div style={card}>
      <div style={{ fontSize:11, color:T.muted2, textTransform:'uppercase', letterSpacing:'0.04em', marginBottom:12 }}>{title}</div>

      {items.length === 0 && (
        <p style={{ fontSize:12, color:T.muted }}>Brak danych.</p>
      )}

      {items.length > 0 && (
        <>
          <div style={{ display:'flex', justifyContent:'space-between', fontSize:10, color:T.muted, marginBottom:6, paddingBottom:6, borderBottom:`1px solid ${T.border}` }}>
            <span>MIEJSCE · DATA</span>
            <span>{valueUnit === 'volume' ? 'OBJĘTOŚĆ' : 'CIĘŻAR'}</span>
          </div>
          {visible.map((r, i) => {
            const reps = kgReps(r)
            const value = valueUnit === 'weight' ? r.weight : valueUnit === 'total' ? totalLoad(r) : setVolume(r)
            return (
              <div key={r.id} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'9px 0', borderBottom:`1px solid ${T.border}`, fontSize:12 }}>
                <div style={{ display:'flex', alignItems:'baseline', gap:10 }}>
                  <span style={{ fontSize:13, fontWeight:700, color:i===0?T.accent:T.muted, fontFamily:'monospace', minWidth:18 }}>#{i+1}</span>
                  <div>
                    <span style={{ color:T.text, fontFamily:'monospace' }}>{fmtDate(r.date)}</span>
                    <span style={{ display:'block', fontSize:10, color:T.muted, marginTop:2, fontFamily:'monospace' }}>
                      {valueUnit === 'weight' ? `×${reps.join('·')} powt.`
                        : valueUnit === 'total' ? `${loadText(r)} kg × ${reps.join('·')} powt.`
                        : `${loadText(r)} kg × ${sumReps(reps)} powt.`}
                    </span>
                  </div>
                </div>
                <span style={{ color:i===0?T.accent:T.text, fontWeight:700, fontSize:15, fontFamily:'monospace' }}>{value} kg</span>
              </div>
            )
          })}
          {hidden > 0 && (
            <button
              style={{ background:'transparent', color:T.muted2, border:`1px solid ${T.border2}`, borderRadius:7, padding:'7px 16px', fontSize:12, cursor:'pointer', fontFamily:'inherit', width:'100%', marginTop:10 }}
              onClick={onToggle}
            >
              {showAll ? 'Pokaż mniej' : `Pokaż więcej (+${hidden})`}
            </button>
          )}
        </>
      )}
    </div>
  )
}

export default function RecordsPage() {
  const router = useRouter()
  const [email, setEmail]         = useState('')
  const [exercises, setExercises] = useState<string[]>([])
  const [favorites, setFavorites] = useState<string[]>([])
  const [q, setQ]                 = useState('')
  const [from, setFrom]           = useState('')
  const [to, setTo]               = useState('')
  const [acOpen, setAcOpen]       = useState(false)
  const [results, setResults]     = useState<any[]|null>(null)
  const [showFavOnly, setShowFavOnly] = useState(false)

  // Dwie kategorie rekordów dla wybranego ćwiczenia
  const [weightResults, setWeightResults] = useState<any[]|null>(null)
  const [volumeResults, setVolumeResults] = useState<any[]|null>(null)
  // Ćwiczenie z masą ciała: osobno ciężar łączny i doczepiony.
  const [totalResults, setTotalResults]   = useState<any[]|null>(null)
  const [showAllTotal, setShowAllTotal]   = useState(false)
  const [showAllWeight, setShowAllWeight] = useState(false)
  const [showAllVolume, setShowAllVolume] = useState(false)

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) { router.replace('/login'); return }
      setEmail(session.user.email ?? '')
      setExercises(await loadActiveExerciseNames())
      const favs = await loadFavoriteNames()
      setFavorites(favs)
      if (favs.length > 0) await loadFavoriteRecords(favs)
    })
  }, [])

  async function loadFavoriteRecords(favs: string[]) {
    const allResults: any[] = []
    for (const fav of favs) {
      const { data } = await supabase.from('training_sets').select(WITH_NAME_INNER)
        .ilike('exercises.name', fav).order('weight', { ascending:false }).limit(1)
      if (data?.[0]) allResults.push(flattenExercise(data[0]))
    }
    allResults.sort((a, b) => b.weight - a.weight)
    setResults(allResults)
  }

  async function search() {
    if (showFavOnly && favorites.length > 0) {
      // search only within favorites — top ciężar per ulubione ćwiczenie
      const favResults: any[] = []
      for (const fav of favorites) {
        let q2 = supabase.from('training_sets').select(WITH_NAME_INNER).ilike('exercises.name', fav).order('weight', { ascending:false }).limit(1)
        if (from) q2 = q2.gte('date', from)
        if (to)   q2 = q2.lte('date', to)
        const { data } = await q2
        if (data?.[0]) favResults.push(flattenExercise(data[0]))
      }
      favResults.sort((a, b) => b.weight - a.weight)
      setResults(favResults)
      setWeightResults(null)
      setTotalResults(null)
      setVolumeResults(null)
      return
    }

    if (q.trim()) {
      // konkretne ćwiczenie -> dwie kategorie: najwyższy ciężar i najwyższa objętość
      let query = supabase.from('training_sets').select(WITH_NAME_INNER).ilike('exercises.name', q.trim())
      if (from) query = query.gte('date', from)
      if (to)   query = query.lte('date', to)
      const [{ data, error }, bws] = await Promise.all([query.limit(500), loadBodyWeights()])
      if (error) console.error('records search failed', error)
      const rows = withBodyweight((data ?? []).map(flattenExercise), bws)
      const kgRows = rows.filter(countsInKg)
      const hasBw = rows.some(r => (r.bodyweight_factor ?? 0) > 0)

      setWeightResults(rows.filter(r => r.set_type === 'weighted').sort((a, b) => b.weight - a.weight))
      setTotalResults(hasBw ? [...kgRows].sort((a, b) => totalLoad(b) - totalLoad(a)) : null)
      setVolumeResults([...kgRows].sort((a, b) => setVolume(b) - setVolume(a)))
      setShowAllWeight(false)
      setShowAllTotal(false)
      setShowAllVolume(false)
      setResults(null)
      return
    }

    // brak ćwiczenia -> ogólny przegląd top 5 po ciężarze (jak dotychczas)
    let query = supabase.from('training_sets').select(WITH_NAME_INNER).order('weight', { ascending:false }).limit(5)
    if (from) query = query.gte('date', from)
    if (to)   query = query.lte('date', to)
    const { data } = await query
    setResults((data ?? []).map(flattenExercise))
    setWeightResults(null)
    setTotalResults(null)
    setVolumeResults(null)
  }

  const acMatches = q.trim() ? exercises.filter(e => e.toLowerCase().includes(q.toLowerCase())) : []
  const b = (primary: boolean, extra: React.CSSProperties = {}): React.CSSProperties => ({
    background: primary ? T.accent : 'transparent', color: primary ? '#111' : T.muted2,
    border: `1px solid ${primary ? T.accent : T.border2}`, borderRadius:7, padding:'7px 16px',
    fontSize:12, cursor:'pointer', fontFamily:'inherit', fontWeight: primary ? 600 : 400, ...extra
  })

  return (
    <div style={{ background:T.bg, minHeight:'100vh', color:T.text }}>
      <Nav />
      <div style={{ maxWidth:720, margin:'0 auto', padding:'0 0.5rem 2rem' }}>
        <div style={card}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12 }}>
            <div style={{ fontSize:11, color:T.muted2, textTransform:'uppercase', letterSpacing:'0.04em' }}>Rekordy</div>
            <button style={b(showFavOnly, { padding:'4px 12px', fontSize:11, borderRadius:99 })}
              onClick={() => { setShowFavOnly(!showFavOnly); setResults(null); setWeightResults(null); setTotalResults(null); setVolumeResults(null) }}>
              ★ ulubione
            </button>
          </div>

          <div style={lbl}>Ćwiczenie (opcjonalnie)</div>
          <div style={{ position:'relative', marginBottom:10, marginTop:4 }}>
            <input style={inp} value={q} onChange={e => { setQ(e.target.value); setAcOpen(true) }}
              placeholder="Wszystkie lub wpisz nazwę..." autoComplete="off"
              onKeyDown={e => { if (e.key==='Enter') search(); if (e.key==='Escape') setAcOpen(false) }} />
            {acOpen && acMatches.length > 0 && (
              <div style={{ position:'absolute', top:'100%', left:0, right:0, background:T.surface, border:`1px solid ${T.border2}`, borderRadius:7, zIndex:10, maxHeight:140, overflowY:'auto' }}>
                {acMatches.map(m => (
                  <div key={m} onMouseDown={() => { setQ(m); setAcOpen(false) }}
                    style={{ padding:'8px 10px', fontSize:12, cursor:'pointer', color:T.text, fontFamily:'monospace' }}
                    onMouseEnter={e => (e.currentTarget.style.background = T.surface2)}
                    onMouseLeave={e => (e.currentTarget.style.background = '')}>{m}</div>
                ))}
              </div>
            )}
          </div>
          <div style={lbl}>Zakres dat (opcjonalnie)</div>
          <div style={{ display:'flex', gap:8, marginBottom:14, marginTop:4, flexWrap:'wrap' }}>
            <input type="date" value={from} onChange={e => setFrom(e.target.value)} style={{ ...inp, flex:1 }} />
            <input type="date" value={to}   onChange={e => setTo(e.target.value)}   style={{ ...inp, flex:1 }} />
          </div>
          <button style={{ ...b(true), marginBottom:16 }} onClick={search}>Szukaj</button>

          {weightResults === null && results !== null && results.length === 0 && (
            <p style={{ fontSize:12, color:T.muted }}>Brak danych.</p>
          )}
          {weightResults === null && results && results.length > 0 && (
            <>
              <div style={{ display:'flex', justifyContent:'space-between', fontSize:10, color:T.muted, marginBottom:6, paddingBottom:6, borderBottom:`1px solid ${T.border}` }}>
                <span>MIEJSCE · ĆWICZENIE</span><span>CIĘŻAR</span>
              </div>
              {results.map((r, i) => (
                <div key={r.id} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'9px 0', borderBottom:`1px solid ${T.border}`, fontSize:12 }}>
                  <div style={{ display:'flex', alignItems:'baseline', gap:10 }}>
                    <span style={{ fontSize:13, fontWeight:700, color:i===0?T.accent:T.muted, fontFamily:'monospace', minWidth:18 }}>#{i+1}</span>
                    <div>
                      <span style={{ color:T.text }}>{r.exercise_name}</span>
                      <span style={{ display:'block', fontSize:10, color:T.muted, marginTop:2, fontFamily:'monospace' }}>
                        {fmtDate(r.date)} · ×{r.reps_arr?.join('·')} powt.
                      </span>
                    </div>
                  </div>
                  <span style={{ color:i===0?T.accent:T.text, fontWeight:700, fontSize:15, fontFamily:'monospace' }}>{r.weight} kg</span>
                </div>
              ))}
            </>
          )}
        </div>

        {weightResults !== null && (
          <>
            {totalResults !== null && (
              <RecordSection
                title="Najwyższy ciężar łączny (z masą ciała)"
                valueUnit="total"
                items={totalResults}
                showAll={showAllTotal}
                onToggle={() => setShowAllTotal(v => !v)}
              />
            )}
            <RecordSection
              title={totalResults !== null ? 'Najwyższy doczepiony ciężar' : 'Najwyższy ciężar (1RM)'}
              valueUnit="weight"
              items={weightResults}
              showAll={showAllWeight}
              onToggle={() => setShowAllWeight(v => !v)}
            />
            <RecordSection
              title="Najwyższa objętość"
              valueUnit="volume"
              items={volumeResults ?? []}
              showAll={showAllVolume}
              onToggle={() => setShowAllVolume(v => !v)}
            />
          </>
        )}
      </div>
    </div>
  )
}
