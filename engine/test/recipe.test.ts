import { test } from "node:test"
import assert from "node:assert/strict"
import { alike, fill, kept, recipeFrom, recipeWith } from "../src/recipe.ts"

type Did = Parameters<typeof recipeFrom>[0]["did"][number]
const where = { app: "com.apple.Safari", site: "lumen.example" }
const did = (d: Partial<Did> & Pick<Did, "act">): Did => ({ words: "Do it", where, meaning: "harmless", ...d })
const trip: Did[] = [
  did({ words: "Open the shop", act: "open", url: "https://lumen.example/search?q=desk+lamp&session=s3cr3t#top", meaning: "look" }),
  did({ words: "Look at the page", act: "look", meaning: "look" }),
  did({ words: "Search for desk lamp", act: "type", control: { role: "field", name: "Search" }, typed: "desk lamp" }),
  did({ words: "Press Return", act: "keys", keys: "Return" }),
  did({ words: "Pick the desk lamp for Ana Tan", act: "press", url: "https://lumen.example/desk%20lamp/ana-tan", control: { role: "link", name: "Desk Lamp A for Ana Tan", near: "Ana Tan's pick" } }),
  did({ words: "Say who it is for", act: "type", control: { role: "field", name: "Name" }, typed: "Ana Tan" }),
  did({ words: "Type 4242 4242 4242 4242", act: "type", control: { role: "field", name: "Card number" }, typed: "4242 4242 4242 4242", yours: "card" }),
  did({ words: "Pay with the card ending 4242", act: "press", control: { role: "button", name: "Pay with card 4242424242424242", near: "•••• 4242" }, meaning: "pay" }),
]
const about = (kind: "steps" | "exact", more: Partial<Parameters<typeof recipeFrom>[0]> = {}) => ({
  id: "r1", name: "A desk lamp for Ana Tan", about: "Finds a desk lamp and pays with 4242 4242 4242 4242", kind,
  person: "p1", job: "job1", at: 7, plan: ["Search lumen.example for a desk lamp", "Buy it for Ana Tan at $24.00", "Email Priya from Lumen about it"], did: trip, ...more,
})
const gone = /desk|lamp\b(?! A)|ana\b|\btan\b|4242|s3cr3t/i

test("an exact recipe keeps the site, the address without its query, what to find and which act", () => {
  const recipe = recipeFrom(about("exact", { did: [trip[0]!, did({ act: "press", url: "https://u:p@lumen.example/basket?x=1#y", control: { role: "button", name: "Add to basket", nth: 2, near: "Lamp B" }, words: "Add it" })] }))
  assert.equal(recipe.kind, "exact")
  assert.equal(recipe.version, 1)
  assert.deepEqual(recipe.made, { by: "p1", at: 7, from: "job1" })
  assert.deepEqual(recipe.needs, { macs: 1, apps: ["com.apple.Safari"], signedIn: [] })
  assert.equal(recipe.steps[0]!.url, "https://lumen.example/search")
  assert.deepEqual(recipe.steps[1], { words: "Add it", act: "press", where, url: "https://lumen.example/basket", find: { role: "button", name: "Add to basket", nth: 2, near: "Lamp B" }, meaning: "harmless" })
})
test("looking is not a step", () => assert.equal(recipeFrom(about("exact")).steps.length, trip.length - 1))
test("everything typed becomes a blank, and disappears everywhere else", () => {
  const recipe = recipeFrom(about("exact"))
  const saved = JSON.stringify(recipe)
  assert.doesNotMatch(saved, gone)
  assert.equal(recipe.blanks.length, 2)
  for (const blank of recipe.blanks) assert.equal(blank.like, undefined)
  const [search] = recipe.blanks
  assert.equal(recipe.steps[1]!.type, `{${search!.id}}`)
  assert.equal(recipe.steps[1]!.words, `Search for {${search!.id}}`)
})
test("a private step becomes the person's own, with nothing else about it", () => {
  const recipe = recipeFrom(about("exact"))
  assert.deepEqual(recipe.steps.at(-2), { words: "You type your card details", yours: "card" })
})
for (const kind of ["steps", "exact"] as const) {
  test(`a ${kind} recipe holds none of what was typed`, () => assert.doesNotMatch(JSON.stringify(recipeFrom(about(kind))), gone))
}
test("a steps recipe keeps only the plan's words, with typed things, amounts, sites and names as blanks", () => {
  const recipe = recipeFrom(about("steps"))
  const saved = JSON.stringify(recipe)
  assert.doesNotMatch(saved, /lumen|\$24|24\.00|priya/i)
  assert.equal(recipe.steps.length, 3)
  for (const step of recipe.steps) assert.deepEqual(Object.keys(step), ["words"])
  assert.match(recipe.steps[0]!.words, /^Search \{b\d+\} for a \{b\d+\}$/)
  assert.match(recipe.steps[2]!.words, /^Email \{b\d+\} from \{b\d+\} about it$/)
  assert.deepEqual(recipe.needs.signedIn, [])
  const ids = new Set(recipe.blanks.map(b => b.id))
  for (const [, id] of saved.matchAll(/\{(\w+)\}/g)) assert.ok(ids.has(id!), id)
})
test("a name in the wish is not kept, unless it is the site itself", () => {
  const recipe = recipeFrom(about("steps", { wish: "Send Priya a lamp from Lumen", plan: ["Priya gets the link", "Open Lumen"], did: [] }))
  assert.match(recipe.steps[0]!.words, /^\{b\d+\} gets the link$/)
  const kept = recipeFrom(about("exact", { wish: "Find it on Lumen", did: [did({ act: "press", words: "Press Lumen Plus", control: { role: "button", name: "Lumen Plus" } })] }))
  assert.equal(kept.steps[0]!.find!.name, "Lumen Plus")
})
test("signing in is something the recipe needs", () => {
  const signIn = did({ act: "press", words: "Sign in", control: { role: "button", name: "Sign in" }, meaning: "sign_in" })
  assert.deepEqual(recipeFrom(about("exact", { did: [signIn] })).needs.signedIn, ["lumen.example"])
})
test("what was chosen from a list becomes a blank, with the choice as its example", () => {
  const choose = did({ act: "choose", words: "Choose Singapore", control: { role: "field", name: "Country" }, typed: "Singapore" })
  const recipe = recipeFrom(about("exact", { did: [choose] }))
  assert.deepEqual(recipe.blanks, [{ id: "b1", ask: "Country", like: "Singapore" }])
  assert.deepEqual(recipe.steps[0], { words: "Choose {b1}", act: "choose", where, find: { role: "field", name: "Country" }, type: "{b1}", meaning: "harmless" })
})
test("a choice that was also typed has no example", () => {
  const list = [did({ act: "type", typed: "Ana Tan" }), did({ act: "choose", typed: "Ana Tan", control: { role: "field", name: "For" } })]
  const recipe = recipeFrom(about("exact", { did: list }))
  assert.equal(recipe.blanks.length, 1)
  assert.doesNotMatch(JSON.stringify(recipe), /ana/i)
})
test("very short typed things are only taken where they stand alone", () => {
  const recipe = recipeFrom(about("exact", { did: [did({ act: "type", typed: "2", words: "Set 2, not 24 or B2" })] }))
  assert.equal(recipe.steps[0]!.words, "Set {b1}, not 24 or B2")
})
test("what goes into a recipe can be signed", async () => {
  const { canon } = await import("../src/canon.ts")
  for (const kind of ["steps", "exact"] as const) assert.doesNotThrow(() => canon(recipeFrom(about(kind))))
})

test("what stood in each blank is given beside the recipe, never in it, and never a card", () => {
  for (const kind of ["exact", "steps"] as const) {
    const { recipe, stood } = recipeWith(about(kind))
    assert.deepEqual(recipe, recipeFrom(about(kind)))
    assert.deepEqual(Object.keys(stood).sort(), recipe.blanks.map(blank => blank.id).sort())
    assert.doesNotMatch(JSON.stringify(stood), /4242/)
  }
  const { recipe, stood } = recipeWith(about("exact"))
  assert.deepEqual(recipe.blanks.map(blank => [blank.ask, stood[blank.id]]), [["Search", "desk lamp"], ["Name", "Ana Tan"]])
  assert.equal(fill(recipe.steps[1]!.words, stood), "Search for desk lamp")
  const steps = recipeWith(about("steps"))
  assert.equal(fill(steps.recipe.steps[1]!.words, steps.stood), "Buy it for Ana Tan at $24.00")
})
test("a name of several words is one blank, and a part of it means the same one", () => {
  const { recipe, stood } = recipeWith(about("steps", { name: "A lamp", about: "Buy me Lamp A in green for Ana Maria Tan", plan: ["Find Lamp A", "Compare it with Lamp B", "Maria gets the link"], did: [] }))
  assert.deepEqual(recipe.blanks.map(blank => [blank.ask, stood[blank.id]]), [["Who or what", "Lamp A"], ["Who or what", "Ana Maria Tan"], ["Who or what", "Lamp B"]])
  assert.equal(recipe.about, "Buy me {b1} in green for {b2}")
  assert.deepEqual(recipe.steps.map(step => step.words), ["Find {b1}", "Compare it with {b3}", "{b2} gets the link"])
})
test("what begins a name and what goes on with it", () => {
  const found = (plan: string) => { const { recipe, stood } = recipeWith(about("steps", { name: "x", about: "", plan: [plan], did: [] })); return recipe.blanks.map(blank => stood[blank.id]) }
  assert.deepEqual(found("Ask Priya's friend Ben Ong, then Mia"), ["Priya", "Ben Ong", "Mia"])
  assert.deepEqual(found("Find Galaxy S25 Ultra and Room B12, not 24 of them"), ["Galaxy S25 Ultra", "Room B12"])
  assert.deepEqual(found("Book it on Monday for Ana, I think. Then Ben pays"), ["Ana", "Ben"])
  assert.deepEqual(found("Buy the A and the USB cable"), [])
  assert.deepEqual(found("Tell “Zoe” about O’Neill"), ["Zoe"])
})
const press1 = (name: string, words = "Press it", near?: string) => did({ act: "press", words, control: { role: "button", name, ...(near && { near }) } })
test("a word that the page itself used before it was typed is not a part of what was typed", () => {
  const recipe = recipeFrom(about("exact", { wish: "a desk lamp", about: "a desk lamp", did: [
    press1("Lamp A", "Opening Lamp A"), did({ act: "type", typed: "1 Lamp Street", words: "Filling in address", control: { role: "field", name: "Address" } }),
    press1("Deliver to 1 Lamp Street"), press1("Lamp shop help"),
  ] }))
  assert.deepEqual(recipe.steps.map(step => [step.words, step.find!.name]), [["Opening Lamp A", "Lamp A"], ["Filling in address", "Address"], ["Press it", "Deliver to {b1}"], ["Press it", "Lamp shop help"]])
})
test("a word that their wish writes small is an ordinary word, not a part of what was typed", () => {
  const { recipe, stood } = recipeWith(about("exact", { name: "Desk lamp", wish: "Buy me a desk lamp for under $30", about: "Buy me a desk lamp for under $30", did: [
    did({ act: "type", typed: "1 Lamp Street", words: "Filling in address", control: { role: "field", name: "Address" } }), press1("Lamp A", "Opening Lamp A"), press1("Deliver to 1 lamp street"),
  ] }))
  assert.equal(recipe.about, "Buy me a desk lamp for under $30")
  assert.deepEqual(recipe.steps.map(step => [step.words, step.find!.name]), [["Filling in address", "Address"], ["Opening Lamp A", "Lamp A"], ["Press it", "Deliver to {b1}"]])
  assert.deepEqual(stood, { b1: "1 Lamp Street" })
})
test("a part of what was typed is left out of what to find, so that the rest is looked for", () => {
  const recipe = recipeFrom(about("exact", { did: [
    did({ act: "type", typed: "Ana Tan", words: "Say who" }), press1("Deliver to Ana", "Greeting Ana", "Ana's friends"), press1("Next", "Going on", "Tan"),
    did({ act: "type", typed: "4242 4242 4242 4242", yours: "card" }), press1("Pay with •••• 4242"),
  ] }))
  assert.deepEqual(recipe.steps.map(step => step.find && [step.words, step.find.name, step.find.near]),
    [undefined, ["Greeting {b1}", "Deliver to {…}", "{…}'s friends"], ["Going on", "Next", undefined], undefined, ["Press it", "Pay with •••• {…}", undefined]])
})
test("an address stops before a part that a value can't bring back as it was", () => {
  const typed = did({ act: "type", typed: "Desk lamp" })
  const at = (path: string) => { const { recipe, stood } = recipeWith(about("exact", { did: [typed, did({ act: "open", url: `https://lumen.example${path}` })] })); return [recipe.steps[1]!.url, fill(recipe.steps[1]!.url!, stood)] }
  assert.deepEqual(at("/find/Desk%20lamp/all"), ["https://lumen.example/find/{b1}/all", "https://lumen.example/find/Desk lamp/all"])
  assert.equal(at("/find/desk-lamp/all")[0], "https://lumen.example/find")
  assert.equal(at("/Desk/all")[0], "https://lumen.example")
})

test("fill puts the values in", () => {
  assert.equal(fill("Buy {b1} for {b2}, {b1}", { b1: "a lamp", b2: "$& me" }), "Buy a lamp for $& me, a lamp")
  assert.equal(fill("No blanks", {}), "No blanks")
})
test("a missing value throws", () => {
  assert.throws(() => fill("Buy {b1}", {}), /b1/)
  assert.throws(() => fill("Buy {constructor}", {}), /constructor/)
})

const press = (name: string, site = "lumen.example", typed?: string): Did =>
  did({ act: "press", where: { app: "com.apple.Safari", site }, control: { role: "button", name }, ...(typed ? { typed } : {}) })
test("the same trip twice is 1, and another shop is 0", () => {
  const once = [press("Add to basket"), press("Pay now")]
  assert.equal(alike(once, [did({ act: "look" }), ...structuredClone(once)]), 1)
  assert.equal(alike(once, [press("Add to basket", "other.example"), press("Pay now", "other.example")]), 0)
})
test("half the same trip is in between, and nothing pressed is not alike", () => {
  assert.equal(alike([press("a"), press("b")], [press("a"), press("c")]), 1 / 3)
  assert.equal(alike([press("a"), press("a")], [press("a")]), 0.5)
  assert.equal(alike([], []), 0)
})

test("a choice that holds something typed has no example", () => {
  const list = [did({ act: "type", typed: "Ana Tan" }), did({ act: "choose", typed: "Send to Ana Tan", control: { role: "field", name: "For" } })]
  assert.doesNotMatch(JSON.stringify(recipeFrom(about("exact", { did: list }))), /ana|tan\b/i)
})

test("each capitalised word or number of a typed text goes, wherever it stands alone", () => {
  const list = [
    did({ act: "type", typed: "Ana Tan", words: "Say who" }),
    did({ act: "type", typed: "flat B12 in Lumen Court", words: "Say where" }),
    did({ act: "press", words: "Greet Ana, then Tan's friend at B12 Court", control: { role: "button", name: "Lumen help for Banana Stand", near: "ANA" } }),
  ]
  const recipe = recipeFrom(about("exact", { name: "For Ana", about: "Tan", did: list }))
  const press = recipe.steps[2]!
  assert.doesNotMatch(JSON.stringify(recipe).replaceAll("Banana Stand", ""), /\bana\b|\btan\b|b12|court/i)
  assert.equal(press.find!.name, "Lumen help for Banana Stand") // the site's own name stays, and so do longer words
  assert.match(press.words, /^Greet \{b1\}, then \{b1\}'s friend at \{b2\} \{b2\}$/)
})
test("a chosen option that holds a typed word has no example", () => {
  const list = [did({ act: "type", typed: "Ana Tan" }), did({ act: "choose", typed: "Ana (work)", control: { role: "field", name: "For" } })]
  assert.doesNotMatch(JSON.stringify(recipeFrom(about("exact", { did: list }))), /\bana\b/i)
})
const urlOf = (path: string) => recipeFrom(about("exact", { did: [did({ act: "open", url: `https://lumen.example${path}` })] })).steps[0]!.url
for (const [path, kept] of [
  ["/lamp-2", "/lamp-2"], ["/lamp/a", "/lamp/a"], ["/reset/x7Kp92qs/go", "/reset"], ["/orders/58213/items", "/orders"], ["/u/550e8400-e29b-41d4-a716-446655440000", "/u"],
  ["/s/abcdefghijklmnopqrstuvwxy/z", "/s"], ["/s/abcdefghijklmnopqrstuvwx", "/s/abcdefghijklmnopqrstuvwx"], ["/a-very-long-name-of-a-page-about-lamps", "/a-very-long-name-of-a-page-about-lamps"],
  ["/8f3a9c/lamp", ""], ["/item%34%32%34%32%34", ""],
] as const) {
  test(`the address ${path} keeps ${kept || "the site alone"}`, () => assert.equal(urlOf(path), `https://lumen.example${kept}`))
}

test("names are compared as a recipe keeps them: NFKC, one space, and braces as brackets", () => {
  assert.equal(kept("  Ａdd\u00a0 to\n{basket} "), "Add to (basket)")
})

// ---------- What says who somebody is, typed or not ----------

const opened = (url: string) => did({ act: "open", url })
const one = (d: Did, theirs: string[] = []) => recipeFrom(about("exact", { name: "x", about: "x", plan: [], did: [d], theirs })).steps[0]!

for (const [what, personal] of [
  ["telephone number", "+64 21 123 4567"], ["telephone number", "+6591234567"], ["telephone number", "(555) 123-4567"], ["telephone number", "555-123-4567"],
  ["telephone number", "021 123 4567"], ["telephone number", "09-123 4567"], ["telephone number", "0412345678"], ["telephone number", "07700 900123"],
  ["telephone number", "9123 4567"], ["telephone number", "01 23 45 67 89"], ["telephone number", "555-0199"],
  ["telephone number", "91234567"], ["telephone number", "61234567"],
  ["mail address", "ana.tan+news@mail.example.co.nz"], ["own name", "Ana Tan"], ["own name", "ANA"],
] as const) {
  test(`a ${what} is left out wherever it stands: ${personal}`, () => {
    const step = one(did({ act: "press", words: `Call ${personal} now`, control: { role: "button", name: `Call ${personal} now`, near: `Saved: ${personal}` } }), ["Ana Tan"])
    assert.deepEqual([step.words, step.find!.name, step.find!.near], ["Call … now", "Call {…} now", "Saved: {…}"])
    if (what !== "telephone number" || personal.startsWith("+")) {
      assert.equal(one(opened(`https://lumen.example/account/${encodeURIComponent(personal)}/orders`), ["Ana Tan"]).url, "https://lumen.example")
    }
  })
}
test("of a card only its ending is left out", () => {
  for (const [name, left] of [
    ["Visa •••• 4242", "Visa •••• {…}"], ["Card ending in 4242", "Card ending in {…}"], ["Mastercard **4242", "Mastercard **{…}"], ["xxxx-4242", "xxxx-{…}"],
    ["Amex ending 4242", "Amex ending {…}"], ["Visa 4242", "Visa {…}"],
  ]) {
    assert.equal(one(did({ act: "press", control: { role: "button", name: name! } })).find!.name, left)
  }
})
test("a name of their own is found however it is joined, and its parts alone", () => {
  assert.equal(one(opened("https://lumen.example/u/ana-tan/orders"), ["Ana Tan"]).url, "https://lumen.example")
  assert.equal(one(did({ act: "press", control: { role: "button", name: "Tan, deliver to you" } }), ["Ana Tan"]).find!.name, "{…}, deliver to you")
  assert.equal(one(did({ act: "press", control: { role: "button", name: "Banana Stand" } }), ["Ana"]).find!.name, "Banana Stand")
  assert.doesNotMatch(JSON.stringify(recipeFrom(about("steps", { name: "For 王小明", about: "王小明的灯", plan: ["寄给王小明"], did: [], theirs: ["王小明"] }))), /王/)
})
test("dates, sizes, prices and counts are not telephone numbers", () => {
  for (const name of [
    "24.12.2026", "2026-12-24", "12/24/2026", "24 December 2026", "2026–2027", "10:30 - 11:30", "120 x 200 x 75 cm", "Size 38 40 42", "$1,299.00", "1 299 000 ₫",
    "Rp 150.000.000", "€1.234,56", "1,000,000 sold", "iPhone 17 256 GB", "Page 2 of 4000", "4.8 (12 345)", "Model WH-1000XM5", "Visa and 3 more", "Gift card $2000",
  ]) assert.equal(one(did({ act: "press", control: { role: "button", name } })).find!.name, name)
  for (const path of ["/sale/2026-12-24", "/p/1299"]) assert.equal(one(opened(`https://lumen.example${path}`)).url, `https://lumen.example${path}`)
})
test("something typed that is also personal still has its blank", () => {
  const { recipe, stood } = recipeWith(about("exact", { theirs: ["Ana"], did: [
    did({ act: "type", typed: "ana@mail.example", words: "Type ana@mail.example", control: { role: "field", name: "Email" } }),
    did({ act: "type", typed: "021 123 4567", words: "Type 021 123 4567", control: { role: "field", name: "Phone" } }),
  ] }))
  assert.deepEqual(recipe.steps.map(step => step.words), ["Type {b1}", "Type {b2}"])
  assert.deepEqual(stood, { b1: "ana@mail.example", b2: "021 123 4567" })
})

test("in an address a bare number is a product as likely as a telephone, so the page is kept", () => {
  for (const path of ["/item/555-0199/buy", "/item/123-456-7890", "/p/0412-345-678", "/p/ending-4242"]) {
    assert.equal(one(opened(`https://lumen.example${path}`)).url, `https://lumen.example${path}`)
  }
})
test("an address that writes to somebody keeps only its site", () => {
  for (const host of ["wa.me", "api.whatsapp.com", "t.me", "m.me", "signal.me", "www.wa.me"]) {
    assert.equal(one(opened(`https://${host}/anatan/send`)).url, `https://${host}`)
  }
  assert.equal(one(opened("https://lumen.example/t.me/send")).url, "https://lumen.example/t.me/send")
})
test("a price of eight figures is not a telephone number", () => {
  for (const name of ["₫ 30000000", "30000000 VND", "$80000000", "90000000₫", "Order 123456789"]) {
    assert.equal(one(did({ act: "press", control: { role: "button", name } })).find!.name, name)
  }
})
