import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createClient } from '@supabase/supabase-js'
import { makeView, type Point, type Size, type View } from './geo'
import { BaseMap, Skyline } from './Scenery'
import './App.css'

const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_KEY,
)

const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:8000'

type Station = 'andheri' | 'dadar' | 'churchgate'

type Tiffin = {
  id: string
  order_id: string
  language: string
  station: Station
  status: 'waiting' | 'carried' | 'delivered' | 'failed'
  translation: string | null
  carried_by: string | null
  attempts: number
  created_at: string
  updated_at: string
}

type Rain = { id: number; created_at: string; victims: string[] }

const TEAM = ['Raju', 'Shyam', 'Ganesh', 'Sunil', 'Vitthal']
const RAIN_MS = 8000
const DOWN_MS = 7000
const RUN_WINDOW_MS = 10 * 60 * 1000
const COLUMNS =
  'id,order_id,language,station,status,translation,carried_by,attempts,created_at,updated_at'

// Real dabbawalas paint codes on their lids. Ours show the language.
const LIDS: Record<string, { mark: string; color: string }> = {
  Hindi: { mark: 'हि', color: '#d1495b' },
  Marathi: { mark: 'म', color: '#e07a1f' },
  Gujarati: { mark: 'ગુ', color: '#2a7f62' },
  Tamil: { mark: 'த', color: '#7a4ea3' },
  Telugu: { mark: 'తె', color: '#1c6fb5' },
  Kannada: { mark: 'ಕ', color: '#b0353f' },
  Malayalam: { mark: 'മ', color: '#3d7d2c' },
  Bengali: { mark: 'বা', color: '#a8467f' },
  Punjabi: { mark: 'ਪੰ', color: '#946000' },
  Odia: { mark: 'ଓ', color: '#0f7c86' },
}
const LANGUAGES = Object.keys(LIDS)

const STATIONS: Record<Station, { name: string; local: string }> = {
  andheri: { name: 'ANDHERI', local: 'अंधेरी' },
  dadar: { name: 'DADAR', local: 'दादर' },
  churchgate: { name: 'CHURCHGATE', local: 'चर्चगेट' },
}
const COLUMNS_PER_ROW = 6

const time = (value: string) => new Date(value).getTime()
const carrier = (t: Tiffin) => t.carried_by?.split('-')[0] ?? ''

// A tiffin is stranded if the dabbawala holding it was caught in the rain
function isStranded(t: Tiffin, rain: Rain | null) {
  return (
    t.status === 'carried' &&
    rain !== null &&
    rain.victims.includes(carrier(t)) &&
    time(t.updated_at) <= time(rain.created_at) + 4000
  )
}

function position(t: Tiffin, waitingIndex: number, view: View): Point {
  const from = view.stations[t.station]
  if (t.status === 'carried') {
    const lane = TEAM.indexOf(carrier(t))
    if (t.station === 'churchgate') {
      return { x: from.x + 76 + lane * 48, y: from.y + 58 }
    }
    const to = view.stations[t.station === 'andheri' ? 'dadar' : 'churchgate']
    return {
      x: from.x + (to.x - from.x) * 0.5 + 44 + lane * 50,
      y: from.y + (to.y - from.y) * 0.5,
    }
  }
  const row = Math.floor(waitingIndex / COLUMNS_PER_ROW)
  return {
    x: from.x + 46 + (waitingIndex % COLUMNS_PER_ROW) * 34,
    // Churchgate stacks upwards, to leave room for the offices below
    y: from.y - 8 + (t.station === 'churchgate' ? -38 * row : 38 * row),
  }
}

function useLiveTiffins() {
  const [tiffins, setTiffins] = useState<Record<string, Tiffin>>({})
  const [rain, setRain] = useState<Rain | null>(null)
  const [rainSeenAt, setRainSeenAt] = useState(0)
  const [rescued, setRescued] = useState<Set<string>>(new Set())
  const [live, setLive] = useState(false)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(clock)
  }, [])

  useEffect(() => {
    let current: Record<string, Tiffin> = {}
    let latestRain: Rain | null = null

    const save = (t: Tiffin) => {
      const old = current[t.id]
      if (old && time(old.updated_at) > time(t.updated_at)) return
      if (
        old &&
        isStranded(old, latestRain) &&
        t.status === 'carried' &&
        t.carried_by !== old.carried_by
      ) {
        setRescued((before) => new Set(before).add(t.id))
      }
      current = { ...current, [t.id]: t }
    }

    const load = async () => {
      const [tiffinResult, rainResult] = await Promise.all([
        supabase
          .from('tiffins')
          .select(COLUMNS)
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('rain_events')
          .select('id,created_at,victims')
          .order('id', { ascending: false })
          .limit(1),
      ])
      if (tiffinResult.error) console.error(tiffinResult.error)
      if (rainResult.error) console.error(rainResult.error)
      latestRain = (rainResult.data?.[0] as Rain) ?? latestRain
      setRain(latestRain)
      ;(tiffinResult.data as Tiffin[] | null)?.forEach(save)
      setTiffins(current)
    }

    load()
    const channel = supabase
      .channel('map')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'tiffins' },
        (payload) => {
          if (payload.eventType === 'DELETE') return
          save(payload.new as Tiffin)
          setTiffins(current)
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'rain_events' },
        (payload) => {
          if (payload.eventType === 'DELETE') return
          latestRain = payload.new as Rain
          setRain(latestRain)
          setRainSeenAt(Date.now())
        },
      )
      .subscribe((status) => {
        setLive(status === 'SUBSCRIBED')
        if (status === 'SUBSCRIBED') load()
      })

    return () => {
      supabase.removeChannel(channel)
    }
  }, [])

  return { tiffins, rain, rainSeenAt, rescued, live, now }
}

// Returns an error message, or null if it worked
async function send(path: string, body?: object): Promise<string | null> {
  try {
    const response = await fetch(`${API_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    })
    if (response.ok) return null
    const { detail } = await response.json()
    return typeof detail === 'string'
      ? detail
      : 'Please write a message of up to 200 characters.'
  } catch {
    return 'Couldn’t reach the kitchen. Please try again in a minute.'
  }
}

// Render's free plan sleeps when idle. Wake it when someone visits, and keep
// it awake while they are looking at the page.
function useKitchenAwake() {
  const [awake, setAwake] = useState<boolean | null>(null)

  useEffect(() => {
    let stopped = false
    let timer: number

    const ping = async () => {
      let ok = true
      if (!document.hidden) {
        const slow = window.setTimeout(() => !stopped && setAwake(false), 2000)
        ok = await fetch(`${API_URL}/health`).then(
          (response) => response.ok,
          () => false,
        )
        clearTimeout(slow)
        if (stopped) return
        setAwake(ok)
      }
      timer = window.setTimeout(ping, ok ? 5 * 60 * 1000 : 5000)
    }

    ping()
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [])

  return awake
}

function OrderForm() {
  const awake = useKitchenAwake()
  const [message, setMessage] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setSending(true)
    const problem = await send('/orders', { message })
    setError(problem)
    if (!problem) setMessage('')
    setSending(false)
  }

  return (
    <form className="order" onSubmit={submit}>
      <label htmlFor="message">Your message</label>
      <p>We will translate it into 10 Indian languages.</p>
      <input
        id="message"
        value={message}
        onChange={(event) => setMessage(event.target.value)}
        maxLength={200}
        placeholder="Your lunch is on the way"
        required
      />
      <button disabled={sending || !message.trim()}>
        {sending ? 'Packing tiffins…' : 'Send ten tiffins'}
      </button>
      {awake === false && (
        <p className="waking" role="status">
          Waking up the dabbawalas. This can take a minute…
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  )
}

function RainButton() {
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const pour = async () => {
    setSending(true)
    setError(await send('/rain'))
    setSending(false)
  }

  return (
    <div className="rain-control">
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button onClick={pour} disabled={sending}>
        Make it rain
      </button>
    </div>
  )
}

function Lid({ language }: { language: string }) {
  const lid = LIDS[language]
  return (
    <span className="lid" style={{ background: lid?.color }} aria-hidden="true">
      {lid?.mark}
    </span>
  )
}

function Cap() {
  return (
    <svg className="face" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="18" r="10" fill="#b9794f" />
      <path d="M5 15 Q16 10 27 15 L25 7 Q16 2 7 7 Z" fill="#fff" />
      <path d="M11 22 Q16 26 21 22" fill="none" stroke="#3a2113" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

function TiffinMark({ tiffin, stranded }: { tiffin: Tiffin; stranded: boolean }) {
  const lid = LIDS[tiffin.language]
  const walking = tiffin.status === 'carried' && !stranded
  return (
    <>
      {walking && (
        <g className="cyclist">
          <g className="wheel"><circle cy="30" r="10" /><path d="M-10 30 H10 M0 20 V40" /></g>
          <g className="wheel"><circle cx="34" cy="30" r="10" /><path d="M24 30 H44 M34 20 V40" /></g>
          <path className="frame" d="M-12 15 H10 M0 30 L10 14 L28 14 L16 30 H0 M10 14 L16 30 M34 30 L27 10 H32" />
          <path d="M11 11 L21 18 L16 30" className="leg" />
          <path d="M7 12 L13 -9 L22 -7 L17 13 Z" fill="#fff" className="kurta" />
          <path d="M18 -4 L23 5 L30 9" className="arm" />
          <circle cx="20" cy="-15" r="6.500" fill="#b9794f" />
          <path d="M12 -17 Q20 -21 28 -17 L26 -24 H15 Z" fill="#fff" className="kurta" />
          <text x="17" y="54" textAnchor="middle" className="cyclist-name">
            {carrier(tiffin)}
          </text>
        </g>
      )}
      <g className={stranded ? 'tiffin-art stranded' : 'tiffin-art'}>
        <path d="M-9 -9 V-18 H9 V-9" className="handle" />
        <rect x="-13" y="1" width="26" height="12" rx="3" className="steel" />
        <rect x="-14" y="-12" width="28" height="18" rx="5" className="lid-top" fill={lid?.color} />
        <text y="2" textAnchor="middle">
          {lid?.mark}
        </text>
      </g>
    </>
  )
}

function About() {
  const dialog = useRef<HTMLDialogElement>(null)
  const [open, setOpen] = useState(false)

  const show = () => {
    setOpen(true)
    dialog.current?.showModal()
  }

  return (
    <>
      <button className="about-button" onClick={show}>
        About this project
      </button>
      <dialog
        ref={dialog}
        aria-label="About this project"
        onClose={() => setOpen(false)}
        onClick={(event) => event.target === dialog.current && dialog.current.close()}
      >
        <button className="close" onClick={() => dialog.current?.close()}>
          Close
        </button>
        {open && <iframe src="/about.html" title="About Dabbawala AI" />}
      </dialog>
    </>
  )
}

function useSize() {
  const box = useRef<HTMLElement>(null)
  const [size, setSize] = useState<Size | null>(null)

  useEffect(() => {
    if (!box.current) return
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect
      if (width && height) setSize({ width, height })
    })
    observer.observe(box.current)
    return () => observer.disconnect()
  }, [])

  return [box, size] as const
}

function railPath(view: View) {
  return 'M' + view.rail.map((p) => `${p.x} ${p.y}`).join(' L')
}

export default function App() {
  const { tiffins, rain, rainSeenAt, rescued, live, now } = useLiveTiffins()

  const [mapBox, size] = useSize()
  const view = useMemo(() => size && makeView(size), [size])

  // "This run" is every order placed within 10 minutes of the newest one
  const run = useMemo(() => {
    const all = Object.values(tiffins)
    const newest = Math.max(0, ...all.map((t) => time(t.created_at)))
    return all
      .filter((t) => newest - time(t.created_at) < RUN_WINDOW_MS)
      .sort(
        (a, b) =>
          time(a.created_at) - time(b.created_at) ||
          LANGUAGES.indexOf(a.language) - LANGUAGES.indexOf(b.language),
      )
  }, [tiffins])

  const latestOrder = run[run.length - 1]?.order_id
  const register = run.filter((t) => t.order_id === latestOrder)
  const delivered = run.filter((t) => t.status === 'delivered').length
  const moving = run.filter((t) => t.status === 'waiting' || t.status === 'carried')
  const raining = now - rainSeenAt < RAIN_MS

  const places = new Map<string, Point>()
  const queue: Record<Station, number> = { andheri: 0, dadar: 0, churchgate: 0 }
  for (const t of moving) {
    const index = t.status === 'waiting' ? queue[t.station]++ : 0
    if (view) places.set(t.id, position(t, index, view))
  }
  // A fixed drawing order lets each tiffin glide instead of jumping
  const drawn = [...moving].sort((a, b) => a.id.localeCompare(b.id))

  return (
    <main className={raining ? 'app raining' : 'app'}>
      <section className="side">
        <header className="hero">
          <Skyline />
          <p className="local-name" lang="mr">मुंबईचा डब्बावाला</p>
          <h1>Dabbawala AI</h1>
        </header>
        <p className="intro">
          Five AI dabbawalas cycle your message across Mumbai in ten
          languages. Rain can stop them, but not the delivery.
        </p>
        <About />

        <OrderForm />

        <h2>The team</h2>
        <ul className="team">
          {TEAM.map((name) => {
            const down =
              now - rainSeenAt < DOWN_MS && !!rain?.victims.includes(name)
            const load = run.find(
              (t) =>
                t.status === 'carried' &&
                carrier(t) === name &&
                !isStranded(t, rain),
            )
            return (
              <li key={name} className={down ? 'down' : ''}>
                <Cap />
                <strong>{name}</strong>
                <span>
                  {down ? 'Down!' : (load?.language ?? 'Free')}
                </span>
              </li>
            )
          })}
        </ul>
        {!live && <p className="live">Connecting to the live map…</p>}
      </section>

      <section className="map" ref={mapBox} aria-label="Map of Mumbai's Western line">
        {view && <BaseMap view={view} />}
        {view && (
        <svg
          className="overlay"
          viewBox={`0 0 ${view.width} ${view.height}`}
          role="img"
          aria-label="Tiffins on the move"
        >
          <path className="track" d={railPath(view)} />
          <path className="sleepers" d={railPath(view)} />
          <g className="train">
            {[-30, 0, 30].map((x) => (
              <g key={x} transform={`translate(${x} 0)`}>
                <rect x="-14" y="-7" width="28" height="14" rx="3" fill="#7a1f3d" />
                <rect x="-14" y="-2" width="28" height="4" fill="#ffc21a" />
              </g>
            ))}
            <animateMotion
              key={`${view.width}x${view.height}`}
              dur="20s"
              repeatCount="indefinite"
              rotate="auto"
              path={railPath(view)}
            />
          </g>

          <g
            transform={`translate(${view.stations.churchgate.x} ${view.stations.churchgate.y})`}
          >
            <path className="road" d="M0 0 V60 H50" />
            <rect className="plate" x="46" y="18" width="268" height="104" rx="14" />
            <text className="plate-name" x="302" y="112" textAnchor="end">Fort offices</text>
          </g>

          {(Object.keys(queue) as Station[]).map((name) => {
            const count = queue[name]
            if (!count) return null
            const at = view.stations[name]
            const rows = Math.ceil(count / COLUMNS_PER_ROW)
            const height = rows * 38 + 10
            return (
              <rect
                key={name}
                className="plate"
                x={at.x + 24}
                y={name === 'churchgate' ? at.y + 16 - height : at.y - 34}
                width={Math.min(count, COLUMNS_PER_ROW) * 34 + 10}
                height={height}
                rx="12"
              />
            )
          })}

          {(Object.keys(STATIONS) as Station[]).map((id) => {
            const s = STATIONS[id]
            const at = view.stations[id]
            return (
            <g key={id} transform={`translate(${at.x} ${at.y})`}>
              <circle r="9" className="stop" />
              <g transform="translate(-165 -27)">
                <rect width="146" height="54" rx="4" className="board" />
                <text x="73" y="23" className="board-local">
                  {s.local}
                </text>
                <text x="73" y="43" className="board-name">
                  {s.name}
                </text>
              </g>
            </g>
            )
          })}

          {drawn.map((t) => {
            const p = places.get(t.id)
            if (!p) return null
            return (
              <g
                key={t.id}
                className={`tiffin ${t.status}`}
                style={{ transform: `translate(${p.x}px, ${p.y}px)` }}
              >
                <TiffinMark tiffin={t} stranded={isStranded(t, rain)} />
              </g>
            )
          })}
        </svg>
        )}
        <div className="rain" aria-hidden="true" />
        <RainButton />
        {raining && (
          <p className="alert" role="status">
            Mumbai rains!{' '}
            {rain?.victims.length ? `${rain.victims.join(', ')} went down.` : ''}
          </p>
        )}
      </section>

      <section className="register">
        <div className="indicator">
          <p>
            Delivered <strong>{delivered}/{run.length}</strong>
          </p>
          <p>
            Rescued <strong>{rescued.size}</strong>
          </p>
        </div>
        <h2>Delivery register</h2>
        {register.length === 0 && (
          <p className="empty">No orders yet. Place one to see it here.</p>
        )}
        <ul>
          {register.map((t) => (
            <li key={t.id} className={t.status}>
              <Lid language={t.language} />
              <div>
                <strong>{t.language}</strong>
                <p>
                  {t.status === 'delivered'
                    ? t.translation
                    : t.status === 'failed'
                      ? 'Could not be translated'
                      : isStranded(t, rain)
                        ? 'Stranded, waiting for rescue'
                        : t.status === 'carried'
                          ? `Leaving ${t.station[0].toUpperCase() + t.station.slice(1)}`
                          : `Waiting at ${t.station[0].toUpperCase() + t.station.slice(1)}`}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </main>
  )
}
