import { createReadStream, watch, type FSWatcher } from "node:fs"
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { extname, join, resolve, sep } from "node:path"
import { finished } from "node:stream"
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

/** A made site: its folder and the header rules in it. */
type Site = { root: string; rules: Rule[] }

const siteIn = async (root: string): Promise<Site> => ({
  root,
  rules: headerRules(await readFile(join(root, "_headers"), "utf8")),
})

/**
 * The part of a file a Range header asks for, first and last byte. "none" is a part the file doesn't
 * have. Nothing means the whole file: no header, several ranges, or one that can't be read.
 */
function partOf(header: string | undefined, size: number): [number, number] | "none" | undefined {
  const [, from, to] = header?.match(/^bytes=(\d*)-(\d*)$/) ?? []
  if (!from && !to) return
  if (!from) return Number(to) && size ? [Math.max(0, size - Number(to)), size - 1] : "none"
  if (to && Number(to) < Number(from)) return
  if (Number(from) >= size) return "none"
  return [Number(from), to ? Math.min(Number(to), size - 1) : size - 1]
}

/** Answers each request from the site that is current when it comes in. */
async function listen(port: number, current: () => Site): Promise<Server> {
  // The file behind an address. As on Cloudflare, a page's address leaves out its .html.
  async function find(root: string, path: string) {
    if (path === "/_headers") return
    for (const name of path.endsWith("/") ? [`${path}index.html`] : [path, `${path}.html`]) {
      const file = join(root, name)
      if (!file.startsWith(root + sep)) continue
      const info = await stat(file).catch(() => null)
      if (info?.isFile()) return { file, info }
    }
  }

  // As on Cloudflare, what matches no file goes to the Worker.
  async function pass(root: string, request: IncomingMessage, response: ServerResponse) {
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

  // What matches no file, or a file that can't be read.
  const miss = (root: string, request: IncomingMessage, response: ServerResponse) =>
    pass(root, request, response).catch(() => response.writeHead(500).end())

  async function answer(request: IncomingMessage, response: ServerResponse) {
    const { root, rules } = current()
    let path = ""
    try {
      path = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname)
    } catch {}
    const found = await find(root, path)
    if (path !== "/interest")
      for (const rule of rules)
        if (rule.match.test(path))
          for (const [name, value] of rule.headers) response.setHeader(name, value)
    if (!found) return miss(root, request, response)
    if (path.endsWith(".html"))
      return response.writeHead(307, { location: path.replace(/(index)?\.html$/, "") }).end()
    const { file, info } = found

    // As on Cloudflare: a browser keeps each file, but asks whether there is a newer one before it uses it.
    const tag = `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`
    response.setHeader("cache-control", "public, max-age=0, must-revalidate")
    response.setHeader("etag", tag)
    // Safari on an iPhone asks for a film a part at a time.
    response.setHeader("accept-ranges", "bytes")
    if (request.headers["if-none-match"] === tag) return response.writeHead(304).end()

    // Only a GET can ask for a part. A part of another version of the file is no use, so then the
    // whole of this one is sent.
    const since = request.headers["if-range"]
    const asked = request.method === "GET" && (!since || since === tag)
    const part = asked ? partOf(request.headers.range, info.size) : undefined
    if (part === "none")
      return response
        .writeHead(416, { "content-range": `bytes */${info.size}`, "content-length": 0 })
        .end()
    const [start, end] = part ?? [0, info.size - 1]
    if (part) {
      response.statusCode = 206
      response.setHeader("content-range", `bytes ${start}-${end}/${info.size}`)
    }
    response.setHeader("content-type", types[extname(file)] ?? "application/octet-stream")
    response.setHeader("content-length", end - start + 1)
    if (request.method === "HEAD") return response.end()
    const sending = createReadStream(file, part && { start, end })
    // A browser often drops a film part-way. The file is closed however the response ends.
    finished(response, () => sending.destroy())
    sending
      .on("error", () => {
        // Part of it has gone out: cut it off, so it isn't taken for the whole file.
        if (response.headersSent) return response.destroy()
        for (const name of [
          "accept-ranges",
          "cache-control",
          "content-length",
          "content-range",
          "content-type",
          "etag",
        ])
          response.removeHeader(name)
        void miss(root, request, response)
      })
      .pipe(response)
  }

  const server = createServer((request, response) => void answer(request, response))
  await new Promise<void>((done, fail) =>
    server.once("error", fail).listen(port, "127.0.0.1", done),
  )
  return server
}

/** Serves the made site in one folder the way Cloudflare does, on this machine only. */
export async function serve({ port = 4173, root = here("dist") } = {}): Promise<Server> {
  const site = await siteIn(root)
  return listen(port, () => site)
}

// Removing a folder is housekeeping: if it fails, that is said and the server carries on.
const discard = (folder: string) =>
  rm(folder, { recursive: true, force: true }).catch(error =>
    console.error(`${folder} could not be removed.`, error),
  )

// The whole name of a build's folder, or of the one build() works in beside it. The six characters
// are mkdtemp's. Anything else is someone's own.
const BUILD = /^build-(\d+)-[A-Za-z0-9]{6}(\.build-[A-Za-z0-9]{6})?$/

const alive = (pid: number) => {
  try {
    process.kill(pid, 0) // sends nothing; only asks whether it is there
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH"
  }
}

/** Clears the builds of previews that are gone. A running one's are left alone, and so is all else. */
async function sweep(builds: string) {
  await mkdir(builds, { recursive: true })
  for (const name of await readdir(builds)) {
    const owner = name.match(BUILD)?.[1]
    if (owner && !alive(Number(owner))) await discard(join(builds, name))
  }
}

/**
 * Serves the site while it is worked on. Each build goes to a new folder, and the server moves to it
 * only when the build is whole. The folder before stays until the next move, so that a request
 * already on its way still finds its file.
 */
export async function preview({
  port = 4173,
  make = build as (out: string) => Promise<void>,
  // Not the system's temporary folder: that is cleared of old files, and a preview can run for days.
  builds = here(".preview"),
  // Folders where a change leads to another build.
  watching = [here("src"), here("public")],
} = {}) {
  await sweep(builds)
  async function made(): Promise<Site> {
    // Named for this process, so that another preview knows these are in use.
    const root = await mkdtemp(join(resolve(builds), `build-${process.pid}-`))
    try {
      await make(root)
      return await siteIn(root)
    } catch (error) {
      await discard(root)
      throw error
    }
  }
  const remove = ({ root }: Site) => discard(root)

  let site: Site | undefined
  let before: Site | undefined
  async function move(): Promise<boolean> {
    let next: Site
    try {
      next = await made()
    } catch (error) {
      console.error("The site could not be made.", error)
      return false
    }
    const old = before
    before = site
    site = next
    if (old) await remove(old)
    return true
  }
  // One build at a time. Whatever asks during one shares the single build that follows it.
  let running = Promise.resolve(true)
  let waiting: Promise<boolean> | undefined
  // Once it is closing, nothing more is built: a build started then would be left behind.
  let closing = false
  const again = (): Promise<boolean> =>
    closing
      ? Promise.resolve(false)
      : (waiting ??= running.then(() => {
          waiting = undefined
          return closing ? false : (running = move())
        }))

  // The site stays as fresh as its files. A save can be several changes close together.
  let due: NodeJS.Timeout | undefined
  const changed = () => {
    clearTimeout(due)
    due = setTimeout(() => void again(), 60)
  }
  const watchers: FSWatcher[] = []
  function halt() {
    closing = true
    for (const watcher of watchers) watcher.close()
    clearTimeout(due)
  }
  // Waits for a build that is going, then takes the folders away.
  async function clear() {
    await (waiting ?? running)
    if (before) await remove(before)
    if (site) await remove(site)
  }

  let server: Server
  try {
    // Watching starts before the first build, so that a save during it isn't missed.
    for (const folder of watching)
      watchers.push(
        watch(folder, { recursive: true }, changed).on("error", error =>
          console.error(
            `Changes in ${folder} are no longer seen, so start the preview again: ${error.message}`,
          ),
        ),
      )
    const first = made()
    running = first.then(
      () => true,
      () => false,
    )
    site = await first
    server = await listen(port, () => site as Site)
  } catch (error) {
    halt()
    await clear()
    throw error
  }

  async function close() {
    halt()
    server.closeAllConnections()
    await new Promise(done => server.close(done))
    await clear()
  }
  return { server, again, close }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const starting = preview({
    port: Number(process.env.PORT || 4173),
    // Where the builds go, if not the usual .preview/.
    builds: process.env.PACT_PREVIEW || undefined,
  })
  // Stopped, even while the first build is still going, it takes its folders with it.
  const stop = () =>
    void starting.then(async ({ close }) => {
      await close()
      process.exit(0)
    })
  process.once("SIGINT", stop)
  process.once("SIGTERM", stop)
  const site = await starting
  console.log(`Pact is at http://127.0.0.1:${(site.server.address() as AddressInfo).port}`)
}
