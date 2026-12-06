'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { ensureExercise, loadActiveExerciseNames, loadBodyweightFactors, loadFavoriteNames, normalizeExerciseName, setBodyweightFactor, setFavorite } from '@/lib/exercises'
import { loadBodyWeights, withBodyweight } from '@/lib/volume'
import { CATEGORY_NAME_MAX, OTHER_KEY, addCategory, categoryErrorText, deleteCategory, groupByCategory, loadCategories,
  loadExerciseCategoryIds, renameCategory, saveCategoryOrder, setExerciseCategory, type Category } from '@/lib/categories'
import { actionBtn } from '@/lib/ui'
import Nav from '@/components/Nav'
import ExerciseChart from '@/components/ExerciseChart'

const T = { bg:'#0e0e0e',surface:'#181818',surface2:'#222',border:'#2a2a2a',border2:'#383838',text:'#e8e8e8',muted:'#555',muted2:'#888',accent:'#c8f135',danger:'#ff4444' }
const card: React.CSSProperties = { background:T.surface, border:`1px solid ${T.border}`, borderRadius:10, padding:'14px 16px', marginBottom:10 }
const inp: React.CSSProperties = { width:'100%', background:T.surface2, border:`1px solid ${T.border2}`, borderRadius:7, padding:'8px 10px', fontSize:13, color:T.text, fontFamily:'monospace', outline:'none', boxSizing:'border-box' }
const lbl: React.CSSProperties = { fontSize:11, color:T.muted2, marginBottom:4, letterSpacing:'0.04em', textTransform:'uppercase' as const }
const fmtDate = (s: string) => { const [y,m,d]=s.split('-'); return `${d}.${m}.${y}` }

interface PopularEx { name: string; sessions: number }

type RenameMsg = { ok: boolean; text: string; mergeInto?: string }

// 1 seria / 2-4 serie / 5+ serii
const plural = (n: number, one: string, few: string, many: string) =>
  n === 1 ? one
  : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20)) ? few
  : many

export default function FilterPage() {
  const router = useRouter()
  const [email, setEmail]         = useState('')
  const [userId, setUserId]       = useState('')
  const [exercises, setExercises] = useState<string[]>([])
  const [archived, setArchived]   = useState<string[]>([])
  const [showArchived, setShowArchived] = useState(false)
  const [favorites, setFavorites] = useState<string[]>([])
  const [popular, setPopular]     = useState<PopularEx[]>([])
  const [q, setQ]                 = useState('')
  const [acOpen, setAcOpen]       = useState(false)
  const [results, setResults]     = useState<any[]|null>(null)
  const [showFavOnly, setShowFavOnly] = useState(false)
  const [showManage, setShowManage]   = useState(false)
  const [newExName, setNewExName]     = useState('')
  const [renameId, setRenameId]       = useState<string|null>(null)
  const [renameVal, setRenameVal]     = useState('')
  const [confirmDel, setConfirmDel]   = useState<string|null>(null)
  const [renameMsg, setRenameMsg]     = useState<RenameMsg|null>(null)
  const [renameBusy, setRenameBusy]   = useState(false)
  const [mergeAsk, setMergeAsk]       = useState<{ from: string; into: string }|null>(null)
  const [manageMsg, setManageMsg]     = useState<RenameMsg|null>(null)
  const [bwFactors, setBwFactors]     = useState<Map<string, number>>(new Map())
  const [categories, setCategories]   = useState<Category[]>([])
  const [catOf, setCatOf]             = useState<Map<string, string | null>>(new Map())
  const [openCats, setOpenCats]       = useState<Set<string>>(new Set())
  const [newCatName, setNewCatName]   = useState('')
  const [catEdit, setCatEdit]         = useState<{ id: string; value: string } | null>(null)
  const [catConfirmDel, setCatConfirmDel] = useState<string|null>(null)
  const [catMsg, setCatMsg]           = useState<string|null>(null)

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!session) { router.replace('/login'); return }
      setEmail(session.user.email ?? '')
      setUserId(session.user.id)
      await loadAll(session.user.id)
    })
  }, [])

  async function loadAll(uid?: string) {
    const id = uid ?? userId

    // load exercises
    const exList = await loadActiveExerciseNames()
    setExercises(exList)
    const { data: archData } = await supabase.from('exercises').select('name')
      .not('archived_at', 'is', null).order('name')
    setArchived(archData?.map((e: any) => e.name) ?? [])

    // load favorites
    setFavorites(await loadFavoriteNames())
    setBwFactors(await loadBodyweightFactors())

    try {
      const [cats, ofEx] = await Promise.all([loadCategories(), loadExerciseCategoryIds()])
      setCategories(cats); setCatOf(ofEx)
    } catch (e: any) {
      console.error('load categories failed', e)
      setCatMsg(`Nie wczytano kategorii: ${e.message}`)
    }

    // Liczba sesji liczona po stronie serwera. Wcześniej szło to przez
    // pobranie całej tabeli training_sets i zliczanie unikalnych dat w JS,
    // co po przekroczeniu limitu "Max rows" API (domyślnie 1000) po cichu
    // gubiło część wierszy — ćwiczenia z uciętego ogona pokazywały 0 sesji.
    const { data: statsData, error: statsErr } = await supabase.rpc('exercise_stats')
    if (statsErr) console.error('exercise_stats failed', statsErr)
    const sessionsByName = new Map<string, number>(
      (statsData ?? []).map((s: any) => [s.name, s.sessions as number])
    )
    // wszystkie ćwiczenia z exercises, nawet te z 0 sesji
    const all = exList.map(name => ({ name, sessions: sessionsByName.get(name) ?? 0 }))
    // sortuj: najpierw po sesjach malejąco, przy równych alfabetycznie
    all.sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name, 'pl'))
    setPopular(all)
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

  // Przełącza doliczanie masy ciała. Na razie tylko 0 albo cała masa (1).
  async function toggleBodyweight(name: string) {
    const factor = (bwFactors.get(name) ?? 0) > 0 ? 0 : 1
    const error = await setBodyweightFactor(userId, name, factor)
    if (error) {
      setManageMsg({ ok:false, text:`Nie zapisano: ${error.message}${error.code ? ` [${error.code}]` : ''}` })
      return
    }
    setBwFactors(prev => new Map(prev).set(name, factor))
  }

  async function changeCategory(exName: string, categoryId: string | null) {
    setCatMsg(null)
    try {
      await setExerciseCategory(userId, exName, categoryId)
      setCatOf(prev => new Map(prev).set(exName, categoryId))
    } catch (e: any) {
      console.error('set exercise category failed', e)
      setCatMsg(`Nie zapisano kategorii: ${categoryErrorText(e)}`)
    }
  }

  async function createCategory() {
    const name = normalizeExerciseName(newCatName)
    if (!name) return
    setCatMsg(null)
    try {
      const cat = await addCategory(userId, name, categories.length)
      setCategories(prev => [...prev, cat]); setNewCatName('')
    } catch (e: any) {
      console.error('add category failed', e)
      setCatMsg(`Nie dodano kategorii: ${categoryErrorText(e)}`)
    }
  }

  async function saveCategoryName(id: string, raw: string) {
    const name = normalizeExerciseName(raw)
    const current = categories.find(c => c.id === id)
    if (!name || name === current?.name) { setCatEdit(null); return }
    setCatMsg(null)
    try {
      await renameCategory(id, name)
      setCategories(prev => prev.map(c => c.id === id ? { ...c, name } : c)); setCatEdit(null)
    } catch (e: any) {
      console.error('rename category failed', e)
      setCatMsg(`Nie zmieniono nazwy: ${categoryErrorText(e)}`)
    }
  }

  async function removeCategory(id: string) {
    setCatMsg(null)
    try {
      await deleteCategory(id)
      setCategories(prev => prev.filter(c => c.id !== id))
      setCatOf(prev => new Map([...prev].map(([n, c]) => [n, c === id ? null : c])))
      setCatConfirmDel(null)
    } catch (e: any) {
      console.error('delete category failed', e)
      setCatMsg(`Nie usunięto kategorii: ${categoryErrorText(e)}`)
    }
  }

  async function moveCategory(id: string, dir: -1 | 1) {
    const idx = categories.findIndex(c => c.id === id)
    const to = idx + dir
    if (to < 0 || to >= categories.length) return
    const ordered = [...categories]
    ;[ordered[idx], ordered[to]] = [ordered[to], ordered[idx]]
    setCategories(ordered.map((c, i) => ({ ...c, position: i })))
    try {
      await saveCategoryOrder(ordered)
    } catch (e: any) {
      console.error('save category order failed', e)
      setCatMsg(`Nie zapisano kolejności: ${categoryErrorText(e)}`)
    }
  }

  function toggleCat(key: string) {
    setOpenCats(prev => { const next = new Set(prev); if (next.has(key)) next.delete(key); else next.add(key); return next })
  }

  async function addExercise() {
    if (!newExName.trim()) return
    try {
      await ensureExercise(normalizeExerciseName(newExName))
    } catch (err: any) {
      console.error('ensure_exercise failed', err)
      setManageMsg({ ok:false, text:`Nie dodano: ${err.message}` })
      return
    }
    setNewExName('')
    await loadAll()
  }

  // Usunięcie wpisu z katalogu osierocałoby historię, dlatego archiwizujemy.
  async function setArchivedAt(name: string, archivedAt: string|null) {
    const { error } = await supabase.from('exercises').update({ archived_at: archivedAt })
      .eq('user_id', userId).eq('name', name)
    if (error) {
      console.error('archive exercise failed', error)
      setManageMsg({ ok:false, text:`Nie zapisano: ${error.message}${error.code ? ` [${error.code}]` : ''}` })
    }
    setConfirmDel(null)
    await loadAll()
  }

  function cancelRename() {
    setRenameId(null); setRenameMsg(null); setMergeAsk(null)
  }

  // Nazwa ćwiczenia jest w bazie trzymana tekstem w training_sets,
  // favorite_exercises i plan_exercises — nie ma exercise_id. Przepisanie
  // wszystkich trzech tabel musi być jedną transakcją, dlatego RPC.
  async function renameExercise(oldName: string) {
    const raw = renameVal.trim()
    if (!raw) { setRenameMsg({ ok:false, text:'Nazwa nie może być pusta.' }); return }
    const normalized = raw.charAt(0).toUpperCase() + raw.slice(1).toLowerCase()
    if (normalized === oldName) { cancelRename(); return }

    setRenameBusy(true); setMergeAsk(null)
    const { data, error } = await supabase.rpc('rename_exercise', { p_old: oldName, p_new: normalized })
    setRenameBusy(false)

    if (error) {
      console.error('rename_exercise failed', error)
      setRenameMsg({ ok:false, text:`Nie zmieniono nazwy: ${error.message}${error.code ? ` [${error.code}]` : ''}` })
      return
    }

    if (!data?.ok) {
      if (data?.reason === 'duplicate') {
        const n = data.target_sets ?? 0
        setRenameMsg({
          ok: false,
          mergeInto: data.target,
          text: `Ćwiczenie „${data.target}" już istnieje (${n} ${plural(n,'seria','serie','serii')}).`,
        })
      } else if (data?.reason === 'empty') {
        setRenameMsg({ ok:false, text:'Nazwa nie może być pusta.' })
      } else if (data?.reason === 'too_long') {
        setRenameMsg({ ok:false, text:'Nazwa może mieć najwyżej 80 znaków.' })
      } else if (data?.reason === 'not_found') {
        setRenameMsg({ ok:false, text:`Nie znaleziono ćwiczenia „${oldName}".` })
      } else {
        console.error('rename_exercise: nieoczekiwana odpowiedź', data)
        setRenameMsg({ ok:false, text:'Nie zmieniono nazwy — nieoczekiwana odpowiedź serwera.' })
      }
      return
    }

    const plans = data.plans ?? 0
    await loadAll()
    cancelRename()
    setManageMsg({ ok:true, text:
      `Zmieniono nazwę na „${data.name}" — przepisano ${data.sets} ${plural(data.sets,'serię','serie','serii')}` +
      (plans ? `, ${plans} ${plural(plans,'wpis','wpisy','wpisów')} w planach.` : '.') })
  }

  async function mergeExercise(fromName: string, intoName: string) {
    setRenameBusy(true)
    const { data, error } = await supabase.rpc('merge_exercise', { p_from: fromName, p_into: intoName })
    setRenameBusy(false)

    if (error) {
      console.error('merge_exercise failed', error)
      setRenameMsg({ ok:false, text:`Nie scalono: ${error.message}${error.code ? ` [${error.code}]` : ''}` })
      return
    }
    if (!data?.ok) {
      console.error('merge_exercise: odmowa', data)
      setRenameMsg({ ok:false, text: data?.reason === 'target_not_found'
        ? `Nie ma już ćwiczenia „${intoName}" — odśwież stronę.`
        : `Nie scalono (${data?.reason ?? 'nieznany powód'}).` })
      return
    }

    const removed = data.plans_removed ?? 0
    await loadAll()
    cancelRename()
    setManageMsg({ ok:true, text:
      `Scalono „${fromName}" z „${data.into}" — przeniesiono ${data.sets} ${plural(data.sets,'serię','serie','serii')}` +
      (removed ? `, usunięto ${removed} ${plural(removed,'zdublowany wpis','zdublowane wpisy','zdublowanych wpisów')} w planach.` : '.') })
  }

  async function doFilter(name?: string) {
    const query = (name ?? q).trim()
    if (!query) return
    setQ(query); setAcOpen(false)
    const [{ data, error }, bws] = await Promise.all([
      supabase.from('training_sets')
        .select('date, weight, reps_arr, set_type, bw_reps, timed_seconds, wt_seconds, exercises!inner(name, bodyweight_factor)')
        .ilike('exercises.name', query).order('date', { ascending:false }),
      loadBodyWeights(),
    ])
    if (error) console.error('filter sets failed', error)
    const rows = withBodyweight((data ?? []).map((s: any) => ({ ...s, bodyweight_factor: Number(s.exercises.bodyweight_factor ?? 0) })), bws)
    const byDate: Record<string,any[]> = {}
    rows.forEach((s: any) => { if(!byDate[s.date])byDate[s.date]=[]; byDate[s.date].push(s) })
    setResults(Object.entries(byDate).map(([date,sets])=>({date,sets})))
  }

  const acMatches = q.trim() ? exercises.filter(e => e.toLowerCase().includes(q.toLowerCase())) : []
  const displayList = showFavOnly ? popular.filter(e => favorites.includes(e.name)) : popular
  const browseGroups = groupByCategory(popular, e => e.name, catOf, categories)
  const allOpen = browseGroups.length > 0 && browseGroups.every(g => openCats.has(g.key))
  const manageGroups = groupByCategory(exercises, e => e, catOf, categories)

  const b = (primary: boolean, extra: React.CSSProperties = {}): React.CSSProperties => ({
    background:primary?T.accent:'transparent', color:primary?'#111':T.muted2,
    border:`1px solid ${primary?T.accent:T.border2}`, borderRadius:7, padding:'7px 16px',
    fontSize:12, cursor:'pointer', fontFamily:'inherit', fontWeight:primary?600:400, ...extra
  })

  function renderExerciseRow(ex: PopularEx) {
    return (
      <div key={ex.name}
        style={{ display:'flex', justifyContent:'space-between', alignItems:'center', padding:'8px 0', borderBottom:`1px solid ${T.border}`, fontSize:13 }}
        onMouseEnter={e=>(e.currentTarget.style.background=T.surface2)}
        onMouseLeave={e=>(e.currentTarget.style.background='')}>
        <span onClick={() => doFilter(ex.name)} style={{ color:T.text, flex:1, cursor:'pointer' }}>{ex.name}</span>
        <div style={{ display:'flex', alignItems:'center', gap:12 }}>
          <span style={{ fontSize:11, color:T.muted, fontFamily:'monospace' }}>{ex.sessions} sesji</span>
          <button onClick={() => toggleFavorite(ex.name)}
            style={{ background:'none', border:'none', cursor:'pointer', fontSize:14, color: favorites.includes(ex.name) ? T.accent : T.muted, padding:0, lineHeight:1 }}>
            {favorites.includes(ex.name) ? '★' : '☆'}
          </button>
        </div>
      </div>
    )
  }

  function setLabel(s: any): string {
    if (s.set_type==='weighted') return `${s.weight}kg×${s.reps_arr?.join('·')}`
    if (s.set_type==='timed')   return s.timed_seconds?.map((t:number)=>t+'s').join('·') ?? ''
    if (s.set_type==='wt')      return `${s.weight}kg×${s.wt_seconds}s`
    return (s.bw_reps ?? s.reps_arr?.[0]) + 'powt.'
  }

  return (
    <div style={{ background:T.bg, minHeight:'100vh', color:T.text }}>
      <Nav />
      <div style={{ maxWidth:720, margin:'0 auto', padding:'0 0.5rem 2rem' }}>
        <div style={card}>

          <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:12 }}>
            <div style={{ fontSize:11, color:T.muted2, textTransform:'uppercase', letterSpacing:'0.04em' }}>Wyszukaj</div>
            <div style={{ display:'flex', gap:8 }}>
              {!showManage && (
                <button style={b(showFavOnly, { padding:'4px 12px', fontSize:11, borderRadius:99 })}
                  onClick={() => { setShowFavOnly(!showFavOnly); setResults(null); setQ('') }}>
                  ★ ulubione
                </button>
              )}
              <button style={b(showManage, { padding:'4px 10px', fontSize:11 })}
                onClick={() => { setShowManage(!showManage); setResults(null); setQ('') }}>
                {showManage ? '← wróć' : '⚙ zarządzaj'}
              </button>
            </div>
          </div>

          {showManage ? (
            <div>
              <div style={lbl}>Dodaj nowe ćwiczenie</div>
              <div style={{ display:'flex', gap:8, marginTop:4, marginBottom:16 }}>
                <input style={{ ...inp, flex:1 }} value={newExName}
                  onChange={e => setNewExName(e.target.value)}
                  placeholder="Nazwa ćwiczenia..."
                  onKeyDown={e => e.key==='Enter' && addExercise()} />
                <button style={b(true, { padding:'7px 14px' })} onClick={addExercise}>Dodaj</button>
              </div>

              <div style={lbl}>Kategorie</div>
              <div style={{ fontSize:11, color:T.muted2, marginBottom:6 }}>
                Ćwiczenia bez kategorii są w „Pozostałe”. Usunięcie kategorii przenosi jej ćwiczenia właśnie tam.
              </div>
              <div style={{ marginBottom:8 }}>
                {categories.map((c, i) => (
                  <div key={c.id} style={{ display:'flex', alignItems:'center', gap:6, padding:'4px 0', borderBottom:`1px solid ${T.border}`, fontSize:13 }}>
                    {catEdit?.id === c.id ? (
                      <>
                        <input style={{ ...inp, flex:1, fontSize:12, padding:'4px 8px' }} value={catEdit.value} autoFocus maxLength={CATEGORY_NAME_MAX}
                          onChange={e => setCatEdit({ id: c.id, value: e.target.value })}
                          onKeyDown={e => { if (e.key==='Enter') saveCategoryName(c.id, catEdit.value); if (e.key==='Escape') setCatEdit(null) }} />
                        <button style={b(true, { padding:'3px 10px', fontSize:11 })} onClick={() => saveCategoryName(c.id, catEdit.value)}>OK</button>
                        <button style={b(false, { padding:'3px 8px', fontSize:11 })} onClick={() => setCatEdit(null)}>✕</button>
                      </>
                    ) : catConfirmDel === c.id ? (
                      <>
                        <span style={{ flex:1, fontSize:12, color:T.danger }}>Usunąć „{c.name}”? Ćwiczenia trafią do „Pozostałe”.</span>
                        <button style={b(false, { padding:'3px 10px', fontSize:11, borderColor:T.danger, color:T.danger })} onClick={() => removeCategory(c.id)}>Usuń</button>
                        <button style={b(false, { padding:'3px 10px', fontSize:11 })} onClick={() => setCatConfirmDel(null)}>Anuluj</button>
                      </>
                    ) : (
                      <>
                        <span style={{ flex:1 }}>{c.name}</span>
                        <button onClick={() => moveCategory(c.id, -1)} disabled={i===0} aria-label="W górę"
                          style={{ background:'none', border:'none', cursor:i===0?'default':'pointer', color:i===0?T.muted:T.muted2, fontSize:14, padding:'0 4px' }}>↑</button>
                        <button onClick={() => moveCategory(c.id, 1)} disabled={i===categories.length-1} aria-label="W dół"
                          style={{ background:'none', border:'none', cursor:i===categories.length-1?'default':'pointer', color:i===categories.length-1?T.muted:T.muted2, fontSize:14, padding:'0 4px' }}>↓</button>
                        <button style={actionBtn} onClick={() => { setCatEdit({ id: c.id, value: c.name }); setCatConfirmDel(null) }}>zmień nazwę</button>
                        <button style={actionBtn} onClick={() => { setCatConfirmDel(c.id); setCatEdit(null) }}>usuń</button>
                      </>
                    )}
                  </div>
                ))}
              </div>
              <div style={{ display:'flex', gap:8, marginBottom:6 }}>
                <input style={{ ...inp, flex:1, fontSize:12 }} value={newCatName} maxLength={CATEGORY_NAME_MAX}
                  onChange={e => setNewCatName(e.target.value)} placeholder="Nowa kategoria, np. Przedramiona"
                  onKeyDown={e => e.key==='Enter' && createCategory()} />
                <button style={b(false, { padding:'6px 14px' })} onClick={createCategory}>Dodaj</button>
              </div>
              {catMsg && <div style={{ fontSize:11, color:T.danger, marginBottom:6 }}>{catMsg}</div>}

              <div style={{ ...lbl, marginTop:16 }}>Lista ćwiczeń ({exercises.length})</div>
              <div style={{ fontSize:11, color:T.muted, marginBottom:4 }}>
                +MC — objętość liczona z masą ciała (z wpisów w Narzędziach → Masa ciała)
              </div>
              {manageMsg && (
                <div style={{ fontSize:11, color: manageMsg.ok ? T.accent : T.danger, marginTop:6, lineHeight:1.6 }}>
                  {manageMsg.text}
                </div>
              )}
              <div style={{ marginTop:6 }}>
                {manageGroups.map(g => (
                <div key={g.key}>
                  <div style={{ fontSize:11, color:T.accent, marginTop:12, marginBottom:2, textTransform:'uppercase', letterSpacing:'0.04em' }}>
                    {g.name} ({g.items.length})
                  </div>
                {g.items.map(ex => (
                  <div key={ex} style={{ borderBottom:`1px solid ${T.border}`, padding:'6px 0' }}>
                    {renameId === ex ? (
                      <div>
                        <div style={{ display:'flex', gap:6 }}>
                          <input style={{ ...inp, flex:1, fontSize:12 }} value={renameVal}
                            onChange={e => { setRenameVal(e.target.value); setRenameMsg(null); setMergeAsk(null) }} autoFocus
                            onKeyDown={e => { if(e.key==='Enter') renameExercise(ex); if(e.key==='Escape') cancelRename() }} />
                          <button style={b(true, { padding:'4px 12px', fontSize:11 })}
                            onClick={() => renameExercise(ex)} disabled={renameBusy}>{renameBusy ? '...' : 'OK'}</button>
                          <button style={b(false, { padding:'4px 10px', fontSize:11 })} onClick={cancelRename}>✕</button>
                        </div>

                        {renameMsg && !mergeAsk && (
                          <div style={{ marginTop:6, fontSize:11, color: renameMsg.ok ? T.accent : T.danger, display:'flex', alignItems:'center', gap:8, flexWrap:'wrap' }}>
                            <span>{renameMsg.text}</span>
                            {renameMsg.mergeInto && (
                              <button style={b(false, { padding:'2px 10px', fontSize:11 })}
                                onClick={() => setMergeAsk({ from: ex, into: renameMsg.mergeInto! })}>
                                Scal z „{renameMsg.mergeInto}"
                              </button>
                            )}
                          </div>
                        )}

                        {mergeAsk && (
                          <div style={{ marginTop:6, fontSize:11, color:T.muted2, lineHeight:1.6 }}>
                            Historia „{mergeAsk.from}" zostanie przepisana na „{mergeAsk.into}",
                            a „{mergeAsk.from}" zniknie z listy. Tego nie można cofnąć.
                            <div style={{ display:'flex', gap:8, marginTop:6 }}>
                              <button style={b(false, { padding:'3px 10px', fontSize:11, borderColor:T.danger, color:T.danger })}
                                onClick={() => mergeExercise(mergeAsk.from, mergeAsk.into)} disabled={renameBusy}>
                                {renameBusy ? '...' : 'Scal'}
                              </button>
                              <button style={b(false, { padding:'3px 10px', fontSize:11 })}
                                onClick={() => setMergeAsk(null)}>Anuluj</button>
                            </div>
                          </div>
                        )}
                      </div>
                    ) : confirmDel === ex ? (
                      <div style={{ display:'flex', alignItems:'center', gap:8, fontSize:12 }}>
                        <span style={{ color:T.danger, flex:1 }}>Zarchiwizować „{ex}"? Historia zostanie.</span>
                        <button style={b(false, { padding:'3px 10px', fontSize:11, borderColor:T.danger, color:T.danger })}
                          onClick={() => setArchivedAt(ex, new Date().toISOString())}>Archiwizuj</button>
                        <button style={b(false, { padding:'3px 10px', fontSize:11 })} onClick={() => setConfirmDel(null)}>Anuluj</button>
                      </div>
                    ) : (
                      <div style={{ display:'flex', alignItems:'center', gap:8, fontSize:13, flexWrap:'wrap' }}>
                        <button onClick={() => toggleFavorite(ex)}
                          style={{ background:'none', border:'none', cursor:'pointer', fontSize:14, color: favorites.includes(ex) ? T.accent : T.muted, padding:0, lineHeight:1 }}>
                          {favorites.includes(ex) ? '★' : '☆'}
                        </button>
                        <span style={{ flex:1, color:T.text, minWidth:120 }}>{ex}</span>
                        <select value={catOf.get(ex) ?? OTHER_KEY} aria-label={`Kategoria: ${ex}`}
                          onChange={e => changeCategory(ex, e.target.value === OTHER_KEY ? null : e.target.value)}
                          style={{ background:T.surface2, color:T.muted2, border:`1px solid ${T.border2}`, borderRadius:7, padding:'2px 6px', fontSize:11, fontFamily:'inherit' }}>
                          {categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                          <option value={OTHER_KEY}>Pozostałe</option>
                        </select>
                        <button title="Uwzględniaj masę ciała w objętości"
                          style={b((bwFactors.get(ex) ?? 0) > 0, { padding:'2px 10px', fontSize:11 })}
                          onClick={() => toggleBodyweight(ex)}>+MC</button>
                        <button style={b(false, { padding:'2px 10px', fontSize:11 })}
                          onClick={() => { setRenameId(ex); setRenameVal(ex); setRenameMsg(null); setMergeAsk(null); setManageMsg(null) }}>zmień nazwę</button>
                        <button style={b(false, { padding:'2px 10px', fontSize:11, borderColor:T.border, color:T.muted })}
                          onClick={() => setConfirmDel(ex)}>archiwizuj</button>
                      </div>
                    )}
                  </div>
                ))}
                </div>
                ))}
                {exercises.length === 0 && <p style={{ fontSize:12, color:T.muted }}>Brak ćwiczeń.</p>}
              </div>

              {archived.length > 0 && (
                <div style={{ marginTop:16 }}>
                  <button style={b(showArchived, { padding:'4px 10px', fontSize:11 })}
                    onClick={() => setShowArchived(!showArchived)}>
                    Zarchiwizowane ({archived.length})
                  </button>
                  {showArchived && archived.map(ex => (
                    <div key={ex} style={{ display:'flex', alignItems:'center', gap:8, fontSize:13, borderBottom:`1px solid ${T.border}`, padding:'6px 0' }}>
                      <span style={{ flex:1, color:T.muted2 }}>{ex}</span>
                      <button style={b(false, { padding:'2px 10px', fontSize:11 })}
                        onClick={() => setArchivedAt(ex, null)}>przywróć</button>
                    </div>
                  ))}
                </div>
              )}
            </div>

          ) : (
            <>
              <div style={lbl}>Szukaj po nazwie</div>
              <div style={{ position:'relative', marginBottom:10, marginTop:4 }}>
                <input style={inp} value={q} onChange={e=>{setQ(e.target.value);setAcOpen(true)}}
                  placeholder="Wpisz nazwę ćwiczenia..." autoComplete="off"
                  onKeyDown={e=>{if(e.key==='Enter')doFilter();if(e.key==='Escape')setAcOpen(false)}} />
                {acOpen && acMatches.length > 0 && (
                  <div style={{ position:'absolute', top:'100%', left:0, right:0, background:T.surface, border:`1px solid ${T.border2}`, borderRadius:7, zIndex:10, maxHeight:140, overflowY:'auto' }}>
                    {acMatches.map(m=>(
                      <div key={m} onMouseDown={()=>doFilter(m)}
                        style={{ padding:'8px 10px', fontSize:12, cursor:'pointer', color:T.text, fontFamily:'monospace' }}
                        onMouseEnter={e=>(e.currentTarget.style.background=T.surface2)}
                        onMouseLeave={e=>(e.currentTarget.style.background='')}>{m}</div>
                    ))}
                  </div>
                )}
              </div>
              <button style={{ ...b(true), marginBottom:16 }} onClick={() => doFilter()}>Szukaj</button>

              {results !== null && results.length === 0 && (
                <p style={{ fontSize:12, color:T.muted, marginBottom:12 }}>Brak wyników.</p>
              )}
              {results !== null && results.length > 0 && (
                <div style={{ marginBottom:16 }}>
                  <div style={{ fontSize:11, color:T.muted2, marginBottom:8, textTransform:'uppercase', letterSpacing:'0.04em' }}>
                    Wyniki — {results.length} {results.length===1?'sesja':results.length<5?'sesje':'sesji'}
                  </div>
                  <ExerciseChart sessions={results} />
                  {results.map(({date,sets})=>(
                    <div key={date} onClick={() => router.push(`/calendar?day=${date}`)}
                      style={{ padding:'8px 0', borderBottom:`1px solid ${T.border}`, fontSize:12, cursor:'pointer', display:'flex', justifyContent:'space-between', alignItems:'center' }}
                      onMouseEnter={e=>(e.currentTarget.style.background=T.surface2)}
                      onMouseLeave={e=>(e.currentTarget.style.background='')}>
                      <span style={{ color:T.accent, fontFamily:'monospace' }}>{fmtDate(date)}</span>
                      <span style={{ color:T.muted2, fontFamily:'monospace', fontSize:11 }}>
                        {sets.map((s:any) => setLabel(s)).join('  ')}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {results === null && (
                <>
                  <div style={{ display:'flex', justifyContent:'space-between', alignItems:'center', marginBottom:8 }}>
                    <div style={{ fontSize:11, color:T.muted2, textTransform:'uppercase', letterSpacing:'0.04em' }}>
                      {showFavOnly ? 'Ulubione' : 'Kategorie'}
                    </div>
                    {!showFavOnly && browseGroups.length > 0 && (
                      <button style={actionBtn}
                        onClick={() => setOpenCats(allOpen ? new Set() : new Set(browseGroups.map(g => g.key)))}>
                        {allOpen ? 'zwiń wszystkie' : 'rozwiń wszystkie'}
                      </button>
                    )}
                  </div>
                  {displayList.length === 0 && <p style={{ fontSize:12, color:T.muted }}>Brak ćwiczeń.</p>}
                  {showFavOnly ? displayList.map(renderExerciseRow) : browseGroups.map(g => {
                    const open = openCats.has(g.key)
                    return (
                      <div key={g.key}>
                        <button onClick={() => toggleCat(g.key)} aria-expanded={open}
                          style={{ display:'flex', alignItems:'center', gap:8, width:'100%', background:'none', border:'none', borderBottom:`1px solid ${T.border}`,
                            padding:'10px 0', cursor:'pointer', fontFamily:'inherit', fontSize:13, fontWeight:600, color: open ? T.accent : T.text, textAlign:'left' }}>
                          <span style={{ width:12, color:T.muted2 }}>{open ? '▾' : '▸'}</span>
                          <span style={{ flex:1 }}>{g.name}</span>
                          <span style={{ fontSize:11, fontWeight:400, color:T.muted2, fontFamily:'monospace' }}>{g.items.length}</span>
                        </button>
                        {open && <div style={{ paddingLeft:20 }}>{g.items.map(renderExerciseRow)}</div>}
                      </div>
                    )
                  })}
                </>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}