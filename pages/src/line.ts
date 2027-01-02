import { useEffect, useRef, useSyncExternalStore } from "react"
import type { Commands, Tell, Views, Welcome } from "../../service/src/contract.ts"
import { patch } from "../../service/src/patch.ts"
import { practiceView, realOnly } from "./app/practice-data.ts"
import { away, hello as given, openWire, type Over, type Wire } from "./wire.ts"

export type Line = "open" | "coming back" | "shut out"

const WAITS = [0, 1000, 2000, 5000, 15000]
const NOT_SENT = "Pact can’t be reached just now, so nothing was sent."
const OFFLINE = "No Mac of yours is online, so nothing was sent. Turn one on and open Pact there."
const NOT_ANSWERED = "The line dropped before Pact answered. Check what happened before you try again."
const KEY = "pact.key"
const SLOW = 5000

let socket: Wire | undefined
let welcomed = false
let state: Line = "open"
let tries = 0
let waiting: number | undefined
let code: string | undefined
let asked = ""
let opened = false
let last = 0

const views = new Map<string, { data: unknown; v: number }>()
const wanted = new Map<string, number>()
const pending = new Map<number, { message: string; sent: boolean; late?: boolean; resolve(got: unknown): void; reject(why: Error): void }>()
const listeners = new Set<() => void>()
const pictures = new Set<(piece: Uint8Array, over: Over) => void>()
const sounds = new Set<(packet: Uint8Array) => void>()

/** What this browser saw last, for while no Mac of the person can be reached. */
let before: { at: number; views: Record<string, unknown> } | undefined
let unreached = false
const offline = new WeakMap<object, unknown>()

function shown(name: string): unknown {
  const data = views.has(name) ? views.get(name)!.data : unreached ? before?.views[name] : undefined
  if (!unreached || typeof data !== "object" || data === null || (name !== "myMacs" && name !== "account")) return data
  if (!offline.has(data)) {
    const macs = (data as { macs?: object[] }).macs
    offline.set(data, { ...data, ...(macs && { macs: name === "account" ? [] : macs.map((mac) => ({ ...mac, reach: "away", locked: undefined })) }) })
  }
  return offline.get(data)
}

/** saw: what to show for what no Mac says now. */
export function noMac(on: boolean, saw?: typeof before) {
  if (saw) before = saw
  if (on === unreached) return
  unreached = on
  if (!on) now()
  changed()
}
export const useNoMac = (): { at?: number } | undefined => {
  const on = useSyncExternalStore(subscribe, () => unreached)
  return on ? { ...(before && { at: before.at }) } : undefined
}
export const seenNow = (keep: (name: string) => boolean): Record<string, unknown> => Object.fromEntries([...views].filter(([name, one]) => keep(name) && one.data != null).map(([name, one]) => [name, one.data]))
const backs = new Set<() => void>()
/** The line is open again after it was gone. */
export function onBack(listener: () => void) {
  backs.add(listener)
  return () => void backs.delete(listener)
}
export const onSeen = (listener: () => void) => subscribe(listener)

const changed = () => listeners.forEach((listener) => listener())
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
function become(next: Line) {
  if (state === next) return
  state = next
  changed()
}

const key = () => {
  try {
    return localStorage.getItem(KEY) ?? undefined
  } catch {
    return undefined
  }
}

/** The code leaves the address at once, so it stays out of history and bookmarks. */
function takeCode() {
  const found = /^#code=(.+)$/.exec(location.hash)
  if (!found) return false
  code = decodeURIComponent(found[1]!)
  history.replaceState(history.state, "", location.pathname + location.search)
  return true
}

function connect() {
  clearTimeout(waiting)
  waiting = undefined
  const hello = given() ?? (code ? { code } : key() ? { key: key()! } : undefined)
  if (!hello) return become("shut out")
  const line = openWire()
  socket = line
  line.onpicture = (piece, over) => socket === line && pictures.forEach((look) => look(piece, over))
  line.onsound = (packet) => socket === line && sounds.forEach((hear) => hear(packet))
  line.onopen = () => line.send(JSON.stringify({ hello }))
  line.onmessage = (text) => {
    if (socket !== line) return
    const message = JSON.parse(text) as Tell | Welcome
    if ("welcome" in message) {
      try {
        if (message.welcome.key) localStorage.setItem(KEY, message.welcome.key)
      } catch {
      }
      code = undefined
      welcomed = true
      tries = 0
      asked = ""
      become("open")
      watch()
      for (const command of pending.values()) {
        line.send(command.message)
        command.sent = true
      }
      if (opened) backs.forEach((listener) => listener())
      opened = true
      return
    }
    heard(message)
  }
  line.onclose = (event) => {
    if (socket !== line) return
    socket = undefined
    welcomed = false
    // Never sent again by itself: it may already have happened.
    for (const command of pending.values()) command.reject(new Error(command.sent ? NOT_ANSWERED : NOT_SENT))
    pending.clear()
    changed()
    if (event.code === 4401) {
      if ("code" in hello && key()) {
        code = undefined
        return connect()
      }
      return become("shut out")
    }
    become("coming back")
    waiting = window.setTimeout(connect, WAITS[Math.min(tries++, WAITS.length - 1)])
  }
}

function start() {
  if (socket || waiting !== undefined || state === "shut out") return
  connect()
}

const now = () => {
  if (waiting !== undefined) connect()
}
export const again = now
if (typeof window !== "undefined") {
  takeCode()
  addEventListener("online", now)
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") now()
    watch()
  })
  addEventListener("hashchange", () => {
    if (!takeCode()) return
    state = "open"
    changed()
    const old = socket
    socket = undefined
    old?.close()
    connect()
  })
}

function heard(message: Tell) {
  if ("id" in message) {
    const command = pending.get(message.id)
    pending.delete(message.id)
    if (command?.late) changed()
    if (message.ok) command?.resolve(message.got)
    else command?.reject(new Error(message.why))
    return
  }
  if (!wanted.has(message.view)) return
  const had = views.get(message.view)
  if ("all" in message) views.set(message.view, { data: message.all, v: message.v })
  else if (had) views.set(message.view, { data: message.set.reduce(patch, had.data), v: message.v })
  changed()
}

function watch() {
  queueMicrotask(() => {
    for (const name of views.keys()) if (!wanted.has(name)) views.delete(name)
    if (!welcomed) return
    const showing = away() && document.visibilityState === "hidden" ? [] : [...wanted.keys()]
    const hidden = !away() && document.visibilityState === "hidden" ? true : undefined
    const names = showing.sort().join("\n")
    const key = hidden ? `hidden\n${names}` : names
    if (key === asked) return
    asked = key
    socket!.send(JSON.stringify({ watch: Object.fromEntries(showing.map((name) => [name, views.get(name)?.v ?? 0])), hidden }))
    socket!.watched?.()
  })
}

function want(names: string[]) {
  start()
  for (const name of names) wanted.set(name, (wanted.get(name) ?? 0) + 1)
  watch()
  return () => {
    for (const name of names) {
      const left = wanted.get(name)! - 1
      if (left) wanted.set(name, left)
      else wanted.delete(name)
    }
    watch()
  }
}

const real = (name: string) => {
  const data = shown(name)
  return name === "circles" && data ? realOnly(data as Views["circles"]) : data
}

export function useView<K extends keyof Views>(name: K | undefined): Views[K] | null | undefined {
  const fixed = practiceView(name)
  useEffect(() => (name === undefined || fixed ? undefined : want([name as string])), [name])
  return useSyncExternalStore(subscribe, () => (name === undefined ? undefined : fixed ?? real(name as string))) as Views[K] | null | undefined
}

export function useViews<K extends keyof Views>(names: K[]): (Views[K] | null | undefined)[] {
  const all = names.join("\n")
  useEffect(() => (all ? want(all.split("\n")) : undefined), [all])
  const last = useRef<unknown[]>([])
  return useSyncExternalStore(subscribe, () => {
    const next = names.map((name) => shown(name as string))
    if (next.length !== last.current.length || next.some((data, i) => data !== last.current[i])) last.current = next
    return last.current
  }) as (Views[K] | null | undefined)[]
}

export function send<K extends keyof Commands>(command: K, details: Commands[K][0]): Promise<Commands[K][1]> {
  start()
  return new Promise((resolve, reject) => {
    if (unreached) return reject(new Error(OFFLINE))
    if (state !== "open") return reject(new Error(NOT_SENT))
    const id = ++last
    const sending = { message: JSON.stringify({ id, do: command, with: details }), sent: welcomed, resolve: resolve as (got: unknown) => void, reject }
    pending.set(id, sending)
    if (welcomed) socket!.send(sending.message)
    if (away()) {
      setTimeout(() => {
        const still = pending.get(id)
        if (!still) return
        still.late = true
        changed()
      }, SLOW)
    }
  })
}

export const useSlow = () => useSyncExternalStore(subscribe, () => [...pending.values()].some((command) => command.late))

export function useLine(): Line {
  useEffect(start, [])
  return useSyncExternalStore(subscribe, () => state)
}

export function onPicture(look: (piece: Uint8Array, over: Over) => void) {
  pictures.add(look)
  return () => void pictures.delete(look)
}
export const answerPicture = (message: Uint8Array, over: Over) => welcomed && socket?.picture(message, over)

export function onSound(hear: (packet: Uint8Array) => void) {
  sounds.add(hear)
  return () => void sounds.delete(hear)
}
export const sendSound = (packet: Uint8Array) => welcomed && socket?.sound(packet)
