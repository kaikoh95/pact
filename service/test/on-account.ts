// A portal with accounts on this computer: the real meeting point, and in front of it a stand-in for the part that asks a
// sign-in server, which groups Macs by account and passes on who wants to come in.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer, request as ask } from "node:http"
import { connect, type AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { WebSocket, WebSocketServer } from "ws"
import { startLocal } from "../../relay/test/local.ts"

const URL_ = "https://test-sign-in.supabase.co", CLIENT = "0a1b2c3d-0000-4000-8000-000000000001"
const PROJECT = { url: URL_, key: "sb_publishable_testtesttest", client: CLIENT, name: "Test" }
export const ANA = "0a1b2c3d-0000-4000-8000-00000000000a", BEN = "0a1b2c3d-0000-4000-8000-00000000000b"
const part = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
export const tokenOf = (account: string) => `${part({ alg: "none" })}.${part({ iss: `${URL_}/auth/v1`, client_id: CLIENT, aud: "authenticated", role: "authenticated", is_anonymous: false, sub: account, exp: Math.floor(Date.now() / 1000) + 86_400 })}.x`
const whose = (token: string | undefined): string | undefined => { try { return (JSON.parse(Buffer.from(token!.split(".")[1]!, "base64url").toString()) as { sub: string }).sub } catch { return } }

const real = globalThis.fetch
globalThis.fetch = (async (to: string | URL | Request, o?: RequestInit) => {
  const address = String(to instanceof Request ? to.url : to)
  if (!address.startsWith(URL_)) return real(to, o)
  const id = whose(new Headers(o?.headers).get("authorization")?.replace("Bearer ", ""))
  return address.endsWith("/auth/v1/user") && id ? Response.json({ id, role: "authenticated", is_anonymous: false, email_confirmed_at: "2026-01-01", user_metadata: { name: "Ana" } }) : new Response(null, { status: 401 })
}) as typeof fetch

type Mac = { account: string; about: { meet: string; line: string; name: string; about?: object }; ws: WebSocket }

export async function startAccounts(o: { assets?: string } = {}) {
  const macs = new Set<Mac>(), asked = new Map<number, (yes: boolean) => void>(), sockets = new WebSocketServer({ noServer: true })
  let port = 0, n = 0
  const tell = (account: string) => { const all = [...macs].filter(mac => mac.account === account); for (const mac of all) mac.ws.send(JSON.stringify({ macs: all.map(one => one.about) })) }
  /** What the portal passes to a Mac when somebody wants to come in. force: to a Mac of any account, as a portal that lies would. */
  async function enter(token: string, body: { meet: string }, force = false): Promise<boolean> {
    const mac = [...macs].find(one => one.about.meet === body.meet && (force || one.account === whose(token)))
    if (!mac) return false
    const at = ++n
    return new Promise(done => { asked.set(at, done); mac.ws.send(JSON.stringify({ enter: { ...body, token, n: at } })) })
  }
  const server = createServer(async (request, response) => {
    if (request.url === "/account/config") return void response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(PROJECT))
    if (request.url === "/account/enter") {
      const all: Buffer[] = []
      for await (const piece of request) all.push(piece as Buffer)
      return void response.writeHead(await enter(request.headers.authorization!.slice(7), JSON.parse(Buffer.concat(all).toString())) ? 204 : 403).end()
    }
    request.pipe(ask({ port, host: "127.0.0.1", path: request.url, method: request.method, headers: request.headers }, got => { response.writeHead(got.statusCode!, got.headers); got.pipe(response) }).on("error", () => response.destroy()))
  })
  server.on("upgrade", (request, socket, head) => {
    const url = new URL(request.url!, "http://x")
    if (!url.pathname.startsWith("/account/mac/")) {
      const on = connect(port, "127.0.0.1", () => {
        on.write(`${request.method} ${request.url} HTTP/1.1\r\n${Array.from({ length: request.rawHeaders.length / 2 }, (_, i) => `${request.rawHeaders[i * 2]}: ${request.rawHeaders[i * 2 + 1]}`).join("\r\n")}\r\n\r\n`)
        on.write(head)
        socket.pipe(on).pipe(socket)
      })
      on.on("error", () => socket.destroy())
      socket.on("error", () => on.destroy())
      return
    }
    sockets.handleUpgrade(request, socket, head, ws => {
      const mac: Mac = { account: whose(request.headers["x-pact-account"] as string)!, ws, about: { meet: url.pathname.split("/")[3]!, line: url.searchParams.get("line")!, name: url.searchParams.get("name")! } }
      for (const old of macs) if (old.about.meet === mac.about.meet) macs.delete(old)
      macs.add(mac)
      tell(mac.account)
      ws.on("message", data => {
        const said = JSON.parse(String(data)) as { entered?: number; refused?: number; about?: object }
        if (said.entered !== undefined) asked.get(said.entered)?.(true)
        if (said.refused !== undefined) asked.get(said.refused)?.(false)
        if (said.about) { mac.about = { ...mac.about, about: said.about }; tell(mac.account) }
      })
      ws.on("close", () => { if (macs.delete(mac)) tell(mac.account) })
    })
  })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const local = await startLocal({ portal: at, ...o })
  port = Number(new URL(local.at).port)
  return {
    at, enter,
    macs: () => [...macs].map(mac => ({ account: mac.account, ...mac.about })),
    /** A folder for a Mac. account: the one it is signed in to. */
    home(account?: string, since = 1): string {
      const home = mkdtempSync(join(tmpdir(), "pact-stamps-"))
      if (account) writeFileSync(join(home, "account.json"), JSON.stringify({ id: account, name: "Ana", since, tokens: { access: tokenOf(account), refresh: "r", until: Date.now() + 20 * 86_400_000 } }))
      return home
    },
    drop: (home: string) => rmSync(home, { recursive: true, force: true }),
    async stop() {
      server.closeAllConnections()
      for (const mac of macs) mac.ws.terminate()
      server.close()
      await local.stop()
      local.remove()
    },
  }
}
