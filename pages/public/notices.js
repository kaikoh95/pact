// The portal's worker for notices. The Mac's request has nothing in it, so what is shown is written here.
addEventListener("install", () => skipWaiting())
addEventListener("push", (event) => event.waitUntil(registration.showNotification("Pact needs you", { tag: "pact" })))
// A tap opens Now.
addEventListener("notificationclick", (event) => {
  event.notification.close()
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      // Which Mac asked is in the address this worker was registered for: /n/<meet>/
      const mac = new URL(registration.scope).pathname.split("/")[2] ?? ""
      if (!open.length) return clients.openWindow(mac ? `/portal/#mac=${mac}` : "/portal/")
      open[0].postMessage({ now: mac })
      return open[0].focus()
    }),
  )
})
