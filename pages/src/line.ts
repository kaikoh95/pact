// The two-way line to the service, for both pages. It opens once, keeps a key of its own,
// and after a gap comes back by itself and asks only for what it missed.
import { useEffect, useSyncExternalStore } from "react"
import type { Commands, Patch, Tell, Views } from "../../service/src/contract.ts"

export type Line = "open" | "coming back" | "shut out"

const WAITS = [0, 1000, 2000, 5000, 15000]
const NOT_SENT = "Pact can’t be reached just now, so nothing was sent."
const NOT_ANSWERED = "The line dropped before Pact answered. Check what happened before you try again."
const KEY = "pact.key"

let socket: WebSocket | undefined
let welcomed = false
let state: Line = "open"
let tries = 0
let waiting: number | undefined
let code: string | undefined
let asked = ""
let last = 0

const views = new Map<string, { data: unknown; v: number }>()
const wanted = new Map<string, number>() // how many parts of the page show each view
const pending = new Map<number, { message: string; sent: boolean; resolve(got: unknown): void; reject(why: Error): void }>()
const listeners = new Set<() => void>()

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

/** The code comes in the address and leaves it at once, so it stays out of history and bookmarks. */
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
  const hello = code ? { code } : key() ? { key: key()! } : undefined
  if (!hello) return become("shut out")
  const line = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/line`)
  socket = line
  // A line that opens and then says nothing is as good as lost.
  const patience = setTimeout(() => line.close(), 10_000)
  line.onopen = () => line.send(JSON.stringify({ hello }))
  line.onmessage = (event) => {
    if (socket !== line) return
    const message = JSON.parse(String(event.data)) as Tell | { welcome: { key: string } }
    if ("welcome" in message) {
      clearTimeout(patience)
      try {
        localStorage.setItem(KEY, message.welcome.key)
      } catch {
        // Without storage the next visit needs a new code.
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
      return
    }
    heard(message)
  }
  line.onclose = (event) => {
    clearTimeout(patience)
    if (socket !== line) return
    socket = undefined
    welcomed = false
    // Never sent again by itself: it may already have happened.
    for (const command of pending.values()) command.reject(new Error(command.sent ? NOT_ANSWERED : NOT_SENT))
    pending.clear()
    if (event.code === 4401) {
      // A used code, in a browser that already has a key.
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
if (typeof window !== "undefined") {
  takeCode() // before the page is loaded: the Mac app clears the address then
  addEventListener("online", now)
  document.addEventListener("visibilitychange", () => document.visibilityState === "visible" && now())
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

function patch(data: any, entry: Patch[number]): unknown {
  const [[head, ...rest]] = entry as [(string | number)[]]
  if (head === undefined) return entry.length === 1 ? null : entry[1]
  const copy = Array.isArray(data) ? data.slice() : { ...data }
  if (rest.length) copy[head] = patch(copy[head], (entry.length === 1 ? [rest] : [rest, entry[1]]) as Patch[number])
  else if (entry.length === 2) copy[head] = entry[1]
  else if (Array.isArray(copy)) copy.splice(head as number, 1)
  else delete copy[head]
  return copy
}

function heard(message: Tell) {
  if ("id" in message) {
    const command = pending.get(message.id)
    pending.delete(message.id)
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

/** Tells the service which views are on screen now, once the page has settled. */
function watch() {
  queueMicrotask(() => {
    for (const name of views.keys()) if (!wanted.has(name)) views.delete(name)
    if (!welcomed) return
    const names = [...wanted.keys()].sort().join("\n")
    if (names === asked) return
    asked = names
    socket!.send(JSON.stringify({ watch: Object.fromEntries([...wanted.keys()].map((name) => [name, views.get(name)?.v ?? 0])) }))
  })
}

/** A view, kept up to date. undefined until it arrives, null if there is no such thing. */
export function useView<K extends keyof Views>(name: K): Views[K] | null | undefined {
  useEffect(() => {
    start()
    wanted.set(name as string, (wanted.get(name as string) ?? 0) + 1)
    watch()
    return () => {
      const left = wanted.get(name as string)! - 1
      if (left) wanted.set(name as string, left)
      else wanted.delete(name as string)
      watch()
    }
  }, [name])
  return useSyncExternalStore(subscribe, () => views.get(name as string)?.data) as Views[K] | null | undefined
}

/** Asks for something. Rejects with the service's own words. */
export function send<K extends keyof Commands>(command: K, details: Commands[K][0]): Promise<Commands[K][1]> {
  start()
  return new Promise((resolve, reject) => {
    if (state !== "open") return reject(new Error(NOT_SENT))
    const id = ++last
    const sending = { message: JSON.stringify({ id, do: command, with: details }), sent: welcomed, resolve: resolve as (got: unknown) => void, reject }
    pending.set(id, sending)
    if (welcomed) socket!.send(sending.message)
  })
}

export function useLine(): Line {
  useEffect(start, [])
  return useSyncExternalStore(subscribe, () => state)
}
