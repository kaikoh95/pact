// A made-up mailbox with three messages.
import { esc, type Place } from "./html.ts"
import type { Route } from "./state.ts"

const place: Place = { name: "Plainpost", kind: "mailbox", home: "/mail", nav: [["/mail", "Inbox"]] }
const letters = [
  { from: "Mo Abara", subject: "Saturday lunch?", when: "09:12", words: "Hi Robin,\n\nAre you free on Saturday? I thought we could try the noodle place by the canal at one.\n\nMo" },
  { from: "Tallowmere", subject: "Your lamp is on its way", when: "Yesterday", words: "Hello Robin,\n\nYour parcel left our workshop this morning. It should reach you within three days.\n\nTallowmere" },
  { from: "Brindle Lane Clinic", subject: "Time for your check-up", when: "Monday", words: "Dear Robin,\n\nIt has been a year since your last visit. You can book a time on our site when it suits you.\n\nThe desk at Brindle Lane" },
]

export const mail: Route = (ask) => {
  const { path, method, form, state } = ask
  const show = (title: string, body: string, status?: number) => ask.page({ title, body, place }, status)
  if (path === "/mail") {
    return show("Inbox", `<h1>Inbox</h1><ul class="messages">${letters.map((l, i) =>
      `<li><a href="/mail/${i + 1}"><strong>${l.from}</strong> ${l.subject} <span>${l.when}</span></a></li>`).join("")}</ul>`), true
  }
  const n = /^\/mail\/([1-3])$/.exec(path)?.[1]
  if (!n) return false
  const letter = letters[Number(n) - 1]!
  if (method === "POST") {
    const reply = (form.get("reply") ?? "").replaceAll("\r\n", "\n")
    if (!reply.trim()) return ask.to(path), true
    state.sent.push({ where: "mail", to: letter.from, words: reply, at: Date.now() })
    return ask.to(`${path}?sent=1`), true
  }
  const replies = state.sent.filter((s) => s.where === "mail" && s.to === letter.from)
  return show(letter.subject, `<p><a href="/mail">Back to the inbox</a></p>
<h1>${letter.subject}</h1><p class="small">From ${letter.from}</p>
<div class="letter">${esc(letter.words)}</div>
${ask.query.has("sent") ? `<p role="status"><strong>Your reply was sent.</strong></p>` : ""}
<ul class="chat">${replies.map((r) => `<li class="you letter">${esc(r.words)}</li>`).join("")}</ul>
<form method="post" action="${path}" class="compose">
  <label for="reply">Reply to ${letter.from}</label>
  <textarea id="reply" name="reply" required></textarea>
  <button class="main">Send</button>
</form>`), true
}
