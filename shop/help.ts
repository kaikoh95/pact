// A made-up help desk: a queue that moves a place at a time, then Sam. The place only changes when somebody
// leaves the queue, so the page stays still in between and each move can be noticed.
import { esc } from "./html.ts"
import type { Route } from "./state.ts"

const places = 3

export const help: Route = (ask) => {
  const { path, method, form, visit, state } = ask
  if (path !== "/help") return false
  const wait = Number(ask.query.get("wait"))
  if (wait > 0) visit.wait = wait * 1000
  const each = visit.wait ?? 4000
  const passed = visit.joined === undefined ? 0 : Date.now() - visit.joined
  const served = visit.joined !== undefined && passed >= places * each

  if (method === "POST") {
    const words = (form.get("words") ?? "").trim()
    if (words && (visit.joined === undefined || served)) {
      visit.chat.push({ who: "you", words })
      state.sent.push({ where: "help", to: "Sam", words, at: Date.now() })
      if (served) visit.chat.push({ who: "sam", words: "Thanks, I've noted that. Is there anything else?" })
      visit.joined ??= Date.now()
    }
    return ask.to("/help"), true
  }

  const said = () => `<ul class="chat" aria-label="Chat">${visit.chat.map((m) => `<li class="${m.who}"><span class="sr">${m.who === "you" ? "You" : "Sam"}: </span>${esc(m.words)}</li>`).join("")}</ul>`
  const box = (label: string, button: string) => `<form method="post" action="/help" class="compose">
  <label for="words">${label}</label><textarea id="words" name="words" required></textarea>
  <button class="main">${button}</button>
</form>`
  const show = (body: string, head?: string, script?: string) =>
    ask.page({ title: "Help", body: `<h1>Help</h1>${body}`, ...(head && { head }), ...(script && { script }) })

  if (visit.joined === undefined) return show(`<p>Chat with us about an order or a lamp.</p>${box("What do you need?", "Start chat")}`), true
  if (!served) {
    const place = places - Math.floor(passed / each)
    const next = Math.ceil(each - (passed % each)) + 20
    return show(
      `${said()}<p class="queue" role="status" data-next="${next}">You're number <strong>${place}</strong> in the queue. Sam will be with you soon.</p>`,
      `<noscript><meta http-equiv="refresh" content="${Math.ceil(next / 1000)}"></noscript>`,
      "/help.js",
    ), true
  }
  if (!visit.chat.some((m) => m.who === "sam")) visit.chat.push({ who: "sam", words: "Hello, it's Sam. Sorry for the wait. How can I help?" })
  return show(`<p role="status">You're talking with Sam.</p>${said()}${box("Your message", "Send")}`), true
}
