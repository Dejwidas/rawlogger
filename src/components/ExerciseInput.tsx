'use client'
import { useState } from 'react'

const T = { surface:'#181818', surface2:'#222', border2:'#383838', text:'#e8e8e8', muted2:'#888' }
const inp: React.CSSProperties = { width:'100%', background:T.surface2, border:`1px solid ${T.border2}`, borderRadius:7, padding:'8px 10px', fontSize:13, color:T.text, fontFamily:'var(--font-sans)', outline:'none', boxSizing:'border-box' }
const btn: React.CSSProperties = { background:'transparent', color:T.muted2, border:`1px solid ${T.border2}`, borderRadius:7, padding:'7px 14px', fontSize:12, cursor:'pointer', fontFamily:'inherit' }

interface Props {
  exercises: string[]
  // Po udanym zapisie pole się czyści; false zostawia wpisany tekst.
  onSubmit: (name: string) => Promise<boolean>
  placeholder: string
  autoFocus?: boolean
  onCancel?: () => void
  compact?: boolean
}

// Pole nazwy ćwiczenia z podpowiedziami z katalogu.
export default function ExerciseInput({ exercises, onSubmit, placeholder, autoFocus, onCancel, compact }: Props) {
  const [value, setValue] = useState('')
  const [open, setOpen]   = useState(false)

  const matches = value.trim()
    ? exercises.filter(e => e.toLowerCase().includes(value.toLowerCase()))
    : exercises.slice(0, 8)

  async function submit(name: string) {
    if (!name.trim()) return
    setOpen(false)
    if (await onSubmit(name)) setValue('')
  }

  const size: React.CSSProperties = compact ? { padding:'5px 8px', fontSize:12 } : {}

  return (
    <div style={{ position:'relative' }}>
      <div style={{ display:'flex', gap:8 }}>
        <input style={{ ...inp, ...size, flex:1 }} value={value} autoFocus={autoFocus}
          onChange={e => { setValue(e.target.value); setOpen(true) }}
          placeholder={placeholder} autoComplete="off"
          onKeyDown={e => {
            if (e.key === 'Enter') submit(value)
            if (e.key === 'Escape') { if (open) setOpen(false); else onCancel?.() }
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)} />
        <button style={{ ...btn, ...size }} onClick={() => submit(value)}>Dodaj</button>
        {onCancel && <button style={{ ...btn, ...size }} onClick={onCancel}>✕</button>}
      </div>
      {open && matches.length > 0 && (
        <div style={{ position:'absolute', top:'100%', left:0, right:0, background:T.surface, border:`1px solid ${T.border2}`, borderRadius:7, zIndex:10, maxHeight:160, overflowY:'auto' }}>
          {matches.map(m => (
            <div key={m} onMouseDown={e => { e.preventDefault(); submit(m) }}
              style={{ padding:'8px 10px', fontSize:13, cursor:'pointer', color:T.text, fontFamily:'monospace' }}
              onMouseEnter={e => (e.currentTarget.style.background = T.surface2)}
              onMouseLeave={e => (e.currentTarget.style.background = '')}>{m}</div>
          ))}
        </div>
      )}
    </div>
  )
}
