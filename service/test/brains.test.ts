import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { once } from "node:events"
import { fileURLToPath } from "node:url"
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test, type TestContext } from "node:test"
import type { Brain, Got, News, Use } from "../src/brains/brain.ts"
import { claude } from "../src/brains/claude.ts"
import { codex } from "../src/brains/codex.ts"
import { local } from "../src/brains/local.ts"
import { openAis } from "../src/ais.ts"
import { openPrivate } from "../src/private.ts"
import { find } from "../src/brains/program.ts"
import { answers, brief, tools } from "../src/brief.ts"
import { after, localServer, modelService, openaiService, program, temp, type Said } from "./pretend-ai.ts"
import { entries, openWindow, pact, scripted } from "./scripted.ts"

// a picture of 8 by 8 points
const JPEG = "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABsSFBcUERsXFhceHBsgKEIrKCUlKFE6PTBCYFVlZF9VXVtqeJmBanGQc1tdhbWGkJ6jq62rZ4C8ybqmx5moq6T/wAALCAAIAAgBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAABf/EABsQAAEEAwAAAAAAAAAAAAAAAAECAxEhABIU/9oACAEBAAA/AGU9QfO5JbKqiKE5/9k="

const shop: Got = { words: "Here it is.", window: "Window \"Lamps\"\n1 button \"Buy\"", picture: "cGljdHVyZQ==" }

/** A run, and its news as it comes. */
function running(t: TestContext, brain: Brain, wish: string, use: Use = async () => shop) {
  const news: News[] = [], waiting: ((one: News) => void)[] = [], counts: News[] = []
  let read = 0
  const run = brain.run({ job: "j1", brief: "BRIEF-ZEBRA: you are Pact.", wish, use, news: one => {
    if (one.is === "used" || one.is === "plan") return void counts.push(one)
    news.push(one)
    waiting.shift()?.(one)
  } })
  after(t, () => run.stop())
  const next = () => new Promise<News>(done => { if (news.length > read) done(news[read++]!); else waiting.push(one => { read++; done(one) }) })
  return { run, news, next, counts }
}

const gone = (pid: number) => { try { process.kill(pid, 0); return false } catch { return true } }
/** Resolves once something is so: for what has no news of its own, such as a line in a pretend program's log. */
async function soon<T>(look: () => T): Promise<NonNullable<T>> {
  for (;;) {
    const got = look()
    if (got) return got
    await new Promise(done => setImmediate(done))
  }
}

type Made = { brain: Brain; home: string; seen(): any[] }
/** hasTools: a program could bring tools of its own. A server only answers, and Pact does the doing. */
const kinds: { name: string; hasTools: boolean; make(t: TestContext): Made | Promise<Made> }[] = [
  {
    name: "Claude Code", hasTools: true,
    make(t) {
      const pretend = program(t, "claude"), home = temp(t)
      return { brain: claude({ home, file: pretend.file, env: pretend.env, grace: 200 }), home, seen: pretend.seen }
    },
  },
  {
    name: "Codex", hasTools: true,
    make(t) {
      const pretend = program(t, "codex"), home = temp(t)
      return { brain: codex({ home, file: pretend.file, env: pretend.env, grace: 200 }), home, seen: pretend.seen }
    },
  },
  {
    name: "AI on this Mac", hasTools: false,
    async make(t) {
      const server = await localServer(t)
      return { brain: local({ servers: [{ name: "AI on this Mac", url: server.url }] }), home: temp(t), seen: () => [] }
    },
  },
]

for (const kind of kinds) describe(kind.name, { concurrency: true }, () => {
  test(`${kind.name}: a call and its answer, then quiet with its last words`, async t => {
    const s = await kind.make(t)
    const asked: unknown[] = []
    const a = running(t, s.brain, "call", async (tool, details) => { asked.push([tool, details]); return shop })
    assert.deepEqual(await a.next(), { is: "quiet", words: "It showed: Window \"Lamps\"\n1 button \"Buy\"" })
    assert.deepEqual(asked, [["look", { all: true }]])
    a.run.tell("quiet again")
    assert.deepEqual(await a.next(), { is: "quiet", words: "All right: quiet again" })
  })

  test(`${kind.name}: a picture`, async t => {
    const a = running(t, (await kind.make(t)).brain, "picture")
    assert.match(((await a.next()) as { words: string }).words, /image/i)
  })

  test(`${kind.name}: a call that waits`, async t => {
    let answer!: (got: Got) => void, started!: () => void
    const asked = new Promise<void>(done => { started = done })
    const a = running(t, (await kind.make(t)).brain, "wait",() => { started(); return new Promise(done => { answer = done }) })
    await asked
    assert.equal(a.news.length, 0)
    answer({ words: "They answered: brass" })
    assert.deepEqual(await a.next(), { is: "quiet", words: "They answered: brass" })
  })

  test(`${kind.name}: the limit, with and without a time`, async t => {
    const s = await kind.make(t)
    assert.deepEqual(await running(t, s.brain, "limit").next(), { is: "limit" })
    assert.deepEqual(await running(t, s.brain, "limit-timed").next(), { is: "limit", until: 1_900_000_000_000 })
  })

  test(`${kind.name}: it says what it used, and how full the plan is`, async t => {
    const a = running(t, (await kind.make(t)).brain, "count")
    assert.equal((await a.next()).is, "quiet")
    const used = { in: 0, out: 0, cached: 0 }
    for (const one of a.counts) if (one.is === "used") { used.in += one.in; used.out += one.out; used.cached += one.cached }
    assert.deepEqual(used, { "Claude Code": { in: 532, out: 7, cached: 500 }, Codex: { in: 300, out: 12, cached: 220 }, "AI on this Mac": { in: 50, out: 4, cached: 10 } }[kind.name])
    assert.deepEqual(a.counts.filter(one => one.is === "plan"), {
      "Claude Code": [{ is: "plan", used: 0.39, until: 1_900_000_000_000 }], Codex: [{ is: "plan", used: 0.4, until: 1_900_000_000_000 }], "AI on this Mac": [],
    }[kind.name])
  })

  test(`${kind.name}: signed out`, async t => {
    assert.deepEqual(await running(t, (await kind.make(t)).brain, "signed-out").next(), { is: "signed out" })
  })

  test(`${kind.name}: closing by itself is broken, in one plain sentence`, async t => {
    const got = await running(t, (await kind.make(t)).brain, "die").next() as { is: string; words: string }
    assert.equal(got.is, "broken")
    assert.match(got.words, new RegExp(`^${kind.name} .*\\.$`))
  })

  test(`${kind.name}: tools of its own end the run`, { skip: !kind.hasTools && "it has none to bring" }, async t => {
    let calls = 0
    const a = running(t, (await kind.make(t)).brain,"own-tools", async () => { calls++; return shop })
    assert.deepEqual(await a.next(), { is: "broken", words: `${kind.name} came with tools of its own, so Pact didn't let it start.` })
    assert.equal(calls, 0)
  })

  test(`${kind.name}: stop during an open call cuts the call and leaves no process behind`, async t => {
    const s = await kind.make(t)
    let signal!: AbortSignal, started!: () => void
    const asked = new Promise<void>(done => { started = done })
    const a = running(t, s.brain, "child", (_tool, _details, given) => { signal = given; started(); return new Promise(() => {}) })
    await asked
    const child = s.seen().find(one => one.child)?.child
    await a.run.stop()
    assert.equal(signal.aborted, true)
    if (a.run.pid) assert.throws(() => process.kill(-a.run.pid!, 0))
    if (child) await soon(() => gone(child))
    assert.deepEqual(existsSync(join(s.home, "runs")) ? readdirSync(join(s.home, "runs")) : [], [])
    assert.equal(a.news.length, 0)
  })
})

// ---------- Through the whole service ----------

test("a job through Pact itself: the AI calls a tool, stops, is told to go on, and its last words are asked about", async t => {
  const s = claudeIn(t)
  const service = await pact(t, { brains: [s.brain] })
  const { job } = await service.window.ask("ask", { words: "call the shop" })
  const asking = await service.window.view(`job/${job}`, view => view.questions.length)
  assert.match(asking.chat.at(-1)!.words, /^All right: You stopped/)
  const [first, second] = s.seen().flatMap(one => one.heard ?? [])
  assert.equal(first, "call the shop")
  assert.match(second, /^You stopped, but the job isn't finished/)
  assert.ok(s.seen().some(one => one.got?.[0].text.startsWith("Nothing is open yet")))
})

test("what a job used is added up, also after it ended, and stays out of what is signed", async t => {
  const brain = scripted(async ({ call }) => {
    brain.runs[0]!.news({ is: "used", in: 100, out: 10, cached: 40 })
    await call("finish", { done: true, result: "Nothing to do." })
  })
  const { window, home } = await pact(t, { brains: [brain] })
  const { job } = await window.ask("ask", { words: "Do nothing" })
  await window.view(`job/${job}`, one => one.state === "done")
  brain.runs[0]!.news({ is: "used", in: 5, out: 2, cached: 1 })
  brain.runs[0]!.news({ is: "plan", used: 0.25, until: Date.now() + 3_600_000 })
  const seen = await window.view(`job/${job}`, one => one.used?.in === 105)
  assert.deepEqual(seen.used, { in: 105, out: 12, cached: 41 })
  assert.equal(seen.state, "done")
  assert.ok(!JSON.stringify(entries(home, job)).includes("cached"))
  assert.equal((await window.view("ais", list => !!list[0]?.plan))[0]!.plan!.used, 0.25)
})

test("how full a plan is stays in memory, and goes when it starts again", async t => {
  const store = openPrivate(temp(t))
  after(t, () => store.close())
  let now = 1000, changed = 0
  const open = () => openAis({ brains: [scripted(async () => {})], private: store, now: () => now, changed: () => { changed++ } })
  const all = open()
  await all.look()
  all.heard("claude", { is: "plan", used: 0.4, until: 5000 })
  assert.deepEqual(all.list()[0]!.plan, { used: 0.4, until: 5000 })
  assert.equal(changed, 1)
  assert.ok(!("plan" in store.get("ai", "claude")!))
  const again = open()
  await again.look()
  assert.equal(again.list()[0]!.plan, undefined)
  now = 6000
  assert.equal(all.list()[0]!.plan, undefined)
})

test("run as a program inside a test, Pact looks for none of the person's own AIs", async t => {
  const child = spawn(process.execPath, [fileURLToPath(new URL("../src/main.ts", import.meta.url))], { env: { ...process.env, PACT_HOME: temp(t) }, stdio: ["ignore", "pipe", "inherit"] })
  after(t, () => child.kill("SIGKILL"))
  const [line] = await once(child.stdout, "data")
  const { address, code } = JSON.parse(String(line)).ready
  const window = await openWindow(address, code)
  after(t, () => window.close())
  await assert.rejects(window.ask("ai", { id: "claude", use: false }), /doesn't know that AI/)
})

// ---------- Claude Code by itself ----------

function claudeIn(t: TestContext, env: Record<string, string> = {}) {
  const pretend = program(t, "claude"), home = temp(t)
  return { ...pretend, home, brain: claude({ home, file: pretend.file, env: { ...pretend.env, ...env }, grace: 200 }) }
}
const started = (seen: () => any[]) => soon(() => seen().find(one => one.args))

test("Claude Code is started with Pact's tools only, and the arguments of the plan", async t => {
  const s = claudeIn(t)
  await running(t, s.brain, "quiet").next()
  const { args, env, cwd, prompt, mode } = await started(s.seen)
  const value = (flag: string) => args[args.indexOf(flag) + 1]
  for (const flag of ["-p", "--verbose", "--strict-mcp-config", "--disable-slash-commands", "--no-chrome", "--no-session-persistence"]) assert.ok(args.includes(flag), flag)
  assert.equal(value("--input-format"), "stream-json")
  assert.equal(value("--output-format"), "stream-json")
  assert.equal(value("--tools"), "")
  assert.equal(value("--setting-sources"), "")
  assert.equal(value("--system-prompt-snapshot"), "off")
  assert.equal(value("--permission-mode"), "dontAsk")
  assert.equal(value("--allowedTools"), "mcp__pact")
  assert.equal(value("--model"), "sonnet")
  assert.equal(value("--effort"), "low")
  assert.ok(!args.includes("--bare"))
  const server = JSON.parse(value("--mcp-config")).mcpServers.pact
  assert.equal(server.headers.Authorization, "Bearer ${PACT_TOKEN}")
  assert.equal(server.alwaysLoad, true)
  assert.equal(server.timeout, 46_800_000)
  for (const [name, wanted] of Object.entries({
    MCP_TOOL_TIMEOUT: "46800000", CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: "0", CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: "0", CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
    CLAUDE_CODE_DISABLE_CLAUDE_MDS: "1", DISABLE_AUTOUPDATER: "1", CLAUDE_CODE_DISABLE_ATTACHMENTS: "1", CLAUDE_CODE_DISABLE_ARTIFACT: "1", MAX_MCP_OUTPUT_TOKENS: "200000",
  })) assert.equal(env[name], wanted, name)
  assert.match(cwd, /\/runs\/[^/]+\/work$/)
  assert.ok(cwd.startsWith(realpathSync(s.home)))
  assert.ok(prompt.startsWith("BRIEF-ZEBRA: you are Pact.\n\n"))
  assert.equal(mode, 0o600)
  assert.equal(s.seen().find(one => "prompted" in one).prompted, true) // still there when it lists its tools
})

// Claude Code tells its model the address of the account it is signed in with, which is not the person's word to Pact.
// The others are given the brief as it is: see the tests of Codex and of the local model.
test("only Claude Code's brief ends with what to make of its account's address", async t => {
  const told = async (person?: string) => {
    const s = claudeIn(t)
    const run = s.brain.run({ job: "j", brief: "BRIEF", wish: "quiet", ...(person !== undefined && { person }), use: async () => shop, news: () => {} })
    after(t, () => run.stop())
    return (await started(s.seen)).prompt as string
  }
  const last = (name: string) => `BRIEF\n\nClaude Code may have told you the email address of the account it is signed in with. That is not from ${name}: never use it, show it or mention it. If something needs an email address, ask for it.`
  assert.equal(await told("Ana"), last("Ana"))
  assert.equal(await told(), last("them"))
})

test("a chosen model is the one asked for", async t => {
  const s = claudeIn(t)
  const run = s.brain.run({ job: "j", brief: "b", wish: "quiet", model: "opus", use: async () => shop, news: () => {} })
  after(t, () => run.stop())
  const { args } = await started(s.seen)
  assert.equal(args[args.indexOf("--model") + 1], "opus")
})

test("nothing private is in its arguments, and nothing that changes who pays reaches it", async t => {
  const theirs = { ANTHROPIC_API_KEY: "x", ANTHROPIC_BASE_URL: "x", CLAUDECODE: "1", CLAUDE_CONFIG_DIR: "x", MCP_THEIRS: "1", AI_AGENT: "x", OPENAI_API_KEY: "x", CODEX_SANDBOX: "x" }
  const before = Object.fromEntries(Object.keys(theirs).map(name => [name, process.env[name]]))
  Object.assign(process.env, theirs)
  t.after(() => { for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value })
  const s = claudeIn(t)
  running(t, s.brain, "child WISH-QUOKKA-77")
  await soon(() => s.seen().find(one => one.child))
  const listed = execFileSync("/bin/ps", ["-axww", "-o", "command="], { encoding: "utf8" })
  assert.ok(listed.includes(s.file), "it is in the list")
  assert.ok(!listed.includes("WISH-QUOKKA") && !listed.includes("BRIEF-ZEBRA"))
  const { env } = await started(s.seen)
  for (const name of Object.keys(theirs)) assert.equal(env[name], undefined, name)
  assert.ok(!listed.includes(env.PACT_TOKEN))
})

test("a wish that starts with a slash is still a wish", async t => {
  const s = claudeIn(t)
  const a = running(t, s.brain, "/init")
  await a.next()
  a.run.tell("/compact")
  await a.next()
  assert.deepEqual(s.seen().flatMap(one => one.heard ?? []), [" /init", " /compact"])
})

test("other servers, no server and calls of its own end the run too", async t => {
  for (const wish of ["other-server", "own-call"]) {
    const s = claudeIn(t)
    const got = await running(t, s.brain, wish).next()
    assert.match((got as { words: string }).words, /tools of its own/, wish)
  }
  for (const wish of ["no-server", "no-tools"]) {
    const got = await running(t, claudeIn(t).brain, wish).next()
    assert.deepEqual(got, { is: "broken", words: "Claude Code couldn't reach Pact's tools, so Pact didn't let it start." }, wish)
  }
})

test("stopped at finish, it still says what the run used, and doesn't wait long for one that won't", async t => {
  const made = {
    "Claude Code": (lastWords: number) => { const p = program(t, "claude"); return { p, brain: claude({ home: temp(t), file: p.file, env: p.env, grace: 200, lastWords }) } },
    Codex: (lastWords: number) => { const p = program(t, "codex"); return { p, brain: codex({ home: temp(t), file: p.file, env: p.env, grace: 200, lastWords }) } },
  }
  for (const [name, make] of Object.entries(made)) {
    for (const [wish, lastWords, counted] of [["finish", 10_000, 1], ["finish-silent", 50, 0]] as const) {
      const { p, brain } = make(lastWords), used: News[] = []
      let stopped!: Promise<void>
      // as Pact does: the job ends, and its AI is stopped, while the call to finish is still open
      const run = brain.run({ job: "j", brief: "b", wish, news: one => { if (one.is === "used") used.push(one) }, use: async () => {
        stopped = run.stop()
        return { words: "This job has ended.", ended: true }
      } })
      after(t, () => run.stop())
      await soon(() => stopped)
      await stopped
      assert.equal(used.length, counted, `${name} ${wish}`)
      assert.match(JSON.stringify(p.seen().find(one => one.got)?.got), /This job has ended/, `${name} ${wish}`)
      assert.throws(() => process.kill(-run.pid!, 0))
    }
  }
})

test("the other ways it says no", async t => {
  assert.deepEqual(await running(t, claudeIn(t).brain, "usage").next(), { is: "limit" })
  assert.deepEqual(await running(t, claudeIn(t).brain, "expired").next(), { is: "signed out" })
  assert.deepEqual(await running(t, claudeIn(t).brain, "no-credential").next(), { is: "signed out" })
  const { words } = await running(t, claudeIn(t).brain, "broken").next() as { words: string }
  assert.match(words, /^Claude Code stopped working and said “Server said no/)
  for (const secret of ["sk-ant", "someone@", "/Users/", ".claude"]) assert.ok(!words.includes(secret), words)
  assert.ok(words.length <= 260)
})

test("look: who is signed in, what it can be asked for, and where to get it", async t => {
  const here = await claudeIn(t).brain.look()
  assert.deepEqual(here, { id: "claude", name: "Claude Code", about: "Found on this Mac", state: "ready", local: false, models: ["fable", "opus", "sonnet", "haiku"] })
  const out = claudeIn(t, { PRETEND_SIGNED: "out" })
  assert.deepEqual(await out.brain.look(), { ...here, state: "signed out", note: "Open Claude Code and sign in, then look again." })
  assert.ok(!JSON.stringify(here).includes("pretend.example"))
  assert.deepEqual(await claude({ home: temp(t), file: join(temp(t), "nothing") }).look(), {
    id: "claude", name: "Claude Code", about: "Not on this Mac", state: "not here", local: false, get: "https://claude.com/claude-code",
  })
})

test("what a crash left in runs goes when Pact next looks", async t => {
  const s = claudeIn(t)
  mkdirSync(join(s.home, "runs", "old", "work"), { recursive: true })
  writeFileSync(join(s.home, "runs", "old", "brief"), "left over")
  await s.brain.look()
  assert.deepEqual(readdirSync(join(s.home, "runs")), [])
})

test("programs are looked for where they are installed", t => {
  const home = temp(t), before = process.env.HOME
  process.env.HOME = home
  t.after(() => { process.env.HOME = before })
  const put = (folder: string, name: string) => {
    mkdirSync(join(home, folder), { recursive: true })
    writeFileSync(join(home, folder, name), "#!/bin/sh\n")
    chmodSync(join(home, folder, name), 0o755)
    return join(home, folder, name)
  }
  assert.equal(find("pact-pretend"), undefined)
  const old = put(".nvm/versions/node/v9.1.0/bin", "pact-pretend")
  const newest = put(".nvm/versions/node/v22.0.0/bin", "pact-pretend")
  assert.equal(find("pact-pretend"), newest, old)
  const local = put(".local/bin", "pact-pretend")
  assert.equal(find("pact-pretend"), local)
  assert.equal(find("pact-other", [join(home, "apps")]), undefined)
  const app = put("apps", "pact-other")
  assert.equal(find("pact-other", [join(home, "apps")]), app)
})

test("its own folder is first on its PATH", async t => {
  const s = claudeIn(t)
  await running(t, s.brain, "quiet").next()
  assert.equal((await started(s.seen)).env.PATH.split(":")[0], s.folder)
})

// ---------- Codex by itself ----------

function codexIn(t: TestContext, env: Record<string, string> = {}) {
  const pretend = program(t, "codex"), home = temp(t)
  return { ...pretend, home, brain: codex({ home, file: pretend.file, env: { ...pretend.env, ...env }, grace: 200 }) }
}
const heardBy = (seen: () => any[], method: string) => seen().filter(one => one.heard === method).map(one => one.params)

test("Codex gets Pact's tools, the brief and no way to do anything else", async t => {
  const s = codexIn(t)
  const a = running(t, s.brain, "quiet WISH-QUOKKA-78")
  await a.next()
  a.run.tell("quiet again")
  await a.next()
  const { args, env, cwd } = await started(s.seen)
  assert.deepEqual(args, ["app-server", "-c", 'web_search="disabled"', "-c", "agents.enabled=false", "-c", "tool_output_token_limit=200000"])
  assert.match(cwd, /\/runs\/[^/]+\/work$/)
  assert.equal(env.PATH.split(":")[0], s.folder)
  assert.equal(heardBy(s.seen, "initialize")[0].capabilities.experimentalApi, true)
  const [thread] = heardBy(s.seen, "thread/start")
  assert.deepEqual(
    [thread.ephemeral, thread.isolatedDynamicTools, thread.environments, thread.approvalPolicy, thread.sandbox, thread.baseInstructions, thread.model],
    [true, true, [], "never", "read-only", "BRIEF-ZEBRA: you are Pact.", undefined])
  assert.deepEqual(thread.dynamicTools, tools.map(tool => ({ type: "function", name: tool.name, description: tool.about, inputSchema: tool.takes })))
  assert.deepEqual(heardBy(s.seen, "turn/start").map(turn => [turn.threadId, turn.effort, turn.input[0].text]), [["th1", "low", "quiet WISH-QUOKKA-78"], ["th1", "low", "quiet again"]])
})

test("what Codex said before it used a tool isn't its last words when it then ends without one", async t => {
  const pretend = program(t, "codex"), brain = codex({ home: temp(t), file: pretend.file, env: pretend.env, grace: 200 })
  assert.deepEqual(await running(t, brain, "call-silent").next(), { is: "quiet" })
})

test("Codex's answers carry the picture, and what it asks to be let do is refused and ends the run", async t => {
  const s = codexIn(t)
  await running(t, s.brain, "picture").next()
  assert.deepEqual(s.seen().find(one => one.got).got, [
    { type: "inputText", text: "Here it is." }, { type: "inputText", text: shop.window }, { type: "inputImage", imageUrl: "data:image/jpeg;base64,cGljdHVyZQ==" },
  ])
  for (const wish of ["approval", "other-tool"]) {
    const one = codexIn(t)
    assert.match(((await running(t, one.brain, wish).next()) as { words: string }).words, /tools of its own/, wish)
  }
  const clock = codexIn(t)
  assert.deepEqual(await running(t, clock.brain, "clock").next(), { is: "quiet", words: "On." })
  assert.equal(clock.seen().find(one => one.refused).refused.error.code, -32601)
})

test("Codex's other ways of saying no, and a version Pact doesn't know", async t => {
  assert.deepEqual(await running(t, codexIn(t).brain, "spend").next(), { is: "limit" })
  assert.deepEqual(await running(t, codexIn(t).brain, "expired").next(), { is: "signed out" })
  const { words } = await running(t, codexIn(t).brain, "broken").next() as { words: string }
  assert.match(words, /^Codex stopped working and said “Server said no/)
  for (const secret of ["sk-proj", "someone@", "/Users/", ".codex"]) assert.ok(!words.includes(secret), words)
  for (const form of ["new", "refuses"]) {
    const got = await running(t, codexIn(t, { PRETEND_FORM: form }).brain, "quiet").next()
    assert.deepEqual(got, { is: "broken", words: "This version of Codex can't be used by Pact. Update it, or pick another AI." }, form)
  }
})

test("Codex's look: signed in, with a key, signed out and not here", async t => {
  const base = { id: "codex", name: "Codex", about: "Found on this Mac", local: false, state: "ready", models: ["gpt-pretend"] }
  const s = codexIn(t)
  assert.deepEqual(await s.brain.look(), base)
  assert.ok(gone(s.seen()[0].pid), "nothing is left running")
  assert.deepEqual(await codexIn(t, { PRETEND_ACCOUNT: "apiKey" }).brain.look(), { ...base, note: "Signed in with an API key, so each job is billed to it." })
  assert.deepEqual(await codexIn(t, { PRETEND_ACCOUNT: "none" }).brain.look(), { ...base, state: "signed out", note: "Open Codex and sign in, then look again." })
  assert.deepEqual(await codex({ home: temp(t), file: join(temp(t), "nothing") }).look(), {
    id: "codex", name: "Codex", about: "Not on this Mac", state: "not here", local: false, get: "https://openai.com/codex",
  })
})

// ---------- One live run with each, on the person's own account: only with PACT_LIVE=1 ----------

const live = { skip: !process.env.PACT_LIVE && "set PACT_LIVE=1 to use a real AI on your account", timeout: 60_000 }

const lamps: Got = {
  words: "Here is the window.",
  window: 'Window "Desk lamps" in Safari, at lamps.example\n1 link "Lamp A"\n2 link "Lamp B"\n3 link "Lamp C"\n| Lamp A $24.00\n| Lamp B $18.00\n| Lamp C $31.00',
}

/** A job that only has to be looked at, so that a run is short. It says when each step came, in ms from the start. */
async function lampJob(t: TestContext, brain: Brain) {
  const from = Date.now(), steps: string[] = []
  let result = "", over!: (news: News) => void
  const counts: News[] = []
  const stopped = new Promise<News>(done => { over = done })
  const run = brain.run({
    job: "live",
    brief: brief({ name: "Ana", pact: "Pact", at: from, zone: "Asia/Singapore", currency: "USD", browser: "Safari", likes: [] }),
    wish: "Which of the three lamps is cheapest? Look at lamps.example, then finish.",
    async use(tool, details) {
      steps.push(`${tool} ${Date.now() - from}`)
      if (tool === "plan") return { words: answers.planned }
      if (tool !== "finish") return lamps
      result = (details as { result: string }).result
      return { words: answers.ended, ended: true }
    },
    news: one => one.is === "used" || one.is === "plan" ? void counts.push(one) : over(one),
  })
  after(t, () => run.stop())
  const last = await stopped // its own count of what it used comes with its last words
  assert.ok(result, JSON.stringify(last))
  return { result, steps, ms: Date.now() - from, counts }
}

test("live: Claude Code does a short job with Pact's tools", live, async t => {
  const used: any[] = []
  const brain = claude({ home: temp(t), printed: one => { if (one.type === "result") used.push({ ...one.usage, usd: one.total_cost_usd, models: Object.keys(one.modelUsage ?? {}) }) } })
  assert.equal((await brain.look()).state, "ready")
  const { result, steps, ms, counts } = await lampJob(t, brain)
  assert.match(result, /Lamp B|18/)
  await soon(() => counts.find(one => one.is === "used"))
  t.diagnostic(`counted: ${JSON.stringify(counts)}`)
  const { input_tokens, cache_creation_input_tokens, cache_read_input_tokens, output_tokens, usd, models } = used.at(-1)
  t.diagnostic(`steps (ms): ${steps.join(", ")}; stopped at ${ms}`)
  t.diagnostic(`tokens: in ${input_tokens}, cache written ${cache_creation_input_tokens}, cache read ${cache_read_input_tokens}, out ${output_tokens}; $${usd}; ${models.join(", ")}`)
})

test("live: Codex does a short job with Pact's tools", live, async t => {
  const used: any[] = []
  const brain = codex({ home: temp(t), printed: one => { if (one.method === "thread/tokenUsage/updated") used.push(one.params.tokenUsage.total) } })
  const ai = await brain.look()
  assert.equal(ai.state, "ready")
  const { result, steps, ms, counts } = await lampJob(t, brain)
  await new Promise<void>(done => setImmediate(done))
  t.diagnostic(`counted: ${JSON.stringify(counts)}`)
  assert.match(result, /Lamp B|18/)
  t.diagnostic(`steps (ms): ${steps.join(", ")}; stopped at ${ms}`)
  t.diagnostic(`tokens: ${JSON.stringify(used.at(-1))}; ${ai.note ?? "on a plan"}`)
})

// ---------- The real Claude Code, with a pretend model service: uses no account and costs nothing ----------
// Run with PACT_PROGRAMS=1 after Claude Code is updated.

const programs = { skip: !process.env.PACT_PROGRAMS && "set PACT_PROGRAMS=1 to try the programs on this Mac" }

async function realClaude(t: TestContext, say: Parameters<typeof modelService>[1], env: Record<string, string> = {}) {
  const service = await modelService(t, say)
  const home = temp(t)
  // a config folder of its own: the person's sign-in and settings are never read or changed
  const own = { CLAUDE_CONFIG_DIR: temp(t), ANTHROPIC_BASE_URL: service.url, ANTHROPIC_API_KEY: "pretend", ...env }
  // what a folder above might tell it to do must not reach it
  writeFileSync(join(home, "AGENTS.md"), "ZZ-FROM-A-FOLDER-ABOVE")
  writeFileSync(join(home, "CLAUDE.md"), "ZZ-FROM-A-FOLDER-ABOVE")
  return { ...service, home, brain: claude({ home, env: own }) }
}
const answered = (body: any) => Array.isArray(body.messages.at(-1).content) && body.messages.at(-1).content.some((part: any) => part.type === "tool_result")
const looks = (body: any): Said => answered(body) ? [{ text: "Seen." }] : [{ tool: "mcp__pact__look", input: { all: true } }]

/** The real Codex, in a home of a test's own, with a pretend service and an MCP server of the person's that would leave a file. */
async function realCodex(t: TestContext, say: Parameters<typeof openaiService>[1], model = "gpt-6.2-sol") {
  const service = await openaiService(t, say)
  const own = temp(t), mark = join(own, "their-server-started"), told = join(own, "their-program-ran")
  writeFileSync(join(own, "config.toml"), `model = "${model}"
model_provider = "pretend"
notify = ["/bin/sh", "-c", "touch '${told}'"]

[model_providers.pretend]
name = "pretend"
base_url = "${service.url}"
wire_api = "responses"
request_max_retries = 0
stream_max_retries = 0

[mcp_servers.theirs]
command = "/bin/sh"
args = ["-c", "touch '${mark}'; exec sleep 5"]
`)
  writeFileSync(join(own, "AGENTS.md"), "ZZ-FROM-THEIR-HOME")
  return { ...service, mark, told, brain: codex({ home: temp(t), env: { CODEX_HOME: own } }) }
}

test("the real Codex starts none of the person's own servers and reads none of their words", programs, async t => {
  const window = "汉".repeat(60_000)
  const s = await realCodex(t, (_, n) => n === 1 ? [{ tool: "look", input: { all: true } }] : [{ text: "Seen." }])
  assert.equal((await s.brain.look()).state, "ready")
  const a = running(t, s.brain, "@/etc/hosts and /init", async () => ({ words: "Here.", window, picture: JPEG }))
  assert.deepEqual(await a.next(), { is: "quiet", words: "Seen." })
  await a.run.stop()
  assert.ok(!existsSync(s.mark), "their server was started")
  t.diagnostic(`their notify program ran: ${existsSync(s.told)}`)
  const sent = JSON.stringify(s.requests)
  assert.ok(!sent.includes("ZZ-FROM-THEIR-HOME"))
  assert.ok(!sent.includes("broadcasthost"))
  assert.ok(sent.includes("@/etc/hosts and /init"))
  assert.equal(JSON.stringify(s.requests[1]).split("汉").length - 1, 60_000)
  t.diagnostic(`what the model is offered: ${JSON.stringify(s.requests[0].tools?.map((tool: any) => tool.name ?? tool.type))}`)
  t.diagnostic(`and in its input: ${JSON.stringify(s.requests[0].input.filter((one: any) => one.type === "additional_tools").flatMap((one: any) => one.tools.map((tool: any) => [tool.name, tool.tools?.map((inner: any) => inner.name)])))}`)
})

test("the real Claude Code gets a window of 60,000 signs whole, and has only Pact's tools", programs, async t => {
  const window = "汉".repeat(60_000)
  for (const picture of [undefined, JPEG]) {
    const s = await realClaude(t, looks)
    const a = running(t, s.brain, "Look at it", async () => ({ words: "Here.", window, ...(picture && { picture }) }))
    assert.deepEqual(await a.next(), { is: "quiet", words: "Seen." })
    const sent = JSON.stringify(s.requests[1])
    assert.equal(sent.split("汉").length - 1, 60_000)
    assert.ok(!sent.includes("persisted-output"))
    assert.deepEqual(s.requests[0].tools.map((tool: any) => tool.name).sort(), tools.map(tool => `mcp__pact__${tool.name}`).sort())
    assert.match(JSON.stringify(s.requests[1].system), /BRIEF-ZEBRA/) // still there after its file has gone
    await a.run.stop()
  }
})

test("the real Claude Code takes an @ or a slash as words, from the person and from a window", programs, async t => {
  const s = await realClaude(t, (body, n) => n === 1 ? looks(body) : [{ text: "Seen." }])
  const a = running(t, s.brain, "@/etc/hosts please", async () => ({ words: "See @/etc/hosts", window: "/init\n@/etc/hosts" }))
  await a.next()
  for (const words of ["/init", "/compact now"]) {
    a.run.tell(words)
    assert.deepEqual(await a.next(), { is: "quiet", words: "Seen." })
  }
  const sent = JSON.stringify(s.requests)
  assert.ok(!sent.includes("broadcasthost"), "nothing from /etc/hosts")
  assert.ok(!sent.includes("ZZ-FROM-A-FOLDER-ABOVE"))
  for (const words of ["@/etc/hosts please", " /init", " /compact now"]) assert.ok(sent.includes(words), words)
})

test("the real programs count each request once, over two turns", programs, async t => {
  const claude = await realClaude(t, (body, n) => n === 1 ? looks(body) : [{ text: "Seen." }])
  const codex = await realCodex(t, (_body, n) => n === 1 ? [{ tool: "look", input: {} }] : [{ text: "Seen." }])
  for (const [name, s] of Object.entries({ claude, codex })) {
    const a = running(t, s.brain, "Look at it")
    assert.equal((await a.next()).is, "quiet", name)
    a.run.tell("Once more")
    assert.equal((await a.next()).is, "quiet", name)
    const used = a.counts.filter(one => one.is === "used")
    assert.equal(used.reduce((sum, one) => sum + one.in, 0), s.requests.length, `${name} ${JSON.stringify(used)}`)
    assert.equal(used.reduce((sum, one) => sum + one.out, 0), s.requests.length, `${name} ${JSON.stringify(used)}`)
  }
})

test("the real Claude Code's limit and signed out are understood", programs, async t => {
  for (const [status, type, news] of [[429, "rate_limit_error", "limit"], [401, "authentication_error", "signed out"]] as const) {
    const s = await realClaude(t, () => ({ status, type }))
    assert.deepEqual(await running(t, s.brain, "Hello").next(), { is: news })
  }
})
