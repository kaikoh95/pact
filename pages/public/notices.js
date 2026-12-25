// The portal's worker for notices. The Mac's request for "Pact needs you" has nothing in it, so what is shown is written
// here. A notice of a room's chat comes sealed to this browser, and names the room and who wrote: never what was written.
// A notice of a promise comes the same way, and names the promise: never what it found.
addEventListener("install", () => skipWaiting())
const short = (words) => String(words ?? "").replace(/\s+/g, " ").trim().slice(0, 60)
function shown(event) {
  let chat, promise
  try {
    const said = event.data?.json()
    chat = said?.chat
    promise = said?.promise
  } catch {
    // not for this version: said as any other
  }
  if (promise && typeof promise === "object") {
    return registration.showNotification("Your Pact has news on a promise", { body: short(promise.title), tag: "pact-promise", renotify: true, data: { promises: true } })
  }
  if (!chat || typeof chat !== "object" || typeof chat.circle !== "string") return registration.showNotification("Pact needs you", { tag: "pact" })
  const by = (Array.isArray(chat.by) ? chat.by : []).map(short).filter(Boolean)
  const who = by.length === 0 ? "Someone" : by.length === 1 ? by[0] : by.length === 2 ? `${by[0]} and ${by[1]}` : `${by[0]} and ${by.length - 1} others`
  return registration.showNotification(short(chat.room) || "A room", {
    body: `${who} ${chat.job ? "started a shared job" : "wrote"}`, tag: `pact-room-${chat.circle}`, renotify: true, data: { room: chat.circle },
  })
}
addEventListener("push", (event) => event.waitUntil(shown(event)))
// A tap opens Now, or the room the notice was about.
addEventListener("notificationclick", (event) => {
  const room = event.notification.data?.room
  const promises = event.notification.data?.promises
  event.notification.close()
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      // Which Mac asked is in the address this worker was registered for: /n/<meet>/
      const mac = new URL(registration.scope).pathname.split("/")[2] ?? ""
      if (!open.length) return clients.openWindow(mac ? `/portal/#mac=${mac}` : "/portal/")
      open[0].postMessage({ now: mac, ...(room && { room }), ...(promises && { promises: true }) })
      return open[0].focus()
    }),
  )
})
