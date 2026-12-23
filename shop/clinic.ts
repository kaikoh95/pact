// A made-up clinic where a free time can be booked.
import { esc, type Place } from "./html.ts"
import type { Route } from "./state.ts"

const place: Place = { name: "Brindle Lane Clinic", kind: "clinic", home: "/clinic", nav: [["/clinic", "Book a visit"]] }
const days = ["Monday 4 January", "Tuesday 5 January", "Wednesday 6 January"]
const times = ["09:00", "09:40", "11:20", "14:30", "16:10"]
const alreadyTaken = new Set(["Monday 4 January at 09:00", "Tuesday 5 January at 14:30", "Wednesday 6 January at 11:20"])

export const clinic: Route = (ask) => {
  const { path, method, form, state } = ask
  const show = (title: string, body: string, status?: number) => ask.page({ title, body, place }, status)
  const taken = (slot: string) => alreadyTaken.has(slot) || state.bookings.some((b) => `${b.day} at ${b.time}` === slot)
  const booking = (problem?: string) => `<h1>Book a visit</h1>
<p>With Dr. Ives. Visits take thirty minutes.</p>
${problem ? `<p class="problem" role="alert">${problem}</p>` : ""}
<form method="post" action="/clinic">
  ${days.map((day) => `<fieldset><legend>${day}</legend><div class="times">${times.map((time) => {
    const slot = `${day} at ${time}`
    return taken(slot) ? `<span class="taken">${time} <span class="sr">taken</span></span>`
      : `<label><input type="radio" name="slot" value="${slot}" aria-label="${slot}" required> ${time}</label>`
  }).join("")}</div></fieldset>`).join("")}
  <div class="narrow">
    <label for="name">Your name</label><input id="name" name="name" autocomplete="name" required>
    <label for="reason">What is it about? (optional)</label><input id="reason" name="reason">
    <button class="main">Book appointment</button>
  </div>
</form>`

  if (path === "/clinic") {
    if (method !== "POST") return show("Book a visit", booking()), true
    const [day = "", time = ""] = (form.get("slot") ?? "").split(" at ")
    const name = form.get("name")?.trim() ?? ""
    if (!days.includes(day) || !times.includes(time) || !name) return show("Book a visit", booking("Pick a time and give your name."), 400), true
    if (taken(`${day} at ${time}`)) return show("Book a visit", booking("That time has just been taken."), 409), true
    state.bookings.push({ day, time, name, reason: form.get("reason")?.trim() ?? "", at: Date.now() })
    return ask.to(`/clinic/booked/${state.bookings.length}`), true
  }
  const made = path.startsWith("/clinic/booked/") ? state.bookings[Number(path.slice(15)) - 1] : undefined
  if (!made) return false
  return show("Appointment booked", `<div class="done"><h1>Appointment booked</h1>
<p><strong>${made.day} at ${made.time}</strong><br>with Dr. Ives, for ${esc(made.name)}.</p>
<p><a href="/clinic">Back to the times</a></p></div>`), true
}
