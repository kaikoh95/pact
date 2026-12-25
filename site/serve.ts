import { createReadStream, watch, type FSWatcher } from "node:fs"
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import { extname, join, resolve, sep } from "node:path"
import { finished } from "node:stream"
import { fileURLToPath, pathToFileURL } from "node:url"
import { build, type List } from "./build.ts"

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

export const STAND_IN: List = { url: "", key: "local" }

export type Rule = { match: RegExp; headers: [name: string, value: string][] }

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

type Site = { root: string; rules: Rule[] }

const siteIn = async (root: string): Promise<Site> => ({
  root,
  rules: headerRules(await readFile(join(root, "_headers"), "utf8")),
})

function partOf(header: string | undefined, size: number): [number, number] | "none" | undefined {
  const [, from, to] = header?.match(/^bytes=(\d*)-(\d*)$/) ?? []
  if (!from && !to) return
  if (!from) return Number(to) && size ? [Math.max(0, size - Number(to)), size - 1] : "none"
  if (to && Number(to) < Number(from)) return
  if (Number(from) >= size) return "none"
  return [Number(from), to ? Math.min(Number(to), size - 1) : size - 1]
}

async function listen(port: number, current: () => Site): Promise<Server> {
  async function find(root: string, path: string) {
    if (path === "/_headers") return
    for (const name of path.endsWith("/") ? [`${path}index.html`] : [path, `${path}.html`]) {
      const file = join(root, name)
      if (!file.startsWith(root + sep)) continue
      const info = await stat(file).catch(() => null)
      if (info?.isFile()) return { file, info }
    }
  }

  async function miss(root: string, request: IncomingMessage, response: ServerResponse) {
    if (request.method === "POST" && request.url === "/rest/v1/rpc/register_interest")
      return response.writeHead(204).end()
    try {
      const lost = await readFile(join(root, "404.html"))
      response.writeHead(404, { "content-type": HTML }).end(lost)
    } catch {
      response.writeHead(500).end()
    }
  }

  async function answer(request: IncomingMessage, response: ServerResponse) {
    const { root, rules } = current()
    let path = ""
    try {
      path = decodeURIComponent(new URL(request.url ?? "/", "http://localhost").pathname)
    } catch {}
    const found = await find(root, path)
    for (const rule of rules)
      if (rule.match.test(path))
        for (const [name, value] of rule.headers) response.setHeader(name, value)
    if (!found) return miss(root, request, response)
    if (path.endsWith(".html"))
      return response.writeHead(307, { location: path.replace(/(index)?\.html$/, "") }).end()
    const { file, info } = found

    const tag = `"${info.size.toString(36)}-${Math.round(info.mtimeMs).toString(36)}"`
    response.setHeader("cache-control", "public, max-age=0, must-revalidate")
    response.setHeader("etag", tag)
    // Safari on an iPhone asks for a film a part at a time.
    response.setHeader("accept-ranges", "bytes")
    if (request.headers["if-none-match"] === tag) return response.writeHead(304).end()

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

export async function serve({ port = 4173, root = here("dist") } = {}): Promise<Server> {
  const site = await siteIn(root)
  return listen(port, () => site)
}

const discard = (folder: string) =>
  rm(folder, { recursive: true, force: true }).catch(error =>
    console.error(`${folder} could not be removed.`, error),
  )

const BUILD = /^build-(\d+)-[A-Za-z0-9]{6}(\.build-[A-Za-z0-9]{6})?$/

const alive = (pid: number) => {
  try {
    process.kill(pid, 0) // sends nothing; only asks whether it is there
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code !== "ESRCH"
  }
}

async function sweep(builds: string) {
  await mkdir(builds, { recursive: true })
  for (const name of await readdir(builds)) {
    const owner = name.match(BUILD)?.[1]
    if (owner && !alive(Number(owner))) await discard(join(builds, name))
  }
}

export async function preview({
  port = 4173,
  make = (out: string) => build(out, undefined, STAND_IN),
  // Not the system's temporary folder: that is cleared of old files, and a preview can run for days.
  builds = here(".preview"),
  watching = [here("src"), here("public")],
} = {}) {
  await sweep(builds)
  async function made(): Promise<Site> {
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
  let running = Promise.resolve(true)
  let waiting: Promise<boolean> | undefined
  let closing = false
  const again = (): Promise<boolean> =>
    closing
      ? Promise.resolve(false)
      : (waiting ??= running.then(() => {
          waiting = undefined
          return closing ? false : (running = move())
        }))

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
    builds: process.env.PACT_PREVIEW || undefined,
  })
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
