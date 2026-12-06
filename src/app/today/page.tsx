'use client'
import { useEffect, useState, useCallback } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { WITH_NAME, ensureExercise, flattenExercise, loadActiveExerciseNames, loadBodyweightFactors, loadFavoriteNames, normalizeExerciseName, setFavorite } from '@/lib/exercises'
import { parseSetStr, toSetRows, groupLabel } from '@/lib/parser'
import { bwKgFor, countsInKg, exerciseVolumeLabel, loadBodyWeights, withBodyweight, type BodyWeightEntry } from '@/lib/volume'
import { loadSlotOptions, swapLoggedExercise, type ExerciseRef } from '@/lib/plans'
import type { TrainingSet } from '@/lib/types'
import Nav from '@/components/Nav'
import { actionBtn } from '@/lib/ui'

const T = { bg:'#0e0e0e',surface:'#181818',surface2:'#222',border:'#2a2a2a',border2:'#383838',text:'#e8e8e8',muted:'#555',muted2:'#888',accent:'#c8f135',danger:'#ff4444' }
const card: React.CSSProperties = { background:T.surface, border:`1px solid ${T.border}`, borderRadius:10, padding:'14px 16px', marginBottom:10 }
const inp: React.CSSProperties = { width:'100%', background:T.surface2, border:`1px solid ${T.border2}`, borderRadius:7, padding:'8px 10px', fontSize:13, color:T.text, fontFamily:'monospace', outline:'none', boxSizing:'border-box' }
const lbl: React.CSSProperties = { fontSize:11, color:T.muted2, marginBottom:4, letterSpacing:'0.04em', textTransform:'uppercase' as const }
const b = (primary: boolean, extra: React.CSSProperties = {}): React.CSSProperties => ({ background:primary?T.accent:'transparent', color:primary?'#111':T.muted2, border:`1px solid ${primary?T.accent:T.border2}`, borderRadius:7, padding:'7px 16px', fontSize:12, cursor:'pointer', fontWeight:primary?600:400, fontFamily:'inherit', ...extra })
const tag: React.CSSProperties = { display:'inline-block', background:'#222', border:'1px solid #2a2a2a', borderRadius:4, padding:'1px 7px', margin:'2px', fontSize:11, color:'#888', fontFamily:'monospace' }

const todayStr = () => new Date().toISOString().slice(0,10)

export default function TodayPage() {
  const router = useRouter()
  const [email, setEmail]           = useState('')
  const [userId, setUserId]         = useState('')
  const [sets, setSets]             = useState<TrainingSet[]>([])
  const [exercises, setExercises]   = useState<string[]>([])
  const [favorites, setFavorites]   = useState<string[]>([])
  const [dayNote, setDayNote]       = useState('')
  const [dayTitle, setDayTitle]     = useState('')
  const [exName, setExName]         = useState('')
  const [setStr, setSetStr]         = useState('')
  const [acOpen, setAcOpen]         = useState(false)
  const [parseErr, setParseErr]     = useState('')
  const [saving, setSaving]         = useState(false)
  const [editId, setEditId]         = useState<string|null>(null)
  const [editVal, setEditVal]       = useState('')
  const [inlineEx, setInlineEx]     = useState<string|null>(null)
  const [inlineVal, setInlineVal]   = useState('')
  const [showHelp, setShowHelp]     = useState(false)
  const [groupOrder, setGroupOrder] = useState<string[]>([])
  const [noteStatus, setNoteStatus] = useState<{ ok: boolean, msg: string } | null>(null)
  const [bodyWeights, setBodyWeights] = useState<BodyWeightEntry[]>([])
  const [bwFactors, setBwFactors]     = useState<Map<string, number>>(new Map())
  // Ćwiczenia do zamiany dla serii z planu, po pozycji planu.
  const [slotOptions, setSlotOptions] = useState<Map<string, ExerciseRef[]>>(new Map())
  const [swapFor, setSwapFor]         = useState<string|null>(null)
  const [swapErr, setSwapErr]         = useState<{ name: string, text: string } | null>(null)
  const today = todayStr()

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) { router.replace('/login'); return }
      setEmail(session.user.email ?? '')
      setUserId(session.user.id)
      const { data: setsData } = await supabase.from('training_sets').select(WITH_NAME).eq('date', today)
        .order('display_order', { ascending: true, nullsFirst: false })
        .order('created_at', { ascending: true })
      const rows = (setsData ?? []).map(flattenExercise)
      setSets(rows)
      const order: string[] = []
      rows.forEach((s: any) => { if (!order.includes(s.exercise_name)) order.push(s.exercise_name) })
      setGroupOrder(order)
      const slotIds = [...new Set(rows.map((s: TrainingSet) => s.plan_exercise_id).filter((id): id is string => !!id))]
      loadSlotOptions(slotIds).then(setSlotOptions)
        .catch(e => console.error('load plan alternatives failed', e))
      setExercises(await loadActiveExerciseNames())
      const { data: noteData } = await supabase.from('training_notes').select('note, title').eq('date', today).maybeSingle()
      setDayNote(noteData?.note ?? '')
      setDayTitle(noteData?.title ?? '')
      setFavorites(await loadFavoriteNames())
      const [bws, factors] = await Promise.all([loadBodyWeights(), loadBodyweightFactors()])
      setBodyWeights(bws); setBwFactors(factors)
    })
  }, [])

  useEffect(() => {
    const handler = (e: MouseEvent | TouchEvent) => {
      const ac = document.getElementById('ac-dropdown')
      if (ac && ac.contains(e.target as Node)) return
      setAcOpen(false)
    }
    document.addEventListener('touchstart', handler)
    document.addEventListener('mousedown', handler)
    return () => {
      document.removeEventListener('touchstart', handler)
      document.removeEventListener('mousedown', handler)
    }
  }, [])

  const parsed    = setStr.trim() ? parseSetStr(setStr) : null
  const acMatches = exName.trim() ? exercises.filter(e => e.toLowerCase().includes(exName.toLowerCase())) : []

  // Podgląd wpisu przeliczony tak samo jak zapisane serie, z masą ciała.
  const previewSets = parsed ? toSetRows(parsed).map(f => ({ ...f, bw_kg: bwKgFor(bwFactors.get(normalizeExerciseName(exName)), bodyWeights, today) })) : []

  const grouped: Record<string, TrainingSet[]> = {}
  withBodyweight(sets, bodyWeights).forEach(s => {
    if (!grouped[s.exercise_name]) grouped[s.exercise_name] = []
    grouped[s.exercise_name].push(s)
  })

  // Wszystkie serie jednego ćwiczenia w danym dniu dzielą display_order równy
  // pozycji ćwiczenia w groupOrder — tak samo numeruje moveGroup.
  function orderFor(name: string) {
    const idx = groupOrder.indexOf(name)
    return idx === -1 ? groupOrder.length : idx
  }

  async function handleAdd() {
    if (!exName.trim()) { setParseErr('Wpisz nazwę ćwiczenia'); return }
    if (!parsed) { setParseErr('Nieprawidłowy format. Przykład: 100x5x5 lub 80x8'); return }
    setParseErr(''); setSaving(true)
    let exId: string, exCanonical: string
    try {
      ({ id: exId, name: exCanonical } = await ensureExercise(normalizeExerciseName(exName)))
    } catch (err: any) {
      console.error('ensure_exercise failed', err)
      setParseErr(`Nie zapisano: ${err.message}`); setSaving(false)
      return
    }
    const displayOrder = orderFor(exCanonical)
    for (const f of toSetRows(parsed)) {
      const row = { user_id: userId, exercise_id: exId, date: today, ...f, rest_note: parsed.rest, set_note: null, display_order: displayOrder }
      const { data, error } = await supabase.from('training_sets').insert(row).select(WITH_NAME).single()
      if (!error && data) setSets(prev => [...prev, flattenExercise(data)])
    }
    setExercises(prev => prev.includes(exCanonical) ? prev : [...prev, exCanonical].sort())
    setGroupOrder(prev => prev.includes(exCanonical) ? prev : [...prev, exCanonical])
    setSetStr(''); setExName(''); setSaving(false)
  }

  async function handleInlineAdd(name: string) {
    const p = parseSetStr(inlineVal)
    if (!p) return
    const exId = sets.find(s => s.exercise_name === name)?.exercise_id
    if (!exId) return
    const displayOrder = orderFor(name)
    for (const f of toSetRows(p)) {
      const row = { user_id: userId, exercise_id: exId, date: today, ...f, rest_note: p.rest, set_note: null, display_order: displayOrder }
      const { data, error } = await supabase.from('training_sets').insert(row).select(WITH_NAME).single()
      if (!error && data) setSets(prev => [...prev, flattenExercise(data)])
    }
    setGroupOrder(prev => prev.includes(name) ? prev : [...prev, name])
    setInlineEx(null); setInlineVal('')
  }

  // Edycja może rozbić serię na kilka: "20x8x8" nadpisuje edytowaną
  // pierwszą serią 20x8, a resztę dopisuje jako nowe serie.
  async function handleEditSave(item: TrainingSet) {
    const p = parseSetStr(editVal)
    if (!p) return
    const [first, ...more] = toSetRows(p)
    const { error } = await supabase.from('training_sets').update(first).eq('id', item.id)
    if (error) { console.error('edit set failed', error); return }
    setSets(prev => prev.map(s => s.id === item.id ? { ...s, ...first } : s))
    for (const f of more) {
      const row = { user_id: userId, exercise_id: item.exercise_id, date: today, ...f, rest_note: p.rest ?? item.rest_note, set_note: null, display_order: item.display_order }
      const { data, error } = await supabase.from('training_sets').insert(row).select(WITH_NAME).single()
      if (!error && data) setSets(prev => [...prev, flattenExercise(data)])
    }
    setEditId(null)
  }

  async function removeSet(id: string) {
    await supabase.from('training_sets').delete().eq('id', id)
    setSets(prev => prev.filter(s => s.id !== id))
  }
  
async function moveGroup(exN: string, dir: -1 | 1) {
  const idx = groupOrder.indexOf(exN)
  const newIdx = idx + dir
  if (newIdx < 0 || newIdx >= groupOrder.length) return
  const updated = [...groupOrder]
  updated.splice(idx, 1)
  updated.splice(newIdx, 0, exN)
  setGroupOrder(updated)
  for (let i = 0; i < updated.length; i++) {
    const exId = sets.find(s => s.exercise_name === updated[i])?.exercise_id
    if (!exId) continue
    await supabase.from('training_sets')
      .update({ display_order: i })
      .eq('user_id', userId)
      .eq('exercise_id', exId)
      .eq('date', today)
  }
}

  // Zamiana ćwiczenia z planu na inne z tej samej pozycji (np. sztanga → hantle).
  async function swapExercise(fromName: string, planExerciseId: string, to: ExerciseRef) {
    if (groupOrder.includes(to.name)) {
      setSwapErr({ name: fromName, text: `„${to.name}” już jest dziś w dzienniku.` })
      return
    }
    setSwapErr(null)
    const group = sets.filter(s => s.exercise_name === fromName)
    try {
      const rows = await swapLoggedExercise(group, planExerciseId, to.id)
      const oldIds = new Set(group.map(s => s.id))
      setSets(prev => [...prev.filter(s => !oldIds.has(s.id)), ...rows])
      setGroupOrder(prev => prev.map(n => n === fromName ? to.name : n))
      setSwapFor(null)
    } catch (e: any) {
      console.error('swap exercise failed', e)
      setSwapErr({ name: fromName, text: `Nie zamieniono: ${e.message}` })
    }
  }

  async function toggleFavorite(name: string) {
    if (favorites.includes(name)) {
      await setFavorite(userId, name, false)
      setFavorites(prev => prev.filter(f => f !== name))
    } else {
      await setFavorite(userId, name, true)
      setFavorites(prev => [...prev, name].sort())
    }
  }

  const saveDayData = useCallback(async (note: string, title: string) => {
    if (!userId) { setNoteStatus({ ok:false, msg:'Sesja jeszcze się ładuje — spróbuj za chwilę.' }); return }
    setNoteStatus({ ok:true, msg:'Zapisywanie...' })
    const { error } = await supabase.from('training_notes').upsert(
      { user_id: userId, date: today, note, title, updated_at: new Date().toISOString() },
      { onConflict: 'user_id,date' }
    )
    if (error) {
      console.error('training_notes upsert failed', error)
      setNoteStatus({ ok:false, msg:`Nie zapisano: ${error.message}${error.code ? ` [${error.code}]` : ''}` })
    } else {
      setNoteStatus({ ok:true, msg:'Zapisano' })
    }
  }, [userId, today])

  const d = new Date()
  const dateLabel = d.toLocaleDateString('pl-PL', { weekday:'long', year:'numeric', month:'long', day:'numeric' })

  return (
    <div style={{ background:T.bg, minHeight:'100vh', color:T.text }}>
      <Nav />
      <div style={{ maxWidth:720, margin:'0 auto', padding:'0 0.5rem 2rem' }}>

        <div style={card}>
          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:14 }}>
            <div>
              <span style={{ fontSize:13, color:T.muted2 }}>{dateLabel}</span>
              {dayTitle && <span style={{ fontSize:12, color:T.accent, marginLeft:8, fontStyle:'italic' }}>{dayTitle}</span>}
            </div>
            <div style={{ display:'flex', alignItems:'center', gap:8 }}>
              <input value={dayTitle} onChange={e => setDayTitle(e.target.value.slice(0,30))}
                placeholder="tytuł..." autoComplete="off"
                style={{ ...inp, width:110, fontSize:12, padding:'4px 8px' }}
                onBlur={() => saveDayData(dayNote, dayTitle)} />
              {groupOrder.length > 0 && (
                <span style={{ fontSize:11, padding:'2px 8px', background:T.surface2, borderRadius:99, color:T.muted, border:`1px solid ${T.border}` }}>
                  {groupOrder.length} {groupOrder.length===1?'ćwiczenie':groupOrder.length<5?'ćwiczenia':'ćwiczeń'}
                </span>
              )}
            </div>
          </div>

          <div style={lbl}>Ćwiczenie</div>
          <div style={{ position:'relative', marginBottom:10, marginTop:4 }}>
            <input style={inp} value={exName} onChange={e=>{setExName(e.target.value);setAcOpen(true);setParseErr('')}}
              placeholder="np. Wyciskanie sztangi" autoComplete="off"
              onKeyDown={e=>{if(e.key==='Escape')setAcOpen(false);if(e.key==='Enter')document.getElementById('rl-setstr')?.focus()}} />
            {acOpen && exName.trim() && (
              <div id="ac-dropdown" style={{ position:'absolute', top:'100%', left:0, right:0, background:T.surface, border:`1px solid ${T.border2}`, borderRadius:7, zIndex:10, maxHeight:150, overflowY:'auto' }}>
                {acMatches.map(m => (
                  <div key={m} onMouseDown={()=>{setExName(m);setAcOpen(false)}}
                    style={{ padding:'8px 10px', fontSize:13, cursor:'pointer', color:T.text, fontFamily:'monospace' }}
                    onMouseEnter={e=>(e.currentTarget.style.background=T.surface2)}
                    onMouseLeave={e=>(e.currentTarget.style.background='')}>{m}</div>
                ))}
                {!acMatches.some(m => m.toLowerCase() === exName.trim().toLowerCase()) && (
                  <div onMouseDown={()=>setAcOpen(false)}
                    style={{ padding:'8px 10px', fontSize:12, cursor:'pointer', color:T.accent, borderTop:`1px solid ${T.border}`, fontFamily:'monospace' }}
                    onMouseEnter={e=>(e.currentTarget.style.background=T.surface2)}
                    onMouseLeave={e=>(e.currentTarget.style.background='')}>
                    + dodaj nowe: „{exName.trim()}"
                  </div>
                )}
              </div>
            )}
          </div>

          <div style={{ display:'flex', alignItems:'center', gap:6, ...lbl, textTransform:'none' }}>
            Serie (80x8 lub 80*5 lub 20s lub 10)
            <button onClick={() => setShowHelp(!showHelp)}
              style={{ background:T.surface2, border:`1px solid ${T.border2}`, borderRadius:'50%', width:20, height:20, fontSize:12, cursor:'pointer', color:T.accent, padding:0, lineHeight:1, display:'flex', alignItems:'center', justifyContent:'center', fontFamily:'inherit', flexShrink:0 }}>
              ?
            </button>
          </div>
          {showHelp && (
            <div style={{ background:T.surface2, border:`1px solid ${T.border}`, borderRadius:8, padding:'12px 14px', marginBottom:10, fontSize:12, lineHeight:1.9, color:T.muted2 }}>
              <div style={{ fontWeight:600, color:T.text, marginBottom:8, fontSize:11, textTransform:'uppercase', letterSpacing:'0.04em' }}>Formaty zapisu serii</div>
              {[['100x5x5x5','3 serie, 100 kg, po 5 powt.'],['100x5x3','2 serie, 100 kg — 5 i 3 powt.'],['80x8','1 seria, 80 kg, 8 powt.'],['100x5 110x3','2 grupy z różnym ciężarem'],['10','1 seria, 10 powt. bez obciążenia'],['10 10 10','3 serie po 10 powt. bez obciążenia'],['30s','1 seria, 30 sekund'],['30s 25s 20s','3 serie czasowe: 30s, 25s, 20s'],['10x30s','1 seria, 10 kg, 30 sekund'],['100x5 (90s)','serie + przerwa 90s w nawiasie']].map(([ex,desc]) => (
                <div key={ex} style={{ display:'flex', gap:12, marginBottom:2 }}>
                  <span style={{ fontFamily:'monospace', color:T.accent, minWidth:140 }}>{ex}</span>
                  <span>{desc}</span>
                </div>
              ))}
              <div style={{ marginTop:8, fontSize:11, color:T.muted }}>Separator x lub * — działa tak samo.</div>
            </div>
          )}
          <div style={{ display:'flex', gap:8, marginBottom:6, marginTop:4 }}>
            <input id="rl-setstr" style={{ ...inp, flex:1 }} value={setStr}
              onChange={e=>{setSetStr(e.target.value);setParseErr('')}}
              placeholder="100x5x5x5" onKeyDown={e=>e.key==='Enter'&&handleAdd()} />
            <button style={b(true)} onClick={handleAdd} disabled={saving}>{saving?'...':'Dodaj'}</button>
          </div>
          {parseErr && <p style={{ fontSize:11, color:T.danger, margin:'4px 0 6px' }}>{parseErr}</p>}
          {parsed && setStr.trim() && (
            <div style={{ fontSize:11, lineHeight:1.9, marginTop:4 }}>
              {parsed.groups.map((g, i) => <span key={i} style={tag}>{groupLabel(g)}</span>)}
              {parsed.rest && <span style={tag}>przerwa: {parsed.rest}</span>}
              {previewSets.some(countsInKg) && (
                <span style={{ ...tag, color:T.accent, borderColor:T.accent+'44' }}>
                  obj: {exerciseVolumeLabel(previewSets)}
                </span>
              )}
            </div>
          )}
        </div>

        {groupOrder.map((exN, idx) => {
          const items = grouped[exN]
          if (!items) return null
          const slotId = items.find(s => s.plan_exercise_id)?.plan_exercise_id ?? null
          const swapTo = (slotId && slotOptions.get(slotId)?.filter(o => o.id !== items[0].exercise_id)) || []
          return (
            <div key={exN} style={card}>
              <div style={{ fontSize:13, fontWeight:600, marginBottom:10, display:'flex', alignItems:'center', gap:8 }}>
  <span style={{ fontSize:11, color:T.muted, fontFamily:'monospace' }}>#{idx+1}</span>
  <div style={{ display:'flex', flexDirection:'column', gap:1 }}>
    <button onClick={() => moveGroup(exN, -1)} disabled={idx===0}
      style={{ background:'none', border:'none', cursor:idx===0?'default':'pointer', color:idx===0?T.muted:T.muted2, fontSize:10, padding:0, lineHeight:1 }}>▲</button>
    <button onClick={() => moveGroup(exN, 1)} disabled={idx===groupOrder.length-1}
      style={{ background:'none', border:'none', cursor:idx===groupOrder.length-1?'default':'pointer', color:idx===groupOrder.length-1?T.muted:T.muted2, fontSize:10, padding:0, lineHeight:1 }}>▼</button>
  </div>
                {exN}
                <button onClick={() => toggleFavorite(exN)} style={{ background:'none', border:'none', cursor:'pointer', fontSize:14, color: favorites.includes(exN) ? T.accent : T.muted, padding:0, lineHeight:1 }}>
                  {favorites.includes(exN) ? '★' : '☆'}
                </button>
                {(items[0].bodyweight_factor ?? 0) > 0 && (
                  <span title="Objętość z masą ciała" style={{ fontSize:10, fontWeight:400, fontFamily:'monospace', padding:'1px 7px', borderRadius:99, border:`1px solid ${T.border}`,
                    color: items[0].bw_kg != null ? T.muted2 : T.danger }}>
                    {items[0].bw_kg != null ? `+MC ${items[0].bw_kg} kg` : '+MC: brak wpisu masy'}
                  </span>
                )}
                {swapTo.length > 0 && (
                  <button onClick={() => { setSwapFor(swapFor===exN ? null : exN); setSwapErr(null) }} title="Zamień na alternatywę z planu"
                    style={{ marginLeft:'auto', ...actionBtn, background: swapFor===exN ? T.surface2 : 'none' }}>
                    ⇄
                  </button>
                )}
                <button onClick={() => { setInlineEx(inlineEx===exN ? null : exN); setInlineVal('') }}
                  style={{ marginLeft: swapTo.length > 0 ? 0 : 'auto', ...actionBtn }}>
                  + seria
                </button>
              </div>

              {swapFor === exN && slotId && (
                <div style={{ display:'flex', flexWrap:'wrap', alignItems:'center', gap:6, marginBottom:10, fontSize:12, color:T.muted2 }}>
                  zamień na:
                  {swapTo.map(o => (
                    <button key={o.id} onClick={() => swapExercise(exN, slotId, o)}
                      style={{ background:'transparent', color:T.text, border:`1px solid ${T.border2}`, borderRadius:99, padding:'2px 10px', fontSize:12, cursor:'pointer', fontFamily:'inherit' }}>
                      {o.name}
                    </button>
                  ))}
                </div>
              )}
              {swapErr?.name === exN && <div style={{ fontSize:11, color:T.danger, marginBottom:8 }}>{swapErr.text}</div>}

              {inlineEx === exN && (
                <div style={{ display:'flex', gap:6, marginBottom:10 }}>
                  <input style={{ ...inp, flex:1, fontSize:12, fontFamily:'monospace' }}
                    value={inlineVal} onChange={e => setInlineVal(e.target.value)}
                    placeholder="np. 100x5 lub 60s" autoFocus
                    onKeyDown={e => { if(e.key==='Enter') handleInlineAdd(exN); if(e.key==='Escape') setInlineEx(null) }} />
                  <button style={b(true, { padding:'4px 12px', fontSize:11 })} onClick={() => handleInlineAdd(exN)}>Dodaj</button>
                  <button style={b(false, { padding:'4px 10px', fontSize:11 })} onClick={() => setInlineEx(null)}>✕</button>
                </div>
              )}

              {items.map(item => (
                <div key={item.id} style={{ marginBottom:8 }}>
                  {editId === item.id ? (
                    <div style={{ display:'flex', gap:6 }}>
                      <input style={{ ...inp, flex:1, fontSize:12, fontFamily:'monospace' }} value={editVal}
                        onChange={e => setEditVal(e.target.value)} autoFocus
                        onKeyDown={e => { if(e.key==='Enter') handleEditSave(item); if(e.key==='Escape') setEditId(null) }} />
                      <button style={b(true, { padding:'4px 12px', fontSize:11 })} onClick={() => handleEditSave(item)}>OK</button>
                      <button style={b(false, { padding:'4px 10px', fontSize:11 })} onClick={() => setEditId(null)}>✕</button>
                    </div>
                  ) : (
                    <div style={{ display:'flex', alignItems:'center', gap:8, fontSize:12, fontFamily:'monospace' }}>
                      <span style={{ color:T.accent }}>
                        {item.set_type === 'weighted' ? `${item.weight} kg × ${item.reps_arr.join(' · ')} powt.`
                          : item.set_type === 'timed' ? item.timed_seconds?.map((s: number) => s+'s').join(' · ')
                          : item.set_type === 'wt' ? `${item.weight} kg × ${item.wt_seconds}s`
                          : (item.bw_reps ?? item.reps_arr?.[0]) + ' powt.'}
                      </span>
                      {item.rest_note && <span style={{ fontSize:11, padding:'1px 7px', background:T.surface2, borderRadius:99, color:T.muted, border:`1px solid ${T.border}` }}>({item.rest_note})</span>}
                      <button onClick={() => {
                        setEditId(item.id)
                        if (item.set_type==='weighted') setEditVal(`${item.weight}x${item.reps_arr.join('x')}`)
                        else if (item.set_type==='bw')   setEditVal(`${item.bw_reps}`)
                        else if (item.set_type==='timed') setEditVal(item.timed_seconds?.map((s:number)=>s+'s').join(',') ?? '')
                        else if (item.set_type==='wt')   setEditVal(`${item.weight}x${item.wt_seconds}s`)
                      }} style={{ marginLeft:4, ...actionBtn }}>edytuj</button>
                      <button onClick={() => removeSet(item.id)}
                        style={{ marginLeft:'auto', ...actionBtn }}>usuń</button>
                    </div>
                  )}
                </div>
              ))}

              <div style={{ fontSize:11, color:T.muted, marginTop:6, borderTop:`1px solid ${T.border}`, paddingTop:6 }}>
                objętość:{' '}
                <span style={{ color:T.accent }}>
                  {exerciseVolumeLabel(items)}
                </span>
              </div>
            </div>
          )
        })}

        <div style={card}>
          <div style={lbl}>Notatka do treningu</div>
          <textarea value={dayNote} onChange={e => { setDayNote(e.target.value); setNoteStatus(null) }}
            placeholder="Ogólne uwagi..."
            onBlur={() => saveDayData(dayNote, dayTitle)}
            style={{ ...inp, minHeight:65, resize:'vertical', lineHeight:1.6, marginTop:4, fontSize:14, color:T.text }} />
          <div style={{ display:'flex', alignItems:'center', gap:10, marginTop:8 }}>
            <button style={{ ...b(false, { padding:'5px 14px', fontSize:12 }) }}
              onClick={() => saveDayData(dayNote, dayTitle)}>Zapisz notatkę</button>
            {noteStatus && (
              <span style={{ fontSize:11, color: noteStatus.ok ? T.accent : T.danger }}>{noteStatus.msg}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}