import { createReadStream, watch } from "node:fs"
import { readFile, stat } from "node:fs/promises"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { extname, join, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { build } from "./build.ts"
import worker from "./worker.ts"

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
const types: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/vnd.microsoft.icon",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
}
const HTML = "text/html; charset=utf-8"

export type Rule = { match: RegExp; headers: [name: string, value: string][] }

/** Reads a _headers file the way Cloudflare does: a path pattern, then indented headers. */
export function headerRules(text: string): Rule[] {
  const rules: Rule[] = []
  for (const line of text.split("\n")) {
    if (!line.trim()) continue
    if (!/^\s/.test(line))
      rules.push({ match: new RegExp(`^${line.trim().replaceAll("*", ".*")}$`), headers: [] })
    else
      rules
        .at(-1)
        ?.headers.push([
          line.slice(0, line.indexOf(":")).trim(),
          line.slice(line.indexOf(":") + 1).trim(),
        ])
  }
  return rules
}

/** Serves the made site the way Cloudflare does, on this machine only. */
export async function serve({ port = 4173, root = here("dist") } = {}): Promise<Server> {
  const rules = headerRules(await readFile(join(root, "_headers"), "utf8"))

  // The file behind an address. As on Cloudflare, a page's address leaves out its .html.
  async function find(path: string) {
    if (path === "/_headers") return
    for (const name of path.endsWith("/") ? [`${path}index.html`] : [path, `${path}.html`]) {
      const file = join(root, name)
      if (!file.startsWith(root + sep)) continue
      const info = await stat(file).catch(() => null)
      if (info?.isFile()) return { file, info }
    }
  }

  // As on Cloudflare, what matches no file goes to the Worker.
  async function pass(request: IncomingMessage, response: ServerResponse) {
    const origin = `http://127.0.0.1:${request.socket.localPort}`
    // A stand-in for the list: it takes each email and keeps nothing.
    if (request.method === "POST" && request.url === "/rest/v1/rpc/pact_interest")
      return response.writeHead(204).end()
    const bare = request.method === "GET" || request.method === "HEAD"
    const lost = async () =>
      new Response(await readFile(join(root, "404.html")), {
        status: 404,
        headers: { "content-type": HTML },
      })
    const env = {
      SUPABASE_URL: origin,
      SUPABASE_KEY: "local",
      LIMIT: { limit: async () => ({ success: true }) },
      ASSETS: { fetch: lost },
    }
    const init = {
      method: request.method,
      headers: request.headers,
      ...(!bare && { body: request, duplex: "half" }),
    } as RequestInit
    const reply = await worker.fetch(new Request(new URL(request.url ?? "/", origin), init), env)
    response
      .writeHead(reply.status, Object.fromEntries(reply.headers))
      .end(Buffer.from(await reply.arrayBuffer()))
  }

  async function answer(request: IncomingMessage, response: ServerResponse) {
    let path = ""
    try {
      path = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname)
    } catch {}
    const found = await find(path)
    if (path !== "/interest")
      for (const rule of rules)
        if (rule.match.test(path))
          for (const [name, value] of rule.headers) response.setHeader(name, value)
    if (!found) return pass(request, response).catch(() => response.writeHead(500).end())
    if (path.endsWith(".html"))
      return response.writeHead(307, { location: path.replace(/(index)?\.html$/, "") }).end()
    const { file, info } = found

    // As on Cloudflare: a browser keeps each file, but asks whether there is a newer one before it uses it.
    const tag = `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`
    response.setHeader("cache-control", "public, max-age=0, must-revalidate")
    response.setHeader("etag", tag)
    if (request.headers["if-none-match"] === tag) return response.writeHead(304).end()

    response.setHeader("content-type", types[extname(file)] ?? "application/octet-stream")
    response.setHeader("content-length", info.size)
    if (request.method === "HEAD") return response.end()
    createReadStream(file).pipe(response)
  }

  const server = createServer((request, response) => void answer(request, response))
  await new Promise<void>((done, fail) =>
    server.once("error", fail).listen(port, "127.0.0.1", done),
  )
  return server
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await build()
  // The site stays as fresh as its files: a change to one makes it again, one making at a time.
  let due: NodeJS.Timeout | undefined
  let making = Promise.resolve()
  const again = () => {
    clearTimeout(due)
    due = setTimeout(() => {
      making = making
        .then(() => build())
        .catch(error => console.error("The site could not be made.", error))
    }, 60)
  }
  for (const folder of ["src", "public"]) watch(here(folder), { recursive: true }, again)
  const server = await serve()
  console.log(`Pact is at http://127.0.0.1:${(server.address() as AddressInfo).port}`)
}
