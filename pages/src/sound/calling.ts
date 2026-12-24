// The call this page is on: its microphone and loudspeaker, started by the tap on Call and kept while the person moves
// from page to page. The call itself is the service's. This is only the sound of it here.
import { useSyncExternalStore } from "react"
import type { Commands } from "../../../service/src/contract.ts"
import { onSound, send, sendSound } from "../line.ts"
import { openSound } from "./call.ts"

let sound: ReturnType<typeof openSound> | undefined
let off: (() => void) | undefined
let trouble: string | undefined
let awake: { release(): Promise<void> } | undefined
const levels = new Map<number, number>()
const listeners = new Set<() => void>()
let version = 0, frame = 0

function changed() {
  if (frame) return
  // once for each picture drawn, however many voices there are
  frame = requestAnimationFrame(() => {
    frame = 0
    version++
    listeners.forEach((listener) => listener())
  })
}
const subscribe = (listener: () => void) => (listeners.add(listener), () => void listeners.delete(listener))

/** Whether the call's sound is on this page, what went wrong with the microphone, and how loud each voice is now. */
export function useCalling() {
  useSyncExternalStore(subscribe, () => version)
  return { here: !!sound, trouble, level: (voice: number) => levels.get(voice) ?? 0 }
}

/** The sound here ends. The call is the service's to end. */
export function stopSound() {
  off?.()
  sound?.stop()
  void awake?.release().catch(() => {})
  sound = off = awake = trouble = undefined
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
  }))
  off = onSound((packet) => mine.take(packet))
  changed()
  const started = mine.start()
  // The screen stays on while they talk. They can still lock it.
  void (navigator as { wakeLock?: { request(what: "screen"): Promise<{ release(): Promise<void> }> } }).wakeLock?.request("screen").then((lock) => (sound === mine ? (awake = lock) : void lock.release()), () => {})
  try {
    await send("call", details)
    await started
  } catch (error) {
    if (sound === mine) stopSound()
    throw error
  }
}

export async function endCall(): Promise<void> {
  stopSound()
  await send("hangUp", {})
}

export function muteCall(on: boolean) {
  sound?.mute(on)
  return send("onCall", { muted: on })
}

/** The soft tone that says "I heard you". */
export const heardTone = () => sound?.tone()
