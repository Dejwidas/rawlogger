import type { CSSProperties } from 'react'

// Małe przyciski akcji przy wpisach (edytuj, usuń, + seria). Kolor i ramka
// muszą mieć kontrast z tłem karty (#181818), inaczej giną na telefonie.
export const actionBtn: CSSProperties = {
  background:'none', border:'1px solid #444', borderRadius:5, padding:'2px 9px',
  fontSize:11, cursor:'pointer', color:'#aaa', fontFamily:'inherit',
}

// Akcja jako sam tekst, bez ramki (+ notatka, + alternatywa).
export const textBtn: CSSProperties = {
  background:'none', border:'none', padding:0, fontSize:11, cursor:'pointer', color:'#999', fontFamily:'inherit',
}

// Rozmiar interfejsu. Style są w pikselach, więc skalujemy całą stronę
// (CSS zoom na <html>), razem z polami do stukania. Wybór jest per urządzenie.
export const TEXT_SIZES = [
  { key:'s', label:'A',   name:'normalny',  zoom:1 },
  { key:'m', label:'A+',  name:'większy',   zoom:1.15 },
  { key:'l', label:'A++', name:'największy', zoom:1.3 },
] as const
export type TextSize = typeof TEXT_SIZES[number]['key']

const TEXT_SIZE_KEY = 'rl-text-size'

export function getTextSize(): TextSize {
  const saved = localStorage.getItem(TEXT_SIZE_KEY)
  return TEXT_SIZES.find(s => s.key === saved)?.key ?? 's'
}

export function setTextSize(key: TextSize) {
  localStorage.setItem(TEXT_SIZE_KEY, key)
  document.documentElement.style.zoom = String(TEXT_SIZES.find(s => s.key === key)!.zoom)
}

// Wykonywany przed pierwszym malowaniem, żeby strona nie skakała po załadowaniu.
export const textSizeBootScript =
  `try{var z=${JSON.stringify(Object.fromEntries(TEXT_SIZES.map(s => [s.key, s.zoom])))}[localStorage.getItem('${TEXT_SIZE_KEY}')];` +
  `if(z)document.documentElement.style.zoom=z}catch(e){}`
