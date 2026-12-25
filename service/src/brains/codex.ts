// Codex, as the AI for a job, through its app server: it takes Pact's tools directly, in a thread that has none of its
// own and nothing of the person's setup.
import { existsSync } from "node:fs"
import type { Ai } from "../contract.ts"
import { tools } from "../brief.ts"
import type { Brain, Got, News, Quick, Run } from "./brain.ts"
import { begin, find, quoted, room, sweep, THEIRS } from "./program.ts"

const EFFORT = "low"
// The last one: without it, Codex cuts a window off at about 10,000 tokens.
const ARGS = ["app-server", "-c", 'web_search="disabled"', "-c", "agents.enabled=false", "-c", "tool_output_token_limit=200000"]
const own = new Set<string>(tools.map(tool => tool.name))
// what it may be seen doing: hearing, thinking, speaking, making room for more, and using Pact's tools
const ALLOWED = new Set(["userMessage", "reasoning", "agentMessage", "contextCompaction", "dynamicToolCall"])
const LIMITS = new Set(["usageLimitExceeded", "apiKeySpendLimitExceeded", "projectSpendLimitExceeded", "organizationSpendLimitExceeded", "gatewaySpendLimitExceeded"])

// Its list of models doesn't say how large each is, so the small ones are known by what their names end in. The list
// has the newest first. Without one of these, its own first choice answers.
const SMALL = /(luna|mini|nano|spark|lite|small)$/i
type Listed = { model: string; hidden: boolean; supportedReasoningEfforts?: { reasoningEffort: string }[] }
/** The smallest model it lists, and the lowest effort that model takes. */
export function smallest(listed: Listed[]): { model?: string; effort: string } {
  const small = listed.find(one => !one.hidden && SMALL.test(one.model))
  return { ...(small && { model: small.model }), effort: small?.supportedReasoningEfforts?.[0]?.reasoningEffort ?? EFFORT }
}

const NAME = "Codex"
const broken = (words: string): News => ({ is: "broken", words })
const FOREIGN = broken(`${NAME} came with tools of its own, so Pact didn't let it start.`)
const UNKNOWN = broken(`This version of ${NAME} can't be used by Pact. Update it, or pick another AI.`)

type Options = {
  home: string; file?: string; env?: Record<string, string>; grace?: number
  printed?(one: any): void // each line it prints, for a test that counts what a run used
  lastWords?: number // how long a stop waits, after the call to finish, for what the run used
}

/** One app server, and how to ask it things. */
function talk(o: Options, file: string, on: { request(id: unknown, method: string, params: any): void; news(method: string, params: any): void; ended(): void }) {
  const place = room(o.home)
  const waiting = new Map<number, { done(result: any): void; fail(): void }>()
  let asked = 0, closed = false
  const program = begin(file, ARGS, {
    ...(o.env && { env: o.env }), ...(o.grace !== undefined && { grace: o.grace }), without: THEIRS, folder: place.work,
    line(one) {
      o.printed?.(one)
      if (typeof one.method === "string") return one.id === undefined ? on.news(one.method, one.params) : on.request(one.id, one.method, one.params)
      const wait = waiting.get(one.id)
      waiting.delete(one.id)
      if (one.error) wait?.fail()
      else wait?.done(one.result)
    },
    ended() {
      closed = true
      for (const wait of waiting.values()) wait.fail()
      on.ended()
    },
  })
  const ask = (method: string, params: unknown) => new Promise<any>((done, fail) => {
    if (closed) return fail(new Error("closed"))
    waiting.set(++asked, { done, fail: () => fail(new Error(closed ? "closed" : "refused")) })
    program.send({ id: asked, method, params })
  })
  return {
    pid: program.pid, ask, send: program.send,
    async hello() {
      await ask("initialize", { clientInfo: { name: "pact", title: "Pact", version: "1" }, capabilities: { experimentalApi: true } })
      program.send({ method: "initialized" })
    },
    async end() {
      await program.stop()
      place.end()
    },
    get closed() { return closed },
  }
}

const content = ({ words, window, picture }: Got) => [
  ...(words ? [{ type: "inputText", text: words }] : []),
  ...(window === undefined ? [] : [{ type: "inputText", text: window }]),
  ...(picture === undefined ? [] : [{ type: "inputImage", imageUrl: `data:image/jpeg;base64,${picture}` }]),
]

export function codex(o: Options): Brain {
  const where = () => o.file ?? find("codex", ["/Applications/Codex.app/Contents/Resources"])

  return {
    id: "codex", name: NAME, local: false,

    async look(): Promise<Ai> {
      sweep(o.home)
      const ai = { id: "codex", name: NAME, local: false }
      const file = where()
      if (!file || !existsSync(file)) return { ...ai, about: "Not on this Mac", state: "not here", get: "https://openai.com/codex" }
      const found = { ...ai, about: "Found on this Mac" }
      const server = talk(o, file, { request: () => {}, news: () => {}, ended: () => {} })
      const late = setTimeout(() => void server.end(), 10_000)
      try {
        await server.hello()
        // the account says more than this, and none of the rest is kept
        const { account, requiresOpenaiAuth } = await server.ask("account/read", { refreshToken: false })
        const { data } = await server.ask("model/list", {})
        const models = (data as { model: string; hidden: boolean }[]).filter(one => !one.hidden).map(one => one.model)
        if (!account && requiresOpenaiAuth) return { ...found, models, state: "signed out", note: "Open Codex and sign in, then look again." }
        return { ...found, models, state: "ready", ...(account?.type === "apiKey" && { note: "Signed in with an API key, so each job is billed to it." }) }
      } catch {
        return { ...found, state: "signed out", note: "Open Codex and sign in, then look again." }
      } finally {
        clearTimeout(late)
        await server.end()
      }
    },

    // One app server stays while it is wanted, with a thread made ready for the next question. Each question has a
    // thread of its own, which keeps nothing, so nothing said before reaches the next answer.
    quick({ system }): Quick {
      type Helper = { server: ReturnType<typeof talk>; thread: Promise<string>; told?(method: string, params: any): void; gone?(): void }
      let ready: Helper | undefined
      let resting = true
      let choice: ReturnType<typeof smallest> | undefined
      const quick: Quick = {
        uses: "its smallest model, low effort",
        warm() {
          resting = false
          try { if (!ready || ready.server.closed) ready = start() } catch { /* the question starts its own */ }
        },
        ask(words, signal, heard) {
          return new Promise<string>((done, fail) => {
            if (signal.aborted) return fail(new Error("cut off"))
            let helper: Helper | undefined
            try { helper = ready && !ready.server.closed ? ready : start() } catch { /* not here */ }
            ready = undefined
            if (!helper) return fail(new Error("not here"))
            const { server } = helper
            let said: string | undefined
            const over = (answer?: string) => {
              signal.removeEventListener("abort", cut)
              delete helper.told
              delete helper.gone
              void server.end() // the thread goes with it
              if (answer === undefined) fail(new Error("no answer"))
              else done(answer)
              if (!resting) try { ready ??= start() } catch { /* the next question starts its own */ }
            }
            const cut = () => over()
            signal.addEventListener("abort", cut)
            helper.gone = () => over()
            helper.told = (method, params) => {
              const item = params?.item
              if (method === "item/completed" && item?.type === "agentMessage") said = item.text
              else if (method === "item/agentMessage/delta" && typeof params?.delta === "string") heard?.(params.delta) // its words as they come
              // it has no tools: one that does anything but think and speak is not answered for
              else if ((method === "item/started" || method === "item/completed") && !["userMessage", "reasoning", "agentMessage"].includes(item?.type)) over()
              else if (method === "turn/completed") over(params?.turn?.status === "completed" ? said : undefined)
            }
            helper.thread.then(thread => {
              if (!helper.told) return
              return server.ask("turn/start", { threadId: thread, effort: choice?.effort ?? EFFORT, input: [{ type: "text", text: words }] })
            }).catch(() => over())
          })
        },
        async rest() {
          resting = true
          const helper = ready
          ready = undefined
          await helper?.server.end()
        },
      }
      function start(): Helper | undefined {
        const file = where()
        if (!file || !existsSync(file)) return
        const helper: Helper = {
          server: talk(o, file, {
            // whatever it asks for, it has nothing here: no tool, no approval
            request: (id) => { helper.server.send({ id, error: { code: -32601, message: "Pact allows nothing here." } }); helper.gone?.() },
            news: (method, params) => helper.told?.(method, params),
            ended: () => helper.gone?.(),
          }),
          thread: Promise.resolve(""),
        }
        helper.thread = (async () => {
          await helper.server.hello()
          if (!choice) {
            choice = smallest((await helper.server.ask("model/list", {})).data ?? [])
            quick.uses = `${choice.model ?? "its own first choice"}, ${choice.effort} effort`
          }
          const started = await helper.server.ask("thread/start", {
            ...(choice.model !== undefined && { model: choice.model }), ephemeral: true, isolatedDynamicTools: true, environments: [], approvalPolicy: "never", sandbox: "read-only",
            baseInstructions: system, developerInstructions: "", dynamicTools: [],
          })
          if (typeof started?.thread?.id !== "string") throw new Error("unknown")
          return started.thread.id as string
        })()
        helper.thread.catch(() => {}) // told of when it is asked
        return helper
      }
      return quick
    },

    run({ brief, wish, model, folder, use, news }) {
      const cut = new AbortController()
      let server: ReturnType<typeof talk> | undefined
      let thread: string | undefined
      let over = false // stopped, or it failed: nothing more is said
      let ending: Promise<void> | undefined
      let said: string | undefined // its last words in this turn
      const waiting = [wish]
      // What the last request used is told after the call to finish has its answer. The job ends without waiting for it.
      let finishing: Promise<void> | undefined, spoke = () => {}
      let counted = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0 }

      const end = () => ending ??= (async () => {
        const gone = server?.end()
        cut.abort()
        await gone
      })()
      function fail(one: News) {
        if (over) return
        over = true
        void end()
        news(one)
      }
      /** It didn't answer in the way Pact knows. One that has closed is told of when it has. */
      const strange = () => { if (!server?.closed) fail(UNKNOWN) }
      const say = (words: string) => {
        said = undefined
        server!.ask("turn/start", { threadId: thread, effort: EFFORT, input: [{ type: "text", text: words }] }).catch(strange)
      }

      async function limited() {
        over = true // nothing more of this turn counts
        let until: number | undefined
        try {
          const { rateLimits } = await server!.ask("account/rateLimits/read", undefined)
          const full = [rateLimits?.primary, rateLimits?.secondary].filter(window => window?.usedPercent >= 100 && typeof window.resetsAt === "number")
          if (full.length) until = Math.max(...full.map(window => window.resetsAt)) * 1000
        } catch { /* it doesn't say when */ }
        over = false
        fail({ is: "limit", ...(until !== undefined && { until }) })
      }

      function failed(error: { message?: string; codexErrorInfo?: unknown } | null | undefined) {
        const info = error?.codexErrorInfo
        const status = typeof info === "object" && info ? (Object.values(info)[0] as { httpStatusCode?: number })?.httpStatusCode : undefined
        if (info === "unauthorized" || status === 401) return fail({ is: "signed out" })
        if (status === 429 || (typeof info === "string" && LIMITS.has(info))) return void limited()
        fail(broken(`${NAME} stopped working and said “${quoted(error?.message ?? "nothing")}”.`))
      }

      /** What is counted and changes nothing, also after a stop. */
      function counts(method: string, params: any) {
        const total = params?.tokenUsage?.total
        if (method === "thread/tokenUsage/updated" && total) {
          news({ is: "used", in: total.inputTokens - counted.inputTokens, out: total.outputTokens - counted.outputTokens, cached: total.cachedInputTokens - counted.cachedInputTokens })
          counted = total
        } else if (method === "account/rateLimits/updated") {
          const full = [params?.rateLimits?.primary, params?.rateLimits?.secondary]
            .filter(window => typeof window?.usedPercent === "number").sort((a, b) => b.usedPercent - a.usedPercent)[0]
          if (full) news({ is: "plan", used: Math.min(1, Math.max(0, full.usedPercent / 100)), ...(typeof full.resetsAt === "number" && { until: full.resetsAt * 1000 }) })
        } else if (method === "turn/completed") spoke()
      }

      function told(method: string, params: any) {
        counts(method, params)
        if (over) return
        news({ is: "alive" })
        if (method === "item/started" || method === "item/completed") {
          const item = params?.item
          if (!ALLOWED.has(item?.type) || (item.type === "dynamicToolCall" && !own.has(item.tool))) return fail(FOREIGN)
          // what it said before it used a tool was not its last word
          if (item.type === "dynamicToolCall") said = undefined
          else if (item.type === "agentMessage" && method === "item/completed") said = item.text
        } else if (method === "turn/completed") {
          if (params?.turn?.status === "completed") news({ is: "quiet", ...(said !== undefined && { words: said }) })
          else failed(params?.turn?.error)
        }
      }

      function asked(id: unknown, method: string, params: any) {
        if (over) return
        if (method === "item/tool/call" && own.has(params?.tool)) {
          const last = params.tool === "finish"
          if (last) finishing = new Promise(done => { spoke = done })
          void use(params.tool, params.arguments ?? {}, cut.signal).then(got => {
            // the answer to finish still goes to it after a stop, so that its turn ends and is counted
            if (!ending && (!over || last)) server!.send({ id, result: { contentItems: content(got), success: true } })
          })
          return
        }
        server!.send({ id, error: { code: -32601, message: "Pact allows only its own tools." } })
        if (method === "item/tool/call" || /approval|requestUserInput|elicitation/i.test(method)) fail(FOREIGN)
      }

      const run: Run = {
        tell(words) {
          if (over) return
          if (thread) say(words)
          else waiting.push(words)
        },
        async stop() {
          over = true
          if (finishing) {
            let late: NodeJS.Timeout | undefined
            await Promise.race([finishing, new Promise(done => { late = setTimeout(done, o.lastWords ?? 1500) })])
            clearTimeout(late)
          }
          await end()
        },
      }

      try {
        server = talk(o, where()!, { request: asked, news: told, ended: () => {
          spoke()
          fail(broken(`${NAME} closed by itself.`))
        } })
        if (server.pid) run.pid = server.pid
      } catch {
        queueMicrotask(() => fail(broken(`Pact couldn't start ${NAME}.`)))
        return run
      }
      void (async () => {
        await server.hello()
        const started = await server.ask("thread/start", {
          ...(model !== undefined && { model }), ...(folder !== undefined && { cwd: folder }), ephemeral: true, isolatedDynamicTools: true, environments: [], approvalPolicy: "never", sandbox: "read-only",
          baseInstructions: brief, developerInstructions: "", // it wants both, and the brief says it all
          dynamicTools: tools.map(tool => ({ type: "function", name: tool.name, description: tool.about, inputSchema: tool.takes })),
        })
        if (over) return
        thread = started?.thread?.id
        if (typeof thread !== "string") return fail(UNKNOWN)
        for (const words of waiting.splice(0)) say(words)
      })().catch(strange)

      return run
    },
  }
}
