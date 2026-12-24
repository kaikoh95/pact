// The portal's worker for notices. The Mac's request has nothing in it, so what is shown is written here.
addEventListener("install", () => skipWaiting())
addEventListener("push", (event) => event.waitUntil(registration.showNotification("Pact needs you", { tag: "pact" })))
// A tap opens Now.
addEventListener("notificationclick", (event) => {
  event.notification.close()
  event.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((open) => {
      if (!open.length) return clients.openWindow("/")
      open[0].postMessage("now")
      return open[0].focus()
    }),
  )
})
