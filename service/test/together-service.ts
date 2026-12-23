// The service in a process of its own, started by together.ts. Its AI is the test's: every run and every call
// goes over to the test and comes back.
import type { Brain, Got, News, Use } from "../src/brains/brain.ts"
import { start } from "../src/main.ts"

export type Config = { home: string; port: number; secret: string; ai?: { id: string; name: string; local: boolean } }
export type Down = { use: number; run: number; tool: string; details: unknown } | { news: number; value: News }
export type Up =
  | { ready: { address: string; code: string } }
  | { run: number; job: string; brief: string; wish: string; model?: string }
  | { tell: number; words: string }
  | { stop: number }
  | { got: number; value: Got }

const config = JSON.parse(process.argv[2]!) as Config
const up = (message: Up) => { if (process.connected) process.send!(message) }
const runs: { use: Use; news(n: News): void; stop: AbortController }[] = []

const brain = (ai: NonNullable<Config["ai"]>): Brain => ({
  ...ai,
  async look() { return { id: ai.id, name: ai.name, about: "Found on this Mac", state: "ready", local: ai.local } },
  run({ job, brief, wish, model, use, news }) {
    const run = runs.length, stop = new AbortController()
    runs.push({ use, news, stop })
    up({ run, job, brief, wish, model })
    return {
      tell: words => up({ tell: run, words }),
      async stop() { stop.abort(); up({ stop: run }) },
    }
  },
})

process.on("message", async (message: Down) => {
  if ("news" in message) return runs[message.news]!.news(message.value)
  const run = runs[message.run]!
  up({ got: message.use, value: await run.use(message.tool, message.details, run.stop.signal) })
})
process.on("disconnect", () => process.exit(0)) // the test has gone: nothing is left behind

// The app's page shows the avatar, so Pact gives it its way there before each action. Here that passes at once.
const later = (ms: number, done: () => void) => {
  const timer = setTimeout(done, ms <= 500 ? 0 : ms)
  return () => clearTimeout(timer)
}

const service = await start({ home: config.home, port: config.port, secret: config.secret, brains: config.ai && [brain(config.ai)], later })
up({ ready: { address: service.address, code: service.code } })
