import { useEffect, useRef } from 'react'
import type { Map as CityMap } from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { STYLE, type View } from './geo'

export function BaseMap({ view }: { view: View }) {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<CityMap | null>(null)
  const latest = useRef(view)

  useEffect(() => {
    latest.current = view
    map.current?.resize()
    map.current?.jumpTo({ center: view.center, zoom: view.zoom })
  }, [view])

  useEffect(() => {
    let removed = false
    import('maplibre-gl')
      .then(({ default: maplibre }) => {
        if (removed || !box.current) return
        map.current = new maplibre.Map({
          container: box.current,
          style: STYLE,
          center: latest.current.center,
          zoom: latest.current.zoom,
          interactive: false,
          attributionControl: { compact: false },
        })
        map.current.on('error', ({ error }) => console.error(error))
      })
      .catch(console.error)
    return () => {
      removed = true
      map.current?.remove()
      map.current = null
    }
  }, [])

  return <div className="basemap" ref={box} aria-hidden="true" />
}

// Sunset over Mumbai: the Sea Link, the Gateway of India and a kaali-peeli taxi
export function Skyline() {
  return (
    <svg className="skyline" viewBox="0 0 300 210" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
      <rect width="300" height="210" fill="#ffc02e" />
      <path d="M0 104 H300 V210 H0 Z" fill="#fb9d36" />
      <path d="M0 134 H300 V210 H0 Z" fill="#f2703a" />
      <circle cx="196" cy="146" r="38" fill="#fff0b8" />
      <path d="M4 118 q5 -5 9 0 q5 -5 9 0 M268 112 q4 -4 8 0 q4 -4 8 0" fill="none" stroke="#7a1f3d" strokeWidth="1.8" />
      <g fill="#c9443d">
        <path d="M222 160 V126 H234 V112 H246 V134 H256 V104 H268 V122 H280 V96 H292 V160 Z" />
      </g>
      <g stroke="#7a1f3d" fill="none">
        <path d="M0 158 H118" strokeWidth="3" />
        <path d="M48 160 L58 102 L68 160" strokeWidth="3.5" />
        <path d="M58 106 L6 158 M58 110 L18 158 M58 114 L30 158 M58 118 L42 158 M58 106 L110 158 M58 110 L98 158 M58 114 L86 158 M58 118 L74 158" strokeWidth="1" />
      </g>
      <path d="M0 160 H300 V188 H0 Z" fill="#1d7f88" />
      <path d="M180 167 H212 M170 174 H224 M186 181 H206 M24 172 H50 M80 178 H104" stroke="#fff0b8" strokeWidth="2" strokeLinecap="round" />
      <g fill="#7a1f3d">
        <path d="M126 188 V136 H140 V128 H182 V136 H196 V188 H174 V160 Q161 138 148 160 V188 H142 V168 Q136 158 132 168 V188 Z M190 188 V168 Q186 158 180 168 V188 Z" />
        <path d="M138 128 V116 Q141 109 144 116 V128 Z M150 128 V118 Q153 111 156 118 V128 Z M166 128 V118 Q169 111 172 118 V128 Z M178 128 V116 Q181 109 184 116 V128 Z" />
      </g>
      <rect y="188" width="300" height="22" fill="#2a2024" />
      <path d="M0 199 H300" stroke="#fff0b8" strokeWidth="1.5" strokeDasharray="12 10" />
      <g transform="translate(232 176)">
        <path d="M0 22 V12 L9 10 L15 0 H37 L44 10 L55 12 V22 Z" fill="#171314" />
        <path d="M11 10 L16 1 H36 L42 10 Z" fill="#ffc02e" />
        <path d="M14 9 L17.500 3 H25 V9 Z M28 9 V3 H35 L39 9 Z" fill="#bfe3e6" />
        <rect y="14" width="55" height="3" fill="#ffc02e" />
        <circle cx="12" cy="23" r="5" fill="#171314" stroke="#ddd" strokeWidth="2" />
        <circle cx="43" cy="23" r="5" fill="#171314" stroke="#ddd" strokeWidth="2" />
      </g>
    </svg>
  )
}
