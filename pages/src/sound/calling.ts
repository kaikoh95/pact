import { useSyncExternalStore } from "react"
import type { Commands } from "../../../service/src/contract.ts"
import { onSound, send, sendSound } from "../line.ts"
import { phoneSound, phoneStart } from "../app/call-words.ts"
import { away } from "../wire.ts"
import { openSound } from "./call.ts"

let sound: ReturnType<typeof openSound> | undefined
let off: (() => void) | undefined
let trouble: string | undefined
let awake: { release(): Promise<void> } | undefined
let phone = phoneStart
let unwatch: (() => void) | undefined
const levels = new Map<number, number>()
const listeners = new Set<() => void>()
let version = 0, frame = 0

function changed() {
  if (frame) return
  frame = requestAnimationFrame(() => {
    frame = 0
    version++
    listeners.forEach((listener) => listener())
  })
}
const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener))

export function useCalling() {
  useSyncExternalStore(subscribe, () => version)
  return { here: !!sound, trouble, level: (voice: number) => levels.get(voice) ?? 0, keepOpen: phone.keepOpen, taken: phone.taken }
}

export function stopSound() {
  off?.()
  sound?.stop()
  void awake?.release().catch(() => {})
  unwatch?.()
  sound = off = awake = trouble = unwatch = undefined
  phone = phoneStart
  levels.clear()
  changed()
}

/** To be called from the tap on Call: Safari allows neither the microphone nor the sound without one. */
export async function startCall(details: Commands["call"][0]): Promise<void> {
  stopSound()
  const mine = (sound = openSound({
    send: (packet) => void sendSound(packet),
    loud: (voice, level) => (levels.set(voice, level), changed()),
    trouble: (words) => ((trouble = words), changed()),
    taken: (on) => ((phone = phoneSound(phone, on ? "taken" : "on")), changed()),
  }))
  if (away()) {
    const seen = () => {
      phone = phoneSound(phone, document.hidden ? "hidden" : "shown")
      if (!document.hidden) void mine.resume().then((on) => { if (!on && sound === mine) phone = phoneSound(phone, "taken"); changed() })
      changed()
    }
    document.addEventListener("visibilitychange", seen)
    unwatch = () => document.removeEventListener("visibilitychange", seen)
  }
  off = onSound((packet) => mine.take(packet))
  changed()
  const started = mine.start()
  void (navigator as { wakeLock?: { request(what: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock?.request("screen").then((lock) => (sound === mine ? (awake = lock) : void lock.release()), () => {})
  try {
    await send("call", details)
    await started
  } catch (error) {
    if (sound === mine) stopSound()
    throw error
  }
}

export async function goOnCall(): Promise<void> {
  const mine = sound
  if (mine && await mine.resume()) {
    phone = phoneSound(phone, "on")
    return changed()
  }
  await startCall({})
}

export function readKeepOpen() {
  phone = phoneSound(phone, "read")
  changed()
}

export async function endCall(): Promise<void> {
  stopSound()
  await send("hangUp", {})
}

export function muteCall(on: boolean) {
  sound?.mute(on)
  return send("onCall", { muted: on })
}

export const heardTone = () => sound?.tone()
