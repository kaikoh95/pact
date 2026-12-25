// An AI that runs on this Mac, in Ollama or LM Studio. They only answer, so the loop is Pact's: it can do nothing but
// what Pact does for it. A job's answer is asked for as it comes, and every piece of it is a sign that the model is
// still at it. A server that answers all at once gives none, and then its silence tells nothing.
import { request } from "node:http"
import type { Ai } from "../contract.ts"
import { tools } from "../brief.ts"
import type { Brain, News, Quick, Run } from "./brain.ts"

type Server = { name: string; url: string }
const SERVERS: Server[] = [{ name: "Ollama", url: "http://127.0.0.1:11434" }, { name: "LM Studio", url: "http://127.0.0.1:1234" }]

const NAME = "AI on this Mac"
const WINDOWS = 2 // a small model has little room
const offered = tools.map(tool => ({ type: "function", function: { name: tool.name, description: tool.about, parameters: tool.takes } }))

type Answer = { status: number; retry?: string; body: any }

/** Without a time limit of its own: a model on a small Mac can think for a long while. */
function send(url: string, signal: AbortSignal, body?: unknown): Promise<Answer> {
  return new Promise((done, fail) => {
    const sending = request(url, { method: body === undefined ? "GET" : "POST", signal, agent: false, headers: { "content-type": "application/json" } }, response => {
      let text = ""
      response.setEncoding("utf8").on("data", (part: string) => { text += part })
      response.on("end", () => {
        let read: unknown
        try { read = JSON.parse(text) } catch { /* not in their form */ }
        const retry = response.headers["retry-after"]
        done({ status: response.statusCode!, ...(retry !== undefined && { retry }), body: read })
      })
      response.on("error", fail)
    })
    sending.on("error", fail)
    sending.end(body === undefined ? undefined : JSON.stringify(body))
  })
}

/** An answer asked for as it comes. A server that sends it whole all the same is read whole. */
function flow(url: string, signal: AbortSignal, body: object, heard?: (more: string) => void): Promise<{ status: number; said?: string }> {
  return new Promise((done, fail) => {
    const sending = request(url, { method: "POST", signal, agent: false, headers: { "content-type": "application/json" } }, response => {
      const events = String(response.headers["content-type"]).includes("text/event-stream")
      let text = "", said = "", any = false
      response.setEncoding("utf8").on("data", (part: string) => {
        text += part
        if (!events) return
        const lines = text.split("\n")
        text = lines.pop()!
        for (const line of lines) {
          if (!line.startsWith("data:")) continue
          let more: unknown
          try { more = JSON.parse(line.slice(5)).choices?.[0]?.delta?.content } catch { continue } // "[DONE]", too
          if (typeof more !== "string" || !more) continue
          any = true
          said += more
          heard?.(more)
        }
      })
      response.on("end", () => {
        if (events) return done({ status: response.statusCode!, ...(any && { said }) })
        let whole: unknown
        try { whole = JSON.parse(text).choices?.[0]?.message?.content } catch { /* not in their form */ }
        done({ status: response.statusCode!, ...(typeof whole === "string" && { said: whole }) })
      })
      response.on("error", fail)
    })
    sending.on("error", fail)
    sending.end(JSON.stringify(body))
  })
}

/** A job's answer asked for as it comes, and given as it would have come whole: the same message, tool calls and
 *  counts. sign: called for every piece, which is all that reading it this way adds. A server that sends it whole all
 *  the same is read whole, and gives no sign. */
function pieces(url: string, signal: AbortSignal, body: object, sign: () => void): Promise<Answer> {
  return new Promise((done, fail) => {
    const sending = request(url, { method: "POST", signal, agent: false, headers: { "content-type": "application/json" } }, response => {
      const events = String(response.headers["content-type"]).includes("text/event-stream")
      const retry = response.headers["retry-after"]
      let text = "", content = "", usage: unknown, any = false
      const calls: { id: string; function: { name: string; arguments: string } }[] = [], at = new Map<number, number>()
      const more = (delta: any) => {
        if (typeof delta?.content === "string") content += delta.content
        for (const part of Array.isArray(delta?.tool_calls) ? delta.tool_calls : []) {
          // a call comes in parts under its place in the answer. A part with another id there is a call of its own:
          // some servers give every call the same place
          const place = typeof part?.index === "number" ? part.index : Math.max(0, calls.length - 1)
          let call = at.has(place) ? calls[at.get(place)!] : undefined
          if (!call || (typeof part?.id === "string" && part.id && call.id && part.id !== call.id)) {
            call = { id: "", function: { name: "", arguments: "" } }
            at.set(place, calls.push(call) - 1)
          }
          if (typeof part?.id === "string" && part.id) call.id = part.id
          if (typeof part?.function?.name === "string") call.function.name += part.function.name
          const given = part?.function?.arguments
          if (typeof given === "string") call.function.arguments += given
          else if (given && typeof given === "object") call.function.arguments = JSON.stringify(given)
        }
      }
      response.setEncoding("utf8").on("data", (part: string) => {
        text += part
        if (!events) return
        const lines = text.split("\n")
        text = lines.pop()!
        for (const line of lines) {
          if (!line.startsWith("data:")) continue
          let one: any
          try { one = JSON.parse(line.slice(5)) } catch { continue } // "[DONE]", too
          sign()
          if (one?.usage) usage = one.usage
          const choice = one?.choices?.[0]
          if (!choice) continue
          any = true
          more(choice.delta)
        }
      })
      response.on("end", () => {
        const status = response.statusCode!
        if (events) {
          calls.forEach((call, n) => { call.id ||= `call_${n}` })
          return done({ status, ...(retry !== undefined && { retry }), body: any ? { choices: [{ message: { role: "assistant", content, ...(calls.length > 0 && { tool_calls: calls }) } }], ...(usage !== undefined && { usage }) } : undefined })
        }
        let read: unknown
        try { read = JSON.parse(text) } catch { /* not in their form */ }
        done({ status, ...(retry !== undefined && { retry }), body: read })
      })
      response.on("error", fail)
    })
    sending.on("error", fail)
    sending.end(JSON.stringify(body))
  })
}

async function has(server: Server): Promise<string[] | undefined> {
  try {
    const { body } = await send(`${server.url}/v1/models`, AbortSignal.timeout(500))
    const models = (body.data as { id: string }[]).map(one => one.id).filter(id => !/embed/i.test(id))
    return models.length ? models : undefined
  } catch {
    return undefined
  }
}

/** When there is room again, from the seconds or the date a server gave. */
function when(retry: string | undefined): number | undefined {
  if (retry === undefined) return
  const at = /^\d+$/.test(retry) ? Date.now() + Number(retry) * 1000 : Date.parse(retry)
  return Number.isFinite(at) ? at : undefined
}

/** A message, and for an answer with a window, what stays of it once there are newer ones. */
type Kept = { message: object; earlier?: object | null }

/** The last windows whole. Before them only Pact's own words, and no picture. */
function room(kept: Kept[]): object[] {
  let windows = 0
  const messages: object[] = []
  for (const { message, earlier } of kept.toReversed()) {
    const stale = earlier !== undefined && windows >= WINDOWS
    if (earlier) windows++
    const one = stale ? earlier : message
    if (one) messages.push(one)
  }
  return messages.reverse()
}

export function local(o: { servers?: Server[] } = {}): Brain {
  const servers = o.servers ?? SERVERS
  const found = () => Promise.all(servers.map(async server => ({ ...server, models: await has(server) })))
    .then(all => all.flatMap(one => one.models ? [{ ...one, models: one.models }] : []))

  return {
    id: "local", name: NAME, local: true,

    async look(): Promise<Ai> {
      const ai = { id: "local", name: NAME, local: true }
      const here = await found()
      if (!here.length) return { ...ai, about: "Not on this Mac", state: "not here", get: "https://ollama.com/download" }
      return { ...ai, about: here.map(one => one.name).join(" and "), state: "ready", models: [...new Set(here.flatMap(one => one.models))] }
    },

    // The model the person chose, or the first there is: it is the one already loaded, and another would first have to be.
    // Nothing leaves this Mac.
    quick({ system, model }): Quick {
      const quick: Quick = {
        uses: model ?? "the model that is loaded",
        warm() {},
        async ask(words, signal, heard) {
          const here = await found()
          const server = model === undefined ? here[0] : here.find(one => one.models.includes(model))
          if (!server) throw new Error("not here")
          quick.uses = model ?? server.models[0]!
          const answer = await flow(`${server.url}/v1/chat/completions`, signal, {
            model: quick.uses, stream: true, temperature: 0.2, max_tokens: 700,
            messages: [{ role: "system", content: system }, { role: "user", content: words }],
          }, heard)
          if (answer.status !== 200 || answer.said === undefined) throw new Error("no answer")
          return answer.said
        },
        async rest() {},
      }
      return quick
    },

    run({ brief, wish, model, use, news }) {
      const cut = new AbortController()
      const kept: Kept[] = [{ message: { role: "system", content: brief } }]
      let server: Server & { models: string[] } | undefined
      let queue: Promise<void> = Promise.resolve()
      let whole = false // its server took no answer asked for as it comes, so it is asked for whole from then on

      const report = (one: News) => { if (!cut.signal.aborted) news(one) }
      const broken = (words: string) => report({ is: "broken", words })

      /** Asks, does what is asked for, and asks again, until it answers with words. */
      async function turn(words: string) {
        kept.push({ message: { role: "user", content: words } })
        if (!server) {
          const here = await found()
          server = model === undefined ? here[0] : here.find(one => one.models.includes(model))
          if (!server) return broken(`Pact couldn't find that ${NAME}. Start Ollama or LM Studio, then carry on.`)
        }
        while (!cut.signal.aborted) {
          let answer: Answer
          try {
            // asked for as it comes, so that every piece shows that it is still at it. What comes of it is the same
            const ask = { model: model ?? server.models[0], messages: room(kept), tools: offered }
            answer = whole ? await send(`${server.url}/v1/chat/completions`, cut.signal, { ...ask, stream: false })
              : await pieces(`${server.url}/v1/chat/completions`, cut.signal, { ...ask, stream: true, stream_options: { include_usage: true } }, () => report({ is: "alive" }))
            // a server that can't send an answer with tools that way says so at once: it is asked again, whole
            if (!whole && (answer.status === 400 || answer.status === 422 || answer.status === 501)) {
              whole = true
              answer = await send(`${server.url}/v1/chat/completions`, cut.signal, { ...ask, stream: false })
            }
          } catch {
            return broken(`${server.name} closed by itself.`)
          }
          if (answer.status === 429) {
            const until = when(answer.retry)
            return report({ is: "limit", ...(until !== undefined && { until }) })
          }
          if (answer.status === 401 || answer.status === 403) return report({ is: "signed out" })
          const used = answer.body?.usage
          if (used) news({ is: "used", in: used.prompt_tokens ?? 0, out: used.completion_tokens ?? 0, cached: used.prompt_tokens_details?.cached_tokens ?? 0 })
          const message = answer.body?.choices?.[0]?.message
          if (answer.status !== 200 || !message) return broken(`${server.name} answered in a way Pact doesn't know.`)
          const calls: { id: string; function: { name: string; arguments: string } }[] = message.tool_calls ?? []
          if (!calls.length) return report({ is: "quiet", words: String(message.content ?? "") })
          kept.push({ message: { role: "assistant", content: message.content ?? "", tool_calls: calls } })
          const pictures: Kept[] = []
          for (const call of calls) {
            let details: unknown = null // Pact's tools say that they couldn't read it
            try { details = JSON.parse(call.function.arguments || "{}") } catch { /* said by the tool */ }
            if (cut.signal.aborted) return
            const got = await use(call.function.name, details, cut.signal)
            if (got.ended) return
            const answered = (window?: string) => ({ role: "tool", tool_call_id: call.id, content: [got.words, window].filter(Boolean).join("\n\n") })
            kept.push({ message: answered(got.window), ...(got.window !== undefined && { earlier: answered("An earlier window.") }) })
            if (got.picture !== undefined) {
              pictures.push({ message: { role: "user", content: [{ type: "image_url", image_url: { url: `data:image/jpeg;base64,${got.picture}` } }] }, earlier: null })
            }
          }
          kept.push(...pictures) // after all the answers, which have to follow the calls directly
        }
      }

      const take = (words: string) => {
        queue = queue.then(() => turn(words)).catch(() => broken(`Pact couldn't go on with the ${NAME}.`))
      }
      take(wish)

      const run: Run = {
        tell(words) { if (!cut.signal.aborted) take(words) },
        // What it asked for is cut through the signal. Nothing is waited for: a call can be a question of its own.
        async stop() { cut.abort() },
      }
      return run
    },
  }
}
