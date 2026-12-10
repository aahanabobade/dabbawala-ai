import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { createClient } from '@supabase/supabase-js'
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

const STATIONS: Record<
  Station,
  { x: number; y: number; name: string; local: string }
> = {
  andheri: { x: 205, y: 120, name: 'ANDHERI', local: 'अंधेरी' },
  dadar: { x: 245, y: 375, name: 'DADAR', local: 'दादर' },
  churchgate: { x: 200, y: 630, name: 'CHURCHGATE', local: 'चर्चगेट' },
}
const OFFICE = { x: 400, y: 718 }
const NEXT: Record<Station, { x: number; y: number }> = {
  andheri: STATIONS.dadar,
  dadar: STATIONS.churchgate,
  churchgate: OFFICE,
}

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

function position(t: Tiffin, waitingIndex: number) {
  const from = STATIONS[t.station]
  if (t.status === 'carried') {
    const to = NEXT[t.station]
    const lane = (TEAM.indexOf(carrier(t)) - 2) * 38
    const office = t.station === 'churchgate'
    return {
      x: from.x + (to.x - from.x) * (office ? 0.6 : 0.68) + (office ? lane * 0.9 : lane + 40),
      y: from.y + (to.y - from.y) * (office ? 0.45 : 0.68),
    }
  }
  return {
    x: from.x + 50 + (waitingIndex % 6) * 34,
    y: from.y - 30 + Math.floor(waitingIndex / 6) * 38,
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
        <g className="walker">
          <path d="M-5 45 V55 M5 45 V55" stroke="#3a2113" strokeWidth="4" strokeLinecap="round" />
          <path d="M-9 31 Q0 24 9 31 L10 48 H-10 Z" fill="#fff" />
          <circle cy="23" r="7" fill="#b9794f" />
          <path d="M-8 21 Q0 17 8 21 L6 14 H-6 Z" fill="#fff" />
          <text y="68" textAnchor="middle" className="walker-name">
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

function Scenery() {
  const coast =
    'M130 -400 V-10 C90 60 120 130 100 200 C70 270 150 310 135 380 C120 440 170 480 140 540 C110 600 95 650 125 700 C140 730 130 750 150 770 V1200'
  return (
    <>
      <defs>
        <pattern id="waves" width="56" height="32" patternUnits="userSpaceOnUse">
          <path d="M4 10 Q11 4 18 10 T32 10 M30 26 Q37 20 44 26 T58 26" className="wave" />
        </pattern>
        <pattern id="blocks" width="92" height="84" patternUnits="userSpaceOnUse">
          <rect x="8" y="10" width="20" height="26" rx="3" />
          <rect x="34" y="10" width="34" height="14" rx="3" />
          <rect x="34" y="30" width="16" height="30" rx="3" />
          <rect x="58" y="40" width="24" height="18" rx="3" />
          <rect x="10" y="50" width="16" height="22" rx="3" />
        </pattern>
      </defs>
      <rect x="-2000" y="-400" width="4000" height="1600" fill="url(#waves)" />
      <path className="land" d={`${coast} H3000 V-400 Z`} />
      <path className="blocks" d={`${coast} H3000 V-400 Z`} fill="url(#blocks)" />
      <path className="beach" d={coast} />

      {[
        [10, 96],
        [-60, 420],
        [45, 560],
      ].map(([x, y]) => (
        <g key={y} className="boat" transform={`translate(${x} ${y})`}>
          <path d="M-18 0 H18 L11 10 H-11 Z" fill="#7a1f3d" />
          <path d="M1 -3 V-30 L17 -3 Z" fill="#fff" />
          <path d="M-2 -3 V-22 L-14 -3 Z" fill="#ffc21a" />
        </g>
      ))}

      {[
        [138, 40],
        [122, 196],
        [160, 455],
        [132, 590],
      ].map(([x, y]) => (
        <g key={y} className="palm" transform={`translate(${x} ${y})`}>
          <path d="M0 0 Q3 -12 0 -22" />
          <path className="leaf" d="M0 -22 Q-12 -28 -16 -16 M0 -22 Q12 -28 16 -16 M0 -22 Q-6 -34 -14 -32 M0 -22 Q6 -34 14 -32" />
        </g>
      ))}

      <path className="track" d="M205 -400 V120 L245 375 L200 630" />
      <path className="sleepers" d="M205 -400 V120 L245 375 L200 630" />
      <g className="train">
        {[-34, 0, 34].map((x) => (
          <g key={x} transform={`translate(${x} 0)`}>
            <rect x="-16" y="-8" width="32" height="16" rx="4" fill="#7a1f3d" />
            <rect x="-16" y="-2" width="32" height="4" fill="#ffc21a" />
          </g>
        ))}
        <animateMotion
          dur="16s"
          repeatCount="indefinite"
          rotate="auto"
          keyTimes="0;1"
          path="M205 -120 V120 L245 375 L200 630 L245 375 L205 120 V-120"
        />
      </g>
      <path className="road" d="M200 630 L372 706" />

      <g transform="translate(375 628)" className="offices">
        <path d="M0 92 V40 H34 V92 Z M78 92 V46 H112 V92 Z" />
        <path d="M34 92 V24 H78 V92 Z" />
        <path d="M34 24 Q56 -14 78 24 Z" className="dome" />
        <path d="M53 4 V-18 H59 V4 Z" className="dome" />
        <path className="windows" d="M8 52 h7 v12 h-7z M20 52 h7 v12 h-7z M86 58 h7 v12 h-7z M98 58 h7 v12 h-7z M42 38 h8 v14 h-8z M62 38 h8 v14 h-8z M50 92 V72 Q56 64 62 72 V92 Z" />
      </g>
    </>
  )
}

export default function App() {
  const { tiffins, rain, rainSeenAt, rescued, live, now } = useLiveTiffins()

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

  const places = new Map<string, { x: number; y: number }>()
  const queue: Record<Station, number> = { andheri: 0, dadar: 0, churchgate: 0 }
  for (const t of moving) {
    const index = t.status === 'waiting' ? queue[t.station]++ : 0
    places.set(t.id, position(t, index))
  }
  // A fixed drawing order lets each tiffin glide instead of jumping
  const drawn = [...moving].sort((a, b) => a.id.localeCompare(b.id))

  return (
    <main className={raining ? 'app raining' : 'app'}>
      <section className="side">
        <h1>Dabbawala AI</h1>
        <p className="intro">
          Five AI dabbawalas carry your message across Mumbai in ten languages.
          Rain can stop a dabbawala. It can’t stop the delivery.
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
                  {down
                    ? 'Caught in the rain'
                    : load
                      ? `Carrying ${load.language}`
                      : 'Free'}
                </span>
              </li>
            )
          })}
        </ul>
        {!live && <p className="live">Connecting to the live map…</p>}
      </section>

      <section className="map" aria-label="Map of Mumbai's Western line">
        <svg viewBox="0 0 520 760" role="img" aria-label="Tiffins on the move">
          <Scenery />

          {Object.values(STATIONS).map((s) => (
            <g key={s.name} transform={`translate(${s.x} ${s.y})`}>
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
          ))}

          {drawn.map((t) => {
            const p = places.get(t.id)!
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
        <div className="score">
          <p>
            <strong>{delivered}</strong> of {run.length} delivered
          </p>
          <p>
            <strong>{rescued.size}</strong> rescued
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
