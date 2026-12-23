import { createReadStream } from "node:fs"
import { readFile, stat } from "node:fs/promises"
import { createServer } from "node:http"
import { extname, join, sep } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const root = fileURLToPath(new URL("public", import.meta.url))
const standInFile = fileURLToPath(new URL("test/stand-in.js", import.meta.url))
const types = {
  ".css": "text/css; charset=utf-8", ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8",
  ".mp4": "video/mp4", ".png": "image/png", ".txt": "text/plain; charset=utf-8", ".webp": "image/webp", ".woff2": "font/woff2",
}

// Reads the same _headers file that Cloudflare does: a path pattern, then indented headers.
async function headerRules() {
  const rules = []
  for (const line of (await readFile(join(root, "_headers"), "utf8")).split("\n")) {
    if (!line.trim()) continue
    if (!/^\s/.test(line)) rules.push({ match: new RegExp(`^${line.trim().replaceAll("*", ".*")}$`), headers: [] })
    else rules.at(-1).headers.push([line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()])
  }
  return rules
}

function fileFor(path, standIn) {
  if (standIn && path === "/journey/journey.js") return standInFile
  const file = join(root, path.endsWith("/") ? `${path}index.html` : path)
  return file.startsWith(root + sep) && path !== "/_headers" ? file : null
}

async function answer(request, response, { rules, standIn }) {
  let path, file, info
  try {
    path = decodeURIComponent(new URL(request.url, "http://localhost").pathname)
    file = fileFor(path, standIn)
    info = file && await stat(file)
  } catch {}
  for (const rule of rules) if (rule.match.test(path)) for (const [name, value] of rule.headers) response.setHeader(name, value)
  if (!info?.isFile()) return response.writeHead(404, { "content-type": types[".txt"] }).end("Not found")

  response.setHeader("content-type", types[extname(file)] ?? "application/octet-stream")
  response.setHeader("content-length", info.size)
  if (request.method === "HEAD") return response.end()
  createReadStream(file).pipe(response)
}

export async function serve({ port = 4173, standIn = false } = {}) {
  const rules = await headerRules()
  const server = createServer((request, response) => answer(request, response, { rules, standIn }))
  await new Promise((done, fail) => server.once("error", fail).listen(port, "127.0.0.1", done))
  return server
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const server = await serve()
  console.log(`Pact is at http://127.0.0.1:${server.address().port}`)
}
