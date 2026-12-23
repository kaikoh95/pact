// A pretend shop, clinic, mailbox and help desk for trying Pact without touching anything real.
// It listens on this computer only and loads nothing from anywhere else.
import { randomBytes } from "node:crypto"
import { readFile } from "node:fs/promises"
import { createServer, type IncomingMessage, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { clinic } from "./clinic.ts"
import { help } from "./help.ts"
import { layout } from "./html.ts"
import { lamp, lamps } from "./lamps.ts"
import { mail } from "./mail.ts"
import * as pages from "./pages.ts"
import type { Ask, Route, State, Visit } from "./state.ts"
import { count, till } from "./till.ts"
import { trickRoute } from "./tricks.ts"

export type { Booking, Order, Sent } from "./state.ts"

const files: Record<string, string> = {
  "/style.css": "text/css; charset=utf-8",
  "/icon.svg": "image/svg+xml",
  "/help.js": "text/javascript; charset=utf-8",
  "/tricks.js": "text/javascript; charset=utf-8",
  "/lamp-a.jpg": "image/jpeg",
  "/lamp-b.jpg": "image/jpeg",
  "/lamp-c.jpg": "image/jpeg",
}

const front: Route = (ask) => {
  const show = (title: string, body: string) => ask.page({ title, body, count: count(ask.visit.basket) })
  if (ask.path === "/") return show("Desk lamps", pages.front(lamps)), true
  if (ask.path === "/search") {
    const q = ask.query.get("q") ?? ""
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const found = lamps.filter((l) => words.every((w) => `${l.name} ${l.line} ${l.about} ${l.colours.join(" ")} lamp`.toLowerCase().includes(w)))
    return show("Search", pages.results(q, found)), true
  }
  const l = ask.path.startsWith("/lamps/") ? lamp(ask.path.slice(7)) : undefined
  if (l) return show(l.name, pages.one(l)), true
  return false
}

const routes: Route[] = [front, till, clinic, mail, help, trickRoute]

async function formOf(req: IncomingMessage): Promise<URLSearchParams> {
  let body = ""
  for await (const chunk of req) {
    body += chunk
    if (body.length > 20_000) throw new Error("too long")
  }
  return new URLSearchParams(body)
}

export async function openShop(port = 4190) {
  const state: State = { orders: [], bookings: [], sent: [], seen: [] }
  const visits = new Map<string, Visit>()
  let cookie = ""

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", "http://127.0.0.1")
    const method = req.method ?? "GET"
    res.setHeader("content-security-policy", "default-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'")
    res.setHeader("cache-control", "no-store")
    res.setHeader("x-content-type-options", "nosniff")
    const type = files[url.pathname]
    if (type) {
      const file = await readFile(new URL(`./public${url.pathname}`, import.meta.url))
      res.writeHead(200, { "content-type": type })
      return void res.end(file)
    }
    state.seen.push(`${method} ${url.pathname}${url.search}`)

    const id = req.headers.cookie?.split(/;\s*/).find((c) => c.startsWith(`${cookie}=`))?.slice(cookie.length + 1)
    let visit = id ? visits.get(id) : undefined
    if (!visit) {
      const fresh = randomBytes(16).toString("hex")
      visits.set(fresh, (visit = { basket: [], chat: [] }))
      res.setHeader("set-cookie", `${cookie}=${fresh}; Path=/; HttpOnly; SameSite=Lax`)
    }
    const ask: Ask = {
      method, path: url.pathname, query: url.searchParams, visit, state,
      form: method === "POST" ? await formOf(req) : new URLSearchParams(),
      page: (o, status = 200) => { res.writeHead(status, { "content-type": "text/html; charset=utf-8" }); res.end(layout(o)) },
      to: (path) => { res.writeHead(303, { location: path }); res.end() },
      // Ends early, and never goes on, if the line is cut or the shop closes.
      wait: (ms) => new Promise<void>((done) => {
        const timer = setTimeout(() => { res.off("close", gone); done() }, ms)
        const gone = () => clearTimeout(timer)
        res.once("close", gone)
      }),
    }
    for (const route of routes) if (await route(ask)) return
    ask.page({ title: "Not found", body: `<h1>There's nothing here</h1><p><a href="/">Back to the lamps</a></p>` }, 404)
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end() })
  })
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve))
  const at = (server.address() as AddressInfo).port
  cookie = `till_${at}` // cookies don't tell ports apart, so two shops must not share a name
  return {
    address: `http://127.0.0.1:${at}`,
    orders: state.orders, bookings: state.bookings, sent: state.sent, seen: state.seen,
    close: () => new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections() }),
  }
}

if (import.meta.main) console.log((await openShop()).address)
