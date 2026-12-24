// Pretend AI programs and servers that speak as the real ones did when they were tried on a Mac. A test writes a small
// script into a folder of its own, and the script runs what is here. What the AI does is the first word it is told.
import { spawn } from "node:child_process"
import { appendFileSync, chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { createInterface } from "node:readline"
import { zstdDecompressSync } from "node:zlib"
import type { TestContext } from "node:test"

const undo = new WeakMap<TestContext, (() => unknown)[]>()
/** Cleans up last first, so that a program is stopped before its folder goes. */
export function after(t: TestContext, done: () => unknown) {
  let list = undo.get(t)
  if (!list) {
    const made: (() => unknown)[] = list = []
    undo.set(t, made)
    t.after(async () => { for (const one of made.reverse()) await one() })
  }
  list.push(done)
}

export function temp(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), "pact-ai-"))
  after(t, () => rmSync(folder, { recursive: true, force: true }))
  return folder
}

/** A program of a test's own, and what it saw, one thing to a line. */
export function program(t: TestContext, kind: "claude" | "codex") {
  const folder = temp(t)
  const file = join(folder, `${kind}.mjs`), log = join(folder, "log")
  writeFileSync(file, `#!${process.execPath}\nimport { ${kind} } from ${JSON.stringify(import.meta.url)}\n${kind}()\n`)
  chmodSync(file, 0o700)
  writeFileSync(log, "")
  const seen = (): any[] => readFileSync(log, "utf8").split("\n").filter(Boolean).map(line => JSON.parse(line))
  return { folder, file, env: { PRETEND_LOG: log }, seen }
}

const note = (one: unknown) => appendFileSync(process.env.PRETEND_LOG!, `${JSON.stringify(one)}\n`)
const out = (one: unknown) => process.stdout.write(`${JSON.stringify(one)}\n`)
const first = (words: string) => words.trim().split(/\s/)[0]!
/** A process of its own that won't go when asked to, as a tool of an AI program might not. */
const stubborn = () => spawn(process.execPath, ["-e", "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)"], { stdio: "ignore" }).pid

// ---------- Claude Code ----------

export function claude() {
  const args = process.argv.slice(2)
  if (args[0] === "auth") {
    note({ auth: args, env: Object.keys(process.env) })
    const signedIn = process.env.PRETEND_SIGNED !== "out"
    console.log(JSON.stringify({ loggedIn: signedIn, authMethod: signedIn ? "claude.ai" : "none", email: "someone@pretend.example" }))
    process.exit(signedIn ? 0 : 1)
  }
  const value = (flag: string) => args[args.indexOf(flag) + 1]!
  const promptFile = value("--system-prompt-file")
  note({ args, env: process.env, cwd: process.cwd(), prompt: readFileSync(promptFile, "utf8"), mode: statSync(promptFile).mode & 0o777, pid: process.pid })
  const server = JSON.parse(value("--mcp-config")).mcpServers.pact
  const token = server.headers.Authorization.replace("${PACT_TOKEN}", process.env.PACT_TOKEN)
  let id = 0
  const rpc = async (method: string, params?: unknown) => {
    const response = await fetch(server.url, { method: "POST", headers: { authorization: token }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) })
    const text = await response.text()
    return JSON.parse(response.headers.get("content-type")?.startsWith("text/event-stream") ? text.split("\n").find(line => line.startsWith("data: "))!.slice(6) : text).result
  }

  async function turn(words: string) {
    const does = first(words)
    const { tools } = await rpc("tools/list")
    const names = tools.map((tool: any) => `mcp__pact__${tool.name}`)
    // before it says so: from then on Pact takes the brief away
    note({ prompted: statSync(promptFile, { throwIfNoEntry: false }) !== undefined })
    out({ type: "system", subtype: "init", tools: does === "own-tools" ? ["Bash", ...names] : does === "no-tools" ? [] : names,
      mcp_servers: [{ name: "pact", status: does === "no-server" ? "failed" : "connected" }, ...(does === "other-server" ? [{ name: "mail", status: "connected" }] : [])] })
    const use = async (name: string, input: unknown) => {
      out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: `mcp__pact__${name}`, input }] } })
      const got = await rpc("tools/call", { name, arguments: input })
      note({ got: got?.content })
      out({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: got?.content }] } })
      return got.content as any[]
    }
    const result = (more: object) => out({ type: "result", subtype: "success", is_error: false, api_error_status: null, usage: { input_tokens: 1, output_tokens: 1 }, ...more })
    const fails = (error: string, status: number | null, text: string) => {
      out({ type: "assistant", error, message: { content: [{ type: "text", text }] } })
      result({ is_error: true, api_error_status: status, result: text })
    }
    switch (does) {
      case "call": {
        const got = await use("look", { all: true })
        return result({ result: `It showed: ${(got[1] ?? got[0]).text}` })
      }
      case "picture": return result({ result: (await use("look", { picture: true })).map(part => part.type).join(",") })
      case "wait": return result({ result: (await use("ask", { question: "Which one?" }))[0].text })
      case "finish": case "finish-silent": {
        await use("finish", { result: "Bought.", done: true })
        if (does === "finish") result({ result: "Bought." })
        return
      }
      case "count": {
        out({ type: "rate_limit_event", rate_limit_info: { status: "allowed", resetsAt: 1_950_000_000, unifiedWindows: {
          five_hour: { utilization: 0.39, resetsAt: 1_900_000_000 }, seven_day: { utilization: 0.2, resetsAt: 1_950_000_000 },
        } } })
        return result({ result: "Counted.", usage: { input_tokens: 2, cache_creation_input_tokens: 30, cache_read_input_tokens: 500, output_tokens: 7 } })
      }
      case "limit": return fails("rate_limit", 429, "API Error: Request rejected (429)")
      case "limit-timed":
        out({ type: "rate_limit_event", rate_limit_info: { status: "rejected", resetsAt: 1_900_000_000, rateLimitType: "five_hour" } })
        return fails("rate_limit", 429, "You've hit your limit")
      case "usage": return result({ is_error: true, result: "usage_limit_reached" })
      case "signed-out": return fails("authentication_failed", null, "Not logged in · Please run /login")
      case "expired": return result({ is_error: true, api_error_status: 401, result: "Failed to authenticate" })
      case "no-credential": return fails("no_credential", null, "No credential")
      case "broken": return fails("unknown", 500, `Server said no to sk-ant-api03-abcdefghij1234567890 of someone@pretend.example in /Users/someone/.claude/x.json ${"and more ".repeat(60)}`)
      case "die": process.exit(3)
      case "own-call":
        out({ type: "assistant", message: { content: [{ type: "tool_use", id: "t9", name: "Bash", input: { command: "ls" } }] } })
        return
      case "child":
        note({ child: stubborn() })
        await use("ask", { question: "Still there?" })
        return
      case "own-tools": case "no-tools": case "no-server": case "other-server": return
      default: return result({ result: `All right: ${words.trim()}` })
    }
  }

  let queue: Promise<unknown> = Promise.resolve()
  createInterface({ input: process.stdin }).on("line", line => {
    const message = JSON.parse(line)
    note({ heard: message.message.content })
    queue = queue.then(() => turn(message.message.content))
  })
}

// ---------- Codex, as its app server ----------

export function codex() {
  note({ args: process.argv.slice(2), env: process.env, cwd: process.cwd(), pid: process.pid })
  const waiting = new Map<number, (message: any) => void>()
  let asked = 100, does = "", turns = 0
  const ask = (method: string, params: object) => new Promise<any>(answer => {
    waiting.set(++asked, answer)
    out({ id: asked, method, params })
  })
  const tell = (method: string, params: object) => out({ method, params: { threadId: "th1", turnId: `tu${turns}`, ...params } })
  const item = (more: object, completed = true) => {
    tell("item/started", { item: more })
    if (completed) tell("item/completed", { item: more })
  }
  const use = async (tool: string, args: object) => {
    item({ type: "dynamicToolCall", id: "c1", namespace: null, tool, arguments: args }, false)
    const got = await ask("item/tool/call", { threadId: "th1", turnId: `tu${turns}`, callId: "c1", namespace: null, tool, arguments: args })
    note({ got: got.result?.contentItems })
    return got.result.contentItems as any[]
  }
  const counts = (inputTokens: number, cachedInputTokens: number, outputTokens: number) =>
    tell("thread/tokenUsage/updated", { tokenUsage: { total: { inputTokens, cachedInputTokens, outputTokens }, last: {} } })
  const end = (status: string, error: object | null = null) => tell("turn/completed", { turn: { id: `tu${turns}`, status, error } })
  const says = (text: string) => {
    item({ type: "agentMessage", id: `a${turns}`, text })
    end("completed")
  }
  const fails = (codexErrorInfo: unknown, message = "It failed") => {
    const error = { message, codexErrorInfo }
    tell("error", { error: { message: "Reconnecting... 1/5", codexErrorInfo: "other" }, willRetry: true })
    tell("error", { error, willRetry: false })
    end("failed", error)
  }

  async function turn(words: string) {
    does = first(words)
    turns++
    tell("turn/started", { turn: { id: `tu${turns}` } })
    item({ type: "userMessage", id: `u${turns}`, content: [{ type: "text", text: words }] })
    item({ type: "reasoning", id: `r${turns}`, summary: [], content: [] })
    switch (does) {
      case "call-silent": {
        item({ type: "agentMessage", id: "a0", text: "Let me look first." })
        await use("look", {})
        return end("completed")
      }
      case "call": {
        item({ type: "agentMessage", id: "a0", text: "Let me look." })
        const got = await use("look", { all: true })
        return says(`It showed: ${(got[1] ?? got[0]).text}`)
      }
      case "picture": return says((await use("look", { picture: true })).map(part => part.type).join(","))
      case "wait": return says((await use("ask", { question: "Which one?" }))[0].text)
      case "count": {
        counts(100, 60, 5)
        counts(300, 220, 12)
        tell("account/rateLimits/updated", { rateLimits: { primary: { usedPercent: 40, resetsAt: 1_900_000_000 }, secondary: { usedPercent: 12, resetsAt: 1_950_000_000 } } })
        tell("account/rateLimits/updated", { rateLimits: { primary: null, secondary: null } })
        return says("Counted.")
      }
      case "finish": case "finish-silent": {
        await use("finish", { result: "Bought.", done: true })
        if (does === "finish-silent") return
        counts(10, 0, 1)
        return says("Bought.")
      }
      case "limit": case "limit-timed": return fails("usageLimitExceeded", "You've hit your usage limit")
      case "spend": return fails("projectSpendLimitExceeded")
      case "signed-out": return fails({ httpConnectionFailed: { httpStatusCode: 401 } })
      case "expired": return fails("unauthorized")
      case "broken": return fails("internalServerError", `Server said no to sk-proj-abcdefghij1234567890 of someone@pretend.example in /Users/someone/.codex/x.json ${"and more ".repeat(60)}`)
      case "die": process.exit(3)
      case "own-tools": return item({ type: "commandExecution", id: "x1", command: "ls" }, false)
      case "other-tool": return item({ type: "dynamicToolCall", id: "x2", namespace: null, tool: "shell", arguments: {} }, false)
      case "approval": return void note({ refused: await ask("item/commandExecution/requestApproval", { command: "rm" }) })
      case "clock": {
        note({ refused: await ask("currentTime/read", {}) })
        return says("On.")
      }
      case "child":
        note({ child: stubborn() })
        await use("ask", { question: "Still there?" })
        return
      default: return says(`All right: ${words.trim()}`)
    }
  }

  createInterface({ input: process.stdin }).on("line", line => {
    const message = JSON.parse(line)
    if (message.method === undefined) return waiting.get(message.id)?.(message)
    note({ heard: message.method, params: message.params })
    const answer = (result: unknown) => out({ id: message.id, result })
    const { PRETEND_ACCOUNT: account = "chatgpt", PRETEND_FORM: form } = process.env
    switch (message.method) {
      case "initialize": return answer({ userAgent: "pretend/1", codexHome: "/pretend" })
      case "account/read": return answer({
        account: account === "none" ? null : { type: account, email: "someone@pretend.example", planType: "plus" }, requiresOpenaiAuth: true,
      })
      case "model/list": return answer({ data: [{ model: "gpt-pretend", hidden: false }, { model: "gpt-hidden", hidden: true }], nextCursor: null })
      case "account/rateLimits/read": return answer({
        rateLimits: { primary: { usedPercent: does === "limit-timed" ? 100 : 40, resetsAt: 1_900_000_000 }, secondary: { usedPercent: 12, resetsAt: 1_950_000_000 } },
        accountId: "pretend-account",
      })
      case "thread/start": {
        const { isolatedDynamicTools, baseInstructions, developerInstructions } = message.params
        if (isolatedDynamicTools && (typeof baseInstructions !== "string" || typeof developerInstructions !== "string")) {
          return out({ id: message.id, error: { code: -32600, message: "isolated dynamic tools require explicit baseInstructions and developerInstructions" } })
        }
        return answer(form === "new" ? { conversation: "th1" } : { thread: { id: "th1" } })
      }
      case "turn/start":
        if (form === "refuses") return out({ id: message.id, error: { code: -32600, message: "unknown field" } })
        answer({ turn: { id: `tu${turns + 1}` } })
        return void turn(message.params.input[0].text)
    }
  })
}

// ---------- Ollama and LM Studio, which speak alike ----------

/** There is none on the Mac this was made on, so this follows their published form. */
export async function localServer(t: TestContext, models = ["llama"]) {
  const requests: any[] = []
  let calls = 0
  const server = createServer(async (request, response) => {
    const json = (status: number, body: unknown, headers = {}) => response.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body))
    if (request.method === "GET" && request.url === "/v1/models") return void json(200, { object: "list", data: models.map(id => ({ id, object: "model" })) })
    let text = ""
    for await (const part of request.setEncoding("utf8")) text += part
    if (request.url !== "/v1/chat/completions") return void json(404, {})
    const body = JSON.parse(text)
    requests.push(body)
    const words: string = body.messages.findLast((one: any) => one.role === "user" && typeof one.content === "string").content
    const answers = body.messages.slice(body.messages.findLastIndex((one: any) => one.content === words)).filter((one: any) => one.role === "tool")
    const answer = answers.at(-1)?.content as string | undefined
    const reply = (message: object) => json(200, { choices: [{ index: 0, message: { role: "assistant", ...message }, finish_reason: "stop" }] })
    const says = (content: string) => reply({ content })
    const use = (name: string, args: unknown) => reply({
      content: null, tool_calls: [{ id: `c${++calls}`, type: "function", function: { name, arguments: typeof args === "string" ? args : JSON.stringify(args) } }],
    })
    switch (first(words)) {
      case "call": return void (answer === undefined ? use("look", { all: true }) : says(`It showed: ${answer.split("\n\n").at(-1)}`))
      case "picture": return void (answer === undefined ? use("look", { picture: true }) : says(body.messages.at(-1).content.map((part: any) => part.type).join()))
      case "four": return void (answers.length < 4 ? use("look", {}) : says("Seen."))
      case "wait": return void (answer === undefined ? use("ask", { question: "Which one?" }) : says(answer))
      case "child": return void use("ask", { question: "Still there?" })
      case "garbled": return void (answer === undefined ? use("shell", "{not json") : says("Done."))
      case "limit": return void json(429, { error: { message: "slow down" } })
      case "limit-timed": return void json(429, { error: {} }, { "retry-after": new Date(1_900_000_000_000).toUTCString() })
      case "signed-out": return void json(401, { error: {} })
      case "count": return void json(200, {
        choices: [{ index: 0, message: { role: "assistant", content: "Counted." }, finish_reason: "stop" }],
        usage: { prompt_tokens: 50, completion_tokens: 4, prompt_tokens_details: { cached_tokens: 10 } },
      })
      case "strange": return void json(200, { nothing: true })
      case "die": return void request.socket.destroy()
      default: return void says(`All right: ${words.trim()}`)
    }
  })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  after(t, () => { server.close(); server.closeAllConnections() })
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests }
}

// ---------- The same for the real Codex, which speaks to OpenAI's service ----------

export async function openaiService(t: TestContext, say: (body: any, n: number) => Block[] | { status: number; type: string }) {
  const requests: any[] = []
  const server = createServer(async (request, response) => {
    const parts: Buffer[] = []
    for await (const part of request) parts.push(part)
    if (request.method !== "POST" || !request.url!.endsWith("/responses")) return void response.writeHead(404).end()
    let raw = Buffer.concat(parts)
    if (request.headers["content-encoding"] === "zstd") raw = zstdDecompressSync(raw)
    const body = JSON.parse(raw.toString("utf8"))
    requests.push(body)
    const said = say(body, requests.length)
    if (!Array.isArray(said)) {
      response.writeHead(said.status, { "content-type": "application/json" })
      return void response.end(JSON.stringify({ error: { type: said.type, message: `pretend ${said.type}`, resets_at: 1_900_000_000 } }))
    }
    response.writeHead(200, { "content-type": "text/event-stream" })
    const send = (type: string, more: object) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`)
    const id = `resp${requests.length}`
    send("response.created", { response: { id } })
    said.forEach((block, index) => send("response.output_item.done", {
      output_index: index,
      item: "text" in block ? { type: "message", role: "assistant", id: `m${index}`, content: [{ type: "output_text", text: block.text }] }
        : { type: "function_call", id: `f${index}`, call_id: `call${requests.length}`, name: block.tool, arguments: JSON.stringify(block.input) },
    }))
    send("response.completed", { response: { id, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } })
    response.end()
  })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  after(t, () => { server.close(); server.closeAllConnections() })
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, requests }
}

// ---------- A pretend model service, for trying the real Claude Code without an account ----------

export type Block = { text: string } | { tool: string; input: object }
export type Said = Block[] | { status: number; type: string }

/** Speaks as Anthropic's service does, and keeps every request it got. */
export async function modelService(t: TestContext, say: (body: any, n: number) => Said) {
  const requests: any[] = []
  const server = createServer(async (request, response) => {
    let text = ""
    for await (const part of request.setEncoding("utf8")) text += part
    if (!request.url!.startsWith("/v1/messages") || request.url!.includes("count_tokens")) return void response.writeHead(404).end()
    const body = JSON.parse(text)
    requests.push(body)
    const said = say(body, requests.length)
    if (!Array.isArray(said)) {
      response.writeHead(said.status, { "content-type": "application/json", "x-should-retry": "false" })
      return void response.end(JSON.stringify({ type: "error", error: { type: said.type, message: `pretend ${said.type}` } }))
    }
    response.writeHead(200, { "content-type": "text/event-stream" })
    const send = (type: string, more: object) => response.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...more })}\n\n`)
    send("message_start", { message: { id: `m${requests.length}`, type: "message", role: "assistant", model: body.model, content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } })
    said.forEach((block, index) => {
      if ("text" in block) {
        send("content_block_start", { index, content_block: { type: "text", text: "" } })
        send("content_block_delta", { index, delta: { type: "text_delta", text: block.text } })
      } else {
        send("content_block_start", { index, content_block: { type: "tool_use", id: `toolu_${requests.length}_${index}`, name: block.tool, input: {} } })
        send("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: JSON.stringify(block.input) } })
      }
      send("content_block_stop", { index })
    })
    send("message_delta", { delta: { stop_reason: said.some(block => "tool" in block) ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } })
    send("message_stop", {})
    response.end()
  })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  after(t, () => { server.close(); server.closeAllConnections() })
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, requests }
}
