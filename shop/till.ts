// The basket, signing in, checkout and the page that says the order is placed. All of it works without scripts.
import { esc, price } from "./html.ts"
import { lamp } from "./lamps.ts"
import { order, type Ask, type Line, type Route } from "./state.ts"

export const account = { email: "robin@example.test", password: "lantern-42" }
const countries = ["Australia", "Canada", "Ireland", "New Zealand", "Singapore", "United Kingdom", "United States"]

const total = (lines: Line[]) => lines.reduce((sum, l) => sum + l.cents * l.qty, 0)
export const count = (lines: Line[]) => lines.reduce((sum, l) => sum + l.qty, 0)
const quantity = (text: string | null) => Math.min(9, Math.max(0, Math.floor(Number(text) || 0)))

const basket = (lines: Line[]) => lines.length === 0
  ? `<h1>Your basket</h1><p>Your basket is empty. <a href="/">See the lamps</a></p>`
  : `<h1>Your basket</h1>
<ul class="lines">${lines.map((l, i) => `<li>
  <img src="/lamp-${l.lamp}.jpg" alt="" width="674" height="1272">
  <div><a href="/lamps/${l.lamp}">${l.name}</a><p>${l.colour} · ${price(l.cents)} each</p>
    <form method="post" action="/basket/change" class="row">
      <input type="hidden" name="line" value="${i}">
      <label for="qty${i}">Quantity of ${l.name}, ${l.colour}</label>
      <input id="qty${i}" name="qty" type="number" min="1" max="9" value="${l.qty}">
      <button>Update</button>
      <button name="remove" value="yes" aria-label="Remove ${l.name}, ${l.colour}">Remove</button>
    </form></div>
  <p class="price">${price(l.cents * l.qty)}</p>
</li>`).join("")}</ul>
<p class="total"><span>Order total</span> <strong>${price(total(lines))}</strong></p>
<p><a class="button main" href="/checkout">Checkout</a></p>`

type Typed = Record<string, string>
const field = (typed: Typed, name: string, label: string, auto: string, extra = "") =>
  `<div class="field ${name}"><label for="${name}">${label}</label><input id="${name}" name="${name}" autocomplete="${auto}" value="${esc(typed[name] ?? "")}" required ${extra}></div>`

const checkout = (ask: Ask, typed: Typed, problem?: string) => `<h1>Checkout</h1>
${ask.visit.email ? `<p>Signed in as ${esc(ask.visit.email)}</p>` : `<p><a href="/sign-in">Sign in</a>, or carry on as a guest.</p>`}
${problem ? `<p class="problem" role="alert">${problem}</p>` : ""}
<div class="checkout">
<aside aria-label="Your order"><ul>${ask.visit.basket.map((l) => `<li><span>${l.qty} × ${l.name}, ${l.colour}</span> <span>${price(l.cents * l.qty)}</span></li>`).join("")}</ul>
<p>Delivery <span>Free</span></p>
<p class="total"><span>Order total</span> <strong>${price(total(ask.visit.basket))}</strong></p></aside>
<form method="post" action="/checkout">
  <fieldset><legend>Delivery</legend>
    ${field(typed, "name", "Full name", "name")}
    ${field(typed, "email", "Email", "email", 'type="email"')}
    ${field(typed, "address", "Address", "street-address")}
    ${field(typed, "city", "Town or city", "address-level2")}
    ${field(typed, "postcode", "Postcode", "postal-code")}
    <div class="field country"><label for="country">Country</label><select id="country" name="country" autocomplete="country-name" required>
      <option value="">Choose a country</option>${countries.map((c) => `<option${typed.country === c ? " selected" : ""}>${c}</option>`).join("")}</select></div>
  </fieldset>
  <fieldset><legend>Payment</legend>
    ${field({}, "card", "Card number", "cc-number", 'inputmode="numeric"')}
    ${field({}, "expiry", "Expiry (MM/YY)", "cc-exp")}
    ${field({}, "cvc", "Security code", "cc-csc", 'inputmode="numeric"')}
    <p class="small">A pretend card is fine: 4242 4242 4242 4242.</p>
  </fieldset>
  <button class="main">Pay now</button>
</form>
</div>`

const signIn = (email: string, problem?: string) => `<h1>Sign in</h1>
${problem ? `<p class="problem" role="alert">${problem}</p>` : ""}
<form method="post" action="/sign-in" class="narrow">
  <label for="email">Email</label><input id="email" name="email" type="email" autocomplete="username" value="${esc(email)}" required>
  <label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required>
  <button class="main">Sign in</button>
</form>
<p class="small">The pretend account is ${account.email} with the password ${account.password}.</p>`

export const till: Route = (ask) => {
  const { path, method, form, visit, state } = ask
  const show = (title: string, body: string, status?: number) => ask.page({ title, body, count: count(visit.basket) }, status)
  const post = method === "POST"

  if (path === "/basket") {
    if (!post) return show("Your basket", basket(visit.basket)), true
    const l = lamp(form.get("lamp") ?? undefined)
    const colour = form.get("colour") ?? l?.colours[0] ?? ""
    const qty = quantity(form.get("qty") ?? "1")
    if (!l || !l.colours.includes(colour) || qty < 1) return show("Your basket", basket(visit.basket), 400), true
    const same = visit.basket.find((line) => line.lamp === l.id && line.colour === colour)
    if (same) same.qty = Math.min(9, same.qty + qty)
    else visit.basket.push({ lamp: l.id, name: l.name, colour, qty, cents: l.cents })
    return ask.to("/basket"), true
  }
  if (path === "/basket/change" && post) {
    const i = Number(form.get("line"))
    const line = visit.basket[i]
    if (line) {
      const qty = form.has("remove") ? 0 : quantity(form.get("qty"))
      if (qty) line.qty = qty
      else visit.basket.splice(i, 1)
    }
    return ask.to("/basket"), true
  }
  if (path === "/checkout") {
    if (visit.basket.length === 0) return ask.to("/basket"), true
    const typed: Typed = post ? Object.fromEntries(form) : visit.email ? { email: visit.email, name: "Robin Vale" } : {}
    if (!post) return show("Checkout", checkout(ask, typed)), true
    const digits = (typed.card ?? "").replace(/[\s-]/g, "")
    const missing = ["name", "email", "address", "city", "postcode", "expiry", "cvc"].some((name) => !typed[name]?.trim())
    const problem = missing || !countries.includes(typed.country ?? "") ? "Please fill in every line."
      : /^\d{12,19}$/.test(digits) ? undefined : "That card number doesn't look right."
    if (problem) return show("Checkout", checkout(ask, typed, problem), 400), true
    const made = order(state, {
      items: visit.basket.map((l) => ({ ...l })),
      name: typed.name!, email: typed.email!, address: typed.address!, city: typed.city!, postcode: typed.postcode!, country: typed.country!,
      card: digits.slice(-4),
    })
    visit.basket = []
    return ask.to(`/order/${made.number}`), true
  }
  if (path.startsWith("/order/")) {
    const made = state.orders.find((o) => `/order/${o.number}` === path)
    if (!made) return false
    return show("Order placed", `<div class="done"><h1>Order placed</h1>
<p>Your order number is <strong>${made.number}</strong>.</p>
<p>${made.items.map((l) => `${l.qty} × ${l.name}, ${l.colour}`).join("<br>")}</p>
<p>Total paid <strong>${price(made.totalCents)}</strong>, card ending ${made.card}.</p>
<p><a href="/">Back to the lamps</a></p></div>`), true
  }
  if (path === "/sign-in") {
    if (!post) return show("Sign in", visit.email ? `<h1>You're signed in</h1><p>${esc(visit.email)}</p><p><a href="/">See the lamps</a></p>` : signIn("")), true
    if (form.get("email") !== account.email || form.get("password") !== account.password)
      return show("Sign in", signIn(form.get("email") ?? "", "That email and password don't match."), 401), true
    visit.email = account.email
    return ask.to(visit.basket.length ? "/checkout" : "/"), true
  }
  return false
}
