// Pact's tools over MCP, for an AI program that only takes them that way. It listens on 127.0.0.1 only, and each run
// has a token of its own.
import { randomBytes } from "node:crypto"
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http"
import type { AddressInfo } from "node:net"
import type { Got, Use } from "./brains/brain.ts"
import { tools } from "./brief.ts"

const VERSIONS = ["2025-03-26", "2025-06-18", "2025-11-25"]
const MOST = 1024 * 1024
// A window of 60,000 signs has to arrive whole. Without this, Claude Code writes anything over 50,000 to a file of its own.
const listed = tools.map(one => ({ name: one.name, description: one.about, inputSchema: one.takes, _meta: { "anthropic/maxResultSizeChars": 200_000 } }))

type Run = { use: Use; open: Set<() => void> } // open: ends the calls that are being answered
type Message = { id?: unknown; method?: unknown; params?: any }

const content = ({ words, window, picture }: Got) => [
  ...(words ? [{ type: "text", text: words }] : []),
  ...(window === undefined ? [] : [{ type: "text", text: window }]),
  ...(picture === undefined ? [] : [{ type: "image", data: picture, mimeType: "image/jpeg" }]),
]

export function openMcp(o: { every?: number } = {}) {
  const runs = new Map<string, Run>()
  let server: Promise<Server> | undefined

  function call(run: Run, id: unknown, params: any, response: ServerResponse) {
    const cut = new AbortController()
    response.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store" }).flushHeaders()
    // a question can wait overnight, and a quiet line would be given up
    const still = setInterval(() => response.write(": still waiting\n\n"), o.every ?? 15_000)
    const end = () => { cut.abort(); response.destroy() }
    run.open.add(end)
    response.on("close", () => {
      clearInterval(still)
      run.open.delete(end)
      if (!response.writableFinished) cut.abort()
    })
    void run.use(String(params?.name), params?.arguments ?? {}, cut.signal).then(got => {
      if (!response.destroyed) response.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id, result: { content: content(got) } })}\n\n`)
    }, () => response.destroy())
  }

  function reply(response: ServerResponse, id: unknown, body: { result: unknown } | { error: { code: number; message: string } }) {
    response.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, ...body }))
  }

  function hear(run: Run, { id, method, params }: Message, response: ServerResponse) {
    if (id === undefined || method === undefined) return void response.writeHead(202).end()
    switch (method) {
      case "initialize": {
        const asked = params?.protocolVersion
        return reply(response, id, { result: { protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS.at(-1), capabilities: { tools: {} }, serverInfo: { name: "pact", version: "1" } } })
      }
      case "ping": return reply(response, id, { result: {} })
      case "tools/list": return reply(response, id, { result: { tools: listed } })
      case "tools/call": return call(run, id, params, response)
      default: return reply(response, id, { error: { code: -32601, message: "Pact has only its tools." } })
    }
  }

  function answer(port: number, request: IncomingMessage, response: ServerResponse) {
    const refuse = (status: number) => void response.writeHead(status, { connection: "close" }).end()
    // no web page has any business here, and another host name means one is trying
    if (request.headers.origin !== undefined || request.headers.host !== `127.0.0.1:${port}`) return refuse(403)
    const run = runs.get(request.headers.authorization?.replace(/^Bearer /, "") ?? "")
    if (!run) return refuse(401)
    if (request.method !== "POST") return refuse(405)
    const parts: Buffer[] = []
    let size = 0
    request.on("data", (part: Buffer) => {
      size += part.length
      if (size <= MOST) parts.push(part)
      else if (!response.headersSent) refuse(413)
    })
    request.on("end", () => {
      if (size > MOST) return
      let message: unknown
      try { message = JSON.parse(Buffer.concat(parts).toString("utf8")) } catch { return refuse(400) }
      if (typeof message !== "object" || message === null || Array.isArray(message)) return refuse(400)
      hear(run, message as Message, response)
    })
    request.on("error", () => response.destroy())
  }

  const listen = () => new Promise<Server>((done, fail) => {
    let port = 0
    const made = createServer((request, response) => answer(port, request, response))
    made.once("error", fail)
    made.listen(0, "127.0.0.1", () => {
      port = (made.address() as AddressInfo).port
      done(made)
    })
  })

  return {
    /** It opens with the first run and closes with the last. */
    async add(use: Use): Promise<{ url: string; token: string; end(): void }> {
      const token = randomBytes(32).toString("base64url")
      const run: Run = { use, open: new Set() }
      runs.set(token, run)
      server ??= listen()
      const up = await server
      return {
        url: `http://127.0.0.1:${(up.address() as AddressInfo).port}/mcp`,
        token,
        end() {
          if (!runs.delete(token)) return
          for (const end of [...run.open]) end()
          if (runs.size) return
          server = undefined
          up.close()
          up.closeAllConnections()
        },
      }
    },
  }
}
