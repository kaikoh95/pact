// "Pact needs you", in this browser: allowing it, giving the Mac the address its push service wakes, and taking the
// notice away once the page is looked at. Each Mac has a worker of its own, since each has a key of its own.
import { send } from "../line.ts"
import { go } from "../app/router.tsx"
import type { Notices, NoticeState } from "../wire.ts"

const bytes = (key: string) => Uint8Array.from(atob(key.replaceAll("-", "+").replaceAll("_", "/")), (c) => c.charCodeAt(0))
const same = (a: ArrayBuffer | null | undefined, b: string) => !!a && String(new Uint8Array(a)) === String(bytes(b))

function active(registration: ServiceWorkerRegistration) {
  const worker = registration.installing ?? registration.waiting
  if (registration.active || !worker) return Promise.resolve()
  return new Promise<void>((done) => worker.addEventListener("statechange", () => worker.state === "activated" && done()))
}

export function noticesFor(meet: string): Notices | undefined {
  // An iPhone or iPad allows them only to a page that was added to its Home Screen.
  const apart = /iPhone|iPad|iPod/.test(navigator.userAgent) && !matchMedia("(display-mode: standalone)").matches
  const can = "serviceWorker" in navigator && "PushManager" in globalThis && "Notification" in globalThis
  if (!apart && !can) return

  const scope = `/n/${meet}/`
  let state: NoticeState = apart ? "home" : "off"
  let told = "" // the address the Mac was last told of, while this page is open
  const watchers = new Set<() => void>()
  const become = (next: NoticeState) => {
    state = next
    watchers.forEach((look) => look())
  }
  const registered = () => navigator.serviceWorker.getRegistration(scope)
  const subscription = async () => (await registered())?.pushManager.getSubscription()
  // keys: what the push service gave this browser to seal a notice to. With them the Mac can name a room in one
  const tell = async (sub: PushSubscription | null) => {
    const keys = sub?.toJSON().keys
    await send("notices", { endpoint: sub?.endpoint ?? null, ...(keys?.p256dh && keys.auth && { keys: { p256dh: keys.p256dh, auth: keys.auth } }) })
    told = sub?.endpoint ?? ""
  }

  if (!apart) {
    // Whoever looks at the page has come, so what the notice was for is in front of them.
    const seen = () => {
      if (document.visibilityState === "visible") void registered().then(async (one) => (await one?.getNotifications())?.forEach((notice) => notice.close()))
    }
    document.addEventListener("visibilitychange", seen)
    seen()
    // A tap on the notice opens Now, of the Mac that asked.
    navigator.serviceWorker.addEventListener("message", (event) => {
      const asked = event.data === "now" ? meet : (Object(event.data) as { now?: unknown }).now
      if (typeof asked !== "string") return
      // a notice of a room's chat opens that room
      const room = (Object(event.data) as { room?: unknown }).room
      const to = typeof room === "string" && /^[\w-]{1,64}$/.test(room) ? `/circles/${room}` : "/"
      if (asked === meet || !asked) return go(to)
      chooseMac(asked)
      location.assign(import.meta.env.BASE_URL)
    })
    navigator.serviceWorker.startMessages()
  }

  return {
    state: () => state,
    watch(changed) {
      watchers.add(changed)
      return () => void watchers.delete(changed)
    },
    async look(key) {
      if (apart) return
      const sub = await subscription()
      if (Notification.permission === "denied") return become("blocked")
      if (Notification.permission !== "granted" || !sub || !same(sub.options.applicationServerKey, key)) return become("off")
      become("on")
      if (told !== sub.endpoint) await tell(sub)
    },
    async on(key) {
      // Asked first of all, while the press still counts.
      const allowed = await Notification.requestPermission()
      if (allowed !== "granted") return become(allowed === "denied" ? "blocked" : "off")
      const registration = await navigator.serviceWorker.register("/notices.js", { scope })
      await active(registration)
      let sub = await registration.pushManager.getSubscription()
      if (sub && !same(sub.options.applicationServerKey, key)) {
        await sub.unsubscribe()
        sub = null
      }
      sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) })
      await tell(sub)
      become("on")
    },
    async off() {
      await tell(null)
      await (await subscription())?.unsubscribe()
      become("off")
    },
  }
}

/** The Mac this browser shows from here on, among those it is paired with. */
export function chooseMac(meet: string): void {
  try {
    localStorage.setItem("pact.mac", meet)
  } catch {
    // Without storage the first Mac is shown each time.
  }
}
