// Claude Code, as the AI for a job. It runs with Pact's tools and nothing of the person's own setup: no tools of its own,
// no settings, no files it reads on its own.
import { existsSync, rmSync, writeFileSync } from "node:fs"
import type { Ai } from "../contract.ts"
import { flat, tools } from "../brief.ts"
import { openMcp } from "../mcp.ts"
import type { Brain, News, Quick, Run, Use } from "./brain.ts"
import { begin, find, printed, quoted, room, sweep, THEIRS } from "./program.ts"

// What the first live runs decide. models: the names it takes for the newest of each kind.
const CHOICE = { model: "sonnet", effort: "low", models: ["fable", "opus", "sonnet", "haiku"] }

const QUICK = { model: "haiku", effort: "low" } // the smallest it has, at its lowest effort
// At low effort it still thought for four seconds before a hundred tokens of answer. The quick question has nothing to think over.
// These don't always hold: in three of four measured questions it thought all the same, for 2.4 to 3.8 seconds.
// CLAUDE_CODE_DISABLE_ADAPTIVE_THINKING beside them made it think every time, so it is not set.
const UNTHINKING = { CLAUDE_CODE_DISABLE_THINKING: "1", MAX_THINKING_TOKENS: "0" }

const WAIT = 46_800_000 // 13 hours: a question can wait overnight
const SET = {
  MCP_TOOL_TIMEOUT: String(WAIT), CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: "0", CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: "0",
  CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1", CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1", DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_ARTIFACT: "1",
  // without it, "@/etc/hosts" in what someone typed puts that file into what is sent
  CLAUDE_CODE_DISABLE_ATTACHMENTS: "1",
  MAX_MCP_OUTPUT_TOKENS: "200000",
}
// It tells its model the address of the account it is signed in with, and only standing between it and Anthropic would
// stop that. So the model is told what to make of it.
const account = (person = "") => `Claude Code may have told you the email address of the account it is signed in with. That is not from ${flat(person) || "them"}: never use it, show it or mention it. If something needs an email address, ask for it.`
const own = new Set(tools.map(tool => `mcp__pact__${tool.name}`))

const NAME = "Claude Code"
const broken = (words: string): News => ({ is: "broken", words })
const FOREIGN = broken(`${NAME} came with tools of its own, so Pact didn't let it start.`)
const UNREACHED = broken(`${NAME} couldn't reach Pact's tools, so Pact didn't let it start.`)

export function claude(o: {
  home: string; file?: string; env?: Record<string, string>; grace?: number
  printed?(one: any): void // each line it prints, for a test that counts what a run used
  lastWords?: number // how long a stop waits, after the call to finish, for what the run used
}): Brain {
  const where = () => o.file ?? find("claude")
  const mcp = openMcp()

  return {
    id: "claude", name: NAME, local: false,

    async look(): Promise<Ai> {
      sweep(o.home)
      const ai = { id: "claude", name: NAME, local: false }
      const file = where()
      if (!file || !existsSync(file)) return { ...ai, about: "Not on this Mac", state: "not here", get: "https://claude.com/claude-code" }
      let signedIn = false
      try {
        // it says who is signed in, too: nothing but this one thing is read
        signedIn = JSON.parse(await printed(file, ["auth", "status"], { ...(o.env && { env: o.env }), folder: o.home })).loggedIn === true
      } catch { /* it couldn't say */ }
      return { ...ai, about: "Found on this Mac", models: CHOICE.models, ...(signedIn ? { state: "ready" } : { state: "signed out", note: "Open Claude Code and sign in, then look again." }) }
    },

    // One program answers one question and is gone, so nothing said before reaches the next answer. The next one is
    // started at once and waits, unasked and unpaid for: starting it is most of the wait.
    quick({ system }): Quick {
      type Helper = { program: ReturnType<typeof begin>; place: ReturnType<typeof room>; got?(one: any): void; gone?(): void; closed?: true }
      let ready: Helper | undefined
      let resting = true
      function start(): Helper | undefined {
        const file = where()
        if (!file || !existsSync(file)) return
        const place = room(o.home)
        writeFileSync(place.brief, system, { mode: 0o600 })
        const helper: Helper = {
          place,
          program: begin(file, [
            "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
            "--model", QUICK.model, "--effort", QUICK.effort,
            "--tools", "", "--strict-mcp-config", "--setting-sources", "",
            "--disable-slash-commands", "--no-chrome", "--no-session-persistence", "--system-prompt-snapshot", "off",
            "--permission-mode", "dontAsk", "--system-prompt-file", place.brief,
          ], {
            env: { ...SET, ...UNTHINKING, ...o.env }, without: THEIRS, folder: place.work, ...(o.grace !== undefined && { grace: o.grace }),
            line: one => { o.printed?.(one); helper.got?.(one) },
            ended: () => { helper.closed = true; helper.gone?.(); place.end() },
          }),
        }
        return helper
      }
      const end = (helper: Helper) => helper.program.stop(true)
      return {
        uses: `${QUICK.model}, ${QUICK.effort} effort`,
        warm() {
          resting = false
          try { if (!ready || ready.closed) ready = start() } catch { /* the question starts its own */ }
        },
        ask(words, signal, heard) {
          return new Promise<string>((done, fail) => {
            if (signal.aborted) return fail(new Error("cut off"))
            const helper = ready && !ready.closed ? ready : start()
            ready = undefined
            if (!helper) return fail(new Error("not here"))
            const over = (answer?: string) => {
              signal.removeEventListener("abort", cut)
              delete helper.got
              delete helper.gone
              void end(helper)
              if (answer === undefined) fail(new Error("no answer"))
              else done(answer)
              if (!resting) try { ready ??= start() } catch { /* the next question starts its own */ }
            }
            const cut = () => over()
            signal.addEventListener("abort", cut)
            helper.gone = () => over()
            helper.got = one => {
              // it has no tools: one that uses any is not answered for
              if (one.type === "assistant" && (one.message?.content ?? []).some((part: any) => part.type === "tool_use")) over()
              else if (one.type === "result") over(one.is_error ? undefined : String(one.result ?? ""))
              // its words as they come
              else if (one.type === "stream_event" && one.event?.type === "content_block_delta" && one.event.delta?.type === "text_delta" && typeof one.event.delta.text === "string") heard?.(one.event.delta.text)
            }
            helper.program.send({ type: "user", message: { role: "user", content: words.startsWith("/") ? ` ${words}` : words } })
          })
        },
        async rest() {
          resting = true
          const helper = ready
          ready = undefined
          if (helper) await end(helper)
        },
      }
    },

    run({ brief, person, wish, model, folder, use, news }) {
      let program: ReturnType<typeof begin> | undefined
      let server: Awaited<ReturnType<typeof mcp.add>> | undefined
      let place: ReturnType<typeof room> | undefined
      let over = false // stopped, or it failed: nothing more is said
      let ending: Promise<void> | undefined
      const waiting = [wish]
      // What it used comes with its last words, a moment after it calls finish. The job ends without waiting for them:
      // only the program does.
      let finishing: Promise<void> | undefined, spoke = () => {}
      const watched: Use = (tool, details, signal) => {
        if (tool === "finish") finishing = new Promise(done => { spoke = done })
        return use(tool, details, signal)
      }
      // of the turn under way
      let error: string | undefined, rejected = false, until: number | undefined

      const end = (now = false) => ending ??= (async () => {
        const gone = program?.stop(now)
        server?.end()
        await gone
        place?.end()
      })()
      function fail(one: News, now = false) {
        if (over) return
        over = true
        void end(now)
        news(one)
      }
      // a slash at the start would be taken for a command of its own, and never reach the AI
      const say = (words: string) => program!.send({ type: "user", message: { role: "user", content: words.startsWith("/") ? ` ${words}` : words } })

      function result(one: any) {
        const said = String(one.result ?? "")
        if (!one.is_error) {
          error = until = undefined
          rejected = false
          return news({ is: "quiet", words: said })
        }
        if (error === "authentication_failed" || error === "no_credential" || one.api_error_status === 401 || /no_credential|authentication_failed/.test(said)) return fail({ is: "signed out" })
        if (rejected || error === "rate_limit" || one.api_error_status === 429 || said.includes("usage_limit_reached")) {
          return fail({ is: "limit", ...(until !== undefined && { until }) })
        }
        fail(broken(`${NAME} stopped working and said “${quoted(said)}”.`))
      }

      // counted also after a stop: the job may have ended and its tokens are spent
      function counted(used: any) {
        if (!used) return
        const cached = used.cache_read_input_tokens ?? 0
        news({ is: "used", in: (used.input_tokens ?? 0) + (used.cache_creation_input_tokens ?? 0) + cached, out: used.output_tokens ?? 0, cached })
      }
      /** The fullest of the plan's windows. */
      function filled(info: any) {
        const windows: { utilization?: number; resetsAt?: number }[] = Object.values(info?.unifiedWindows ?? {})
        const full = windows.filter(window => typeof window.utilization === "number").sort((a, b) => b.utilization! - a.utilization!)[0]
        if (!full) return
        news({ is: "plan", used: Math.min(1, Math.max(0, full.utilization!)), ...(typeof full.resetsAt === "number" && { until: full.resetsAt * 1000 }) })
      }

      function line(one: any) {
        o.printed?.(one)
        if (one.type === "result") {
          counted(one.usage)
          spoke()
        } else if (one.type === "rate_limit_event") filled(one.rate_limit_info)
        if (over) return
        news({ is: "alive" })
        if (one.type === "system" && one.subtype === "init") {
          const listed: string[] = one.tools ?? [], servers: { name: string; status: string }[] = one.mcp_servers ?? []
          if (listed.some(name => !own.has(name)) || servers.some(server => server.name !== "pact")) return fail(FOREIGN, true)
          if (!listed.length || servers[0]?.status !== "connected") return fail(UNREACHED, true)
          rmSync(place!.brief, { force: true }) // it has read it
        } else if (one.type === "rate_limit_event" && one.rate_limit_info?.status === "rejected") {
          rejected = true
          if (typeof one.rate_limit_info.resetsAt === "number") until = one.rate_limit_info.resetsAt * 1000
        } else if (one.type === "assistant") {
          if ((one.message?.content ?? []).some((part: any) => part.type === "tool_use" && !own.has(part.name))) return fail(FOREIGN, true)
          if (one.error) error = one.error
        } else if (one.type === "result") result(one)
      }

      const run: Run = {
        tell(words) {
          if (over) return
          if (program) say(words)
          else waiting.push(words)
        },
        async stop() {
          over = true
          await started
          if (finishing) {
            let late: NodeJS.Timeout | undefined
            await Promise.race([finishing, new Promise(done => { late = setTimeout(done, o.lastWords ?? 1500) })])
            clearTimeout(late)
          }
          await end()
        },
      }
      const started = (async () => {
        server = await mcp.add(watched)
        if (over) return
        place = room(folder ?? o.home)
        writeFileSync(place.brief, `${brief}\n\n${account(person)}`, { mode: 0o600 })
        const config = { mcpServers: { pact: { type: "http", url: server.url, headers: { Authorization: "Bearer ${PACT_TOKEN}" }, timeout: WAIT, alwaysLoad: true } } }
        program = begin(where()!, [
          "-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose",
          "--model", model ?? CHOICE.model, "--effort", CHOICE.effort,
          "--tools", "", "--strict-mcp-config", "--mcp-config", JSON.stringify(config), "--setting-sources", "",
          "--disable-slash-commands", "--no-chrome", "--no-session-persistence", "--system-prompt-snapshot", "off",
          "--permission-mode", "dontAsk", "--allowedTools", "mcp__pact", "--system-prompt-file", place.brief,
        ], {
          env: { ...SET, PACT_TOKEN: server.token, ...o.env }, without: THEIRS, folder: place.work, ...(o.grace !== undefined && { grace: o.grace }),
          line,
          ended: () => {
            spoke()
            fail(rejected ? { is: "limit", ...(until !== undefined && { until }) } : broken(`${NAME} closed by itself.`))
          },
        })
        if (program.pid) run.pid = program.pid
        for (const words of waiting.splice(0)) say(words)
      })().catch(() => fail(broken(`Pact couldn't start ${NAME}.`)))

      return run
    },
  }
}
