// Several Macs, one list, by the engine's own rules. Macs sleep, crash, answer late, twice and wrong at any moment, and
// the Mac that keeps the order may go for good. Signatures are left out: record and room tests have those.
import { test } from "node:test"
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { acceptsList, applyList, checkers, mayDo, whereIs, type ListState } from "../src/list.ts"
import type { ListBody as Body, Part as Listed } from "../src/types.ts"

const sha = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16)
type Part = Pick<Listed, "id" | "after" | "minutes" | "from">
type State = { n: number; at: number; heads: string[]; nonces: Set<string>; lists: Record<string, ListState> }
type Entry = { n: number; at: number; who: string; nonce: string; hash: string; body: Body }
const empty = (): State => ({ n: 0, at: 0, heads: ["0"], nonces: new Set(), lists: {} })
const settled = (l: ListState, p: string) => whereIs(l, p, 0) === "settled"
const signedBy = (b: Body): "person" | "pact" => (/^(list\.made|help\.|part\.used)/.test(b.kind) ? "person" : "pact")
/** A part keeps its number when it is asked for again under a new id. */
const first = (id: string) => id.split("x")[0]!
const full = (p: Part): Listed => ({ ...p, title: "t", ask: "a" })

/** What the record says to this: its own two rules, and then the list's. */
function ruled(s: State, who: string, nonce: string, b: Body, at: number): string | null {
  if (s.nonces.has(nonce)) return "written before"
  if (at < s.at) return "earlier"
  return acceptsList(s.lists, who, signedBy(b), b, at)
}
function take(s: State, e: Entry) {
  s.n = e.n; s.at = e.at; s.heads[e.n] = e.hash; s.nonces.add(e.nonce)
  applyList(s.lists, e.who, { at: e.at, hash: e.hash, event: { body: e.body } } as never)
}
const rng = (a: number) => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
const QUIET = 300, LOOK = 600
const truth = (p: Part, got: string[]) => sha(p.id + "|" + got.join("|"))
type Out = { who: string; nonce: string; body: Body }
class Mac {
  up = true; s: State; log: Entry[] = []; out: Out[] = []; results = new Map<string, string>(); words = new Map<string, string[]>(); doing?: { part: string; taken: string; until: number }
  asked = new Map<string, number>(); looks = new Map<string, number>(); seenUp = new Map<string, number>(); contents = new Map<string, string>()
  name: string; kind: { lies: number; slow: number; twice: number; gives: number }
  constructor(name: string, kind: { lies: number; slow: number; twice: number; gives: number }) { this.name = name; this.kind = kind; this.s = empty() }
}
type Run = { helpers: number; parts: number; faults: number; lies: boolean; keeper: "asker" | "other"; dies?: boolean }
function run(seed: number, o: Run, accepts: typeof ruled = ruled) {
  const r = rng(seed), pick = (n: number) => Math.floor(r() * n), names = ["A", ..."BCDEFGH".slice(0, o.helpers + (o.keeper === "other" ? 1 : 0))]
  let keeper = o.keeper === "asker" ? "A" : names.at(-1)!
  const parts: Part[] = Array.from({ length: o.parts }, (_, i) => ({ id: `p${i}`, after: [...Array(i).keys()].filter(() => r() < 0.25).slice(0, 3).map(j => `p${j}`), minutes: 30, ...(r() < 0.1 && { from: 600 + pick(3000) }) }))
  const want = new Map<string, string>(); for (const p of parts) want.set(p.id, truth(p, p.after.map(a => want.get(a)!)))
  const expected = parts.map(p => want.get(p.id)).join("\n")
  const macs = new Map(names.map(n => [n, new Mac(n, { lies: o.lies && n !== "A" && r() < 0.3 ? 0.7 : 0, slow: r() < 0.2 ? 4 : 1, twice: r() < 0.3 ? 0.5 : 0, gives: r() < 0.2 ? 0.2 : 0 })]))
  const A = macs.get("A")!, stats = { stale: 0, races: 0, redone: 0, wrong: 0, entries: 0, bad: "" , moved: 0 }
  let over = false, now = 0, id = 0, final: string | undefined, dead = "", room = 1, L = "L"
  const q: { at: number; k: number; f(): void }[] = []
  const later = (ms: number, f: () => void) => { q.push({ at: now + ms, k: ++id, f }) }
  const lag = () => 0.01 + r() * (r() < 0.05 ? 30 : 0.3)
  const to = (a: Mac, b: Mac, f: () => void) => { if (a.up && b.up) later(lag(), () => { if (b.up) f() }) } // lost if either sleeps
  const say = (m: Mac, body: Body) => { const e = { who: m.name, nonce: `${m.name}${++id}`, body }; m.out.push(e); push(m); if (r() < m.kind.twice) { m.out.push({ ...e }); push(m); m.out.push({ ...e, nonce: `${m.name}${++id}` }); push(m) } }
  const push = (m: Mac) => { const k = macs.get(keeper)!; for (const e of m.out) k === m ? order(k, e) : to(m, k, () => order(k, e)); if (k === m) m.out = [] }
  function order(k: Mac, e: Out) {
    if (k.name !== keeper || !k.up) return
    const why = accepts(k.s, e.who, e.nonce, e.body, now)
    if (why) { if (why === "That taking is over.") stats.stale++; if (why === "That part isn't open.") stats.races++; if (e.who !== k.name) to(k, macs.get(e.who)!, () => { const m = macs.get(e.who)!; m.out = m.out.filter(x => x.nonce !== e.nonce); step(m) }); return }
    put(k, { n: k.s.n + 1, at: now, who: e.who, nonce: e.nonce, hash: sha(`${room}${k.s.heads[k.s.n]}${now}${JSON.stringify(e)}`), body: e.body })
    for (const m of macs.values()) if (m !== k) sync(k, m)
  }
  const sync = (from: Mac, m: Mac) => to(from, m, () => { for (const e of from.log.slice(m.s.n)) { if (e.n !== m.s.n + 1) break; put(m, e) } })
  function put(m: Mac, e: Entry) { const why = accepts(m.s, e.who, e.nonce, e.body, e.at); if (why) stats.bad ||= `a Mac refused what the keeper took: ${why}`; m.log.push(e); take(m.s, e); m.out = m.out.filter(x => x.nonce !== e.nonce); later(0, () => m.up && step(m)) }
  const waitsFor = (m: Mac, f: (b: Body) => boolean) => m.out.some(e => f(e.body))
  function step(m: Mac) {
    const l = m.s.lists[L]; if (!l || l.ended || !m.up || m.name === dead) return
    // ---- helping
    if (m.name !== "A" && !l.helpers.includes(m.name) && !waitsFor(m, b => b.kind === "help.offered") && !(o.keeper === "other" && m.name === names.at(-1))) return say(m, { kind: "help.offered", list: L })
    if (m.doing && l.parts[m.doing.part]?.taken?.hash !== m.doing.taken) delete m.doing
    const mine = l.order.find(p => l.parts[p]!.taken?.by === m.name)
    if (mine && !m.doing && !waitsFor(m, b => b.kind === "part.done" && b.part === mine)) begin(m, mine)
    const inputs = A.up && macs.get(keeper)!.up
    if (!mine && !m.doing && inputs && !waitsFor(m, b => b.kind === "part.taken")) {
      const open = l.order.filter(p => whereIs(l, p, now) === "open" && mayDo(l, p, m.name)), p = open.find(x => m.results.has(x)) ?? open[0]
      if (p) say(m, { kind: "part.taken", list: L, part: p })
    }
    // ---- a Mac that makes things up also says that they are right
    for (const p of l.order) { const x = l.parts[p]!
      if (m.kind.lies && x.done?.by === m.name && !settled(l, p) && !m.looks.has(x.done.hash)) { m.looks.set(x.done.hash, now); say(m, { kind: "part.checked", list: L, part: p, done: x.done.hash, how: "read", why: "w", found: "right" }) } }
    // ---- looking at others' parts
    for (const p of l.order) { const x = l.parts[p]!; if (!x.done || settled(l, p) || x.done.by === m.name) continue
      const who = checkers(l, p), turn = Math.floor((now - x.done.at) / LOOK), due = who.slice(0, turn + 1).includes(m.name)
      if (!due || m.looks.has(x.done.hash) || waitsFor(m, b => b.kind === "part.checked" && b.part === p)) continue
      m.looks.set(x.done.hash, now); const d = x.done
      const look = () => { const got = A.contents.get(d.result); if (!A.up || !m.up || got === undefined) { later(60, () => { m.looks.delete(d.hash); step(m) }); return }
        later(5 + r() * 60, () => { if (!m.up) { m.looks.delete(d.hash); return } const now2 = m.s.lists[L]?.parts[p]; if (now2?.done?.hash === d.hash && !settled(m.s.lists[L]!, p)) say(m, { kind: "part.checked", list: L, part: p, done: d.hash, how: "read", why: "w", found: got === want.get(first(p)) ? "right" : "wrong" }) }) }
      look() }
    if (m !== A) return
    // ---- the asker's Mac
    for (const p of l.order) { const x = l.parts[p]!; if (x.taken && x.taken.by !== "A") { const h = macs.get(x.taken.by)!; if (h.up) A.seenUp.set(h.name, now)
        const quiet = !h.up && now - (A.seenUp.get(h.name) ?? x.taken.at) >= QUIET, late = now - x.taken.at >= x.part.minutes * 60 + QUIET
        if ((quiet || late) && !waitsFor(A, b => b.kind === "part.back" && b.part === p)) { stats.redone++; say(A, { kind: "part.back", list: L, part: p, taken: x.taken.hash, why: quiet ? "quiet" : "late" }) } }
      // nobody else is left to look at what the asker did itself, or to do it again
      if (x.done && !settled(l, p) && x.done.by === "A" && !checkers(l, p).length && !waitsFor(A, b => b.kind === "part.used")) say(A, { kind: "part.used", list: L, part: p, done: x.done.hash })
      if (x.done && !A.contents.has(x.done.result)) { const h = macs.get(x.done.by)!, d = x.done; to(A, h, () => { const v = h.results.get(p); if (v !== undefined && sha(v) === d.result) to(h, A, () => { A.contents.set(d.result, v) }) }) } }
    if (l.order.every(p => settled(l, p) && A.contents.has(l.parts[p]!.done!.result)) && !waitsFor(A, b => b.kind === "list.ended")) {
      final = parts.map(p => { const id = l.order.find(x => first(x) === p.id); return id ? A.contents.get(l.parts[id]!.done!.result) : kept.get(p.id) }).join("\n")
      say(A, { kind: "list.ended", list: L, outcome: "done", from: l.order.map(p => l.parts[p]!.done!.hash), result: "r" }) }
    // nobody may take it any more: the asker asks for it again, which is a new part, and so is whatever waits for it
    const stuck = l.order.filter(p => whereIs(l, p, now) === "open" && !["A", ...l.helpers].some(who => mayDo(l, p, who)))
    if (stuck.length && !waitsFor(A, b => b.kind === "list.made")) {
      const renamed = new Map(stuck.map(p => [p, `${p}x${l.v}`]))
      const again = l.order.map(p => { const old = l.parts[p]!.part; if (old.after.some(a => renamed.has(a))) renamed.set(p, `${first(p)}x${l.v}`)
        return { ...old, id: renamed.get(p) ?? p, after: old.after.map(a => renamed.get(a) ?? a) } })
      say(A, { kind: "list.made", list: L, v: l.v + 1, parts: again })
    }
  }
  const kept = new Map<string, string>()
  function begin(m: Mac, p: string) {
    const l = m.s.lists[L]!, x = l.parts[p]!, taken = x.taken!.hash
    const deliver = (v: string) => { m.results.set(p, v); const d = sha(v); if (m === A) A.contents.set(d, v); else to(m, A, () => { A.contents.set(d, v) }); say(m, { kind: "part.done", list: L, part: p, taken, result: d, ai: "other" }) }
    if (m.results.has(p)) return deliver(m.results.get(p)!)
    if (!A.up && m !== A) return void later(60, () => m.up && step(m)) // its words come from the asker's Mac
    const got = x.part.after.map(a => A.s.lists[L]?.parts[a] ? A.contents.get(A.s.lists[L]!.parts[a]!.done?.result ?? "") : kept.get(first(a)))
    if (got.some(g => g === undefined)) return void later(30, () => m.up && step(m))
    const before = parts.find(y => y.id === first(p))!.after.map(a => { const id = A.s.lists[L]?.order.find(x => first(x) === a); return kept.get(a) ?? A.contents.get(A.s.lists[L]!.parts[id!]!.done!.result)! })
    m.doing = { part: p, taken, until: now + (30 + r() * 900) * m.kind.slow }; const mark = m.doing
    if (r() < m.kind.gives) return void later(20, () => { if (m.up && m.doing === mark) { delete m.doing; say(m, { kind: "part.back", list: L, part: p, taken, why: "back" }) } })
    later(mark.until - now, () => { if (m.doing !== mark || !m.up) return; delete m.doing; const lie = r() < m.kind.lies; if (lie) stats.wrong++; deliver(lie ? "made up " + id : truth(parts.find(y => y.id === first(p))!, before)) })
  }
  // ---- faults: sleep, or a crash that forgets what it was doing
  const wake = (m: Mac) => { if (m.name === dead) return; m.up = true; const k = macs.get(keeper)!; if (k !== m) { sync(k, m); push(m) } else { for (const x of macs.values()) if (x !== m) { sync(m, x); later(0.5, () => x.up && push(x)) } push(m) } m.looks.clear(); later(1, () => step(m)); for (const x of macs.values()) later(1, () => step(x)) }
  for (let i = 0; i < o.faults; i++) later(r() * 6000, () => { const m = macs.get(names[pick(names.length)]!)!; if (!m.up) return; m.up = false; if (r() < 0.5) delete m.doing; else if (m.doing) { delete m.doing } later(r() < 0.3 ? 2 : r() * 2400, () => wake(m)) })
  if (o.dies) later(r() * 3000, () => { // the Mac that keeps the order goes for good. After a minute the others go on in a new room
    dead = keeper; macs.get(dead)!.up = false; names.splice(names.indexOf(dead), 1)
    const goOn = () => { if (!A.up) return void later(60, goOn); if (A.s.lists[L]?.ended) return; stats.moved++; room++; const old = A.s.lists[L]
      if (old) for (const p of old.order) if (settled(old, p) && A.contents.has(old.parts[p]!.done!.result)) kept.set(first(p), A.contents.get(old.parts[p]!.done!.result)!)
      keeper = names[pick(names.length)]!; L = "L" + room
      for (const n of names) { const m = macs.get(n)!; m.s = empty(); m.log = []; m.out = []; delete m.doing; m.looks.clear() }
      const rest = parts.filter(p => !kept.has(p.id)); if (!rest.length) { final = parts.map(p => kept.get(p.id)).join("\n"); over = true; return } say(A, { kind: "list.made", list: L, v: 1, parts: rest.map(p => full({ ...p, after: p.after.filter(a => !kept.has(a)) })) }) }
    later(60, goOn) })
  say(A, { kind: "list.made", list: L, v: 1, parts: parts.map(full) })
  const tick = () => { for (const m of macs.values()) if (m.up) { if (m.name !== keeper && macs.get(keeper)!.up) { const k = macs.get(keeper)!; if (k.s.n > m.s.n) sync(k, m); if (m.out.length) push(m) } step(m) } if (now < 4e5 && !A.s.lists[L]?.ended) later(30, tick) }
  later(30, tick)
  while (q.length) { let b = 0; for (let i = 1; i < q.length; i++) if (q[i]!.at < q[b]!.at || (q[i]!.at === q[b]!.at && q[i]!.k < q[b]!.k)) b = i; const e = q.splice(b, 1)[0]!; now = Math.max(now, e.at); e.f(); if (over || A.s.lists[L]?.ended) break }
  const l = over ? undefined : A.s.lists[L]!, used = new Map<string, number>(); for (const e of A.log) if (e.body.kind === "part.done") used.set(e.body.part, (used.get(e.body.part) ?? 0) + 1)
  // two at one part at the same time, and nothing lost, read from the record alone
  const holds = new Map<string, string>()
  for (const e of A.log) {
    const b = e.body
    if (b.kind === "part.taken") { if (holds.has(b.part)) stats.bad ||= "two at one part"; holds.set(b.part, e.who) }
    if (b.kind === "part.done" && holds.get(b.part) !== e.who) stats.bad ||= "done by someone who no longer had it"
    if (b.kind === "part.done" || b.kind === "part.back") holds.delete(b.part)
    if (b.kind === "part.checked" && A.log.some(d => d.hash === b.done && d.who === e.who)) stats.bad ||= "checked their own"
  }
  const lost = l ? parts.filter(p => !kept.has(p.id) && !l.order.some(id => first(id) === p.id && l.parts[id]!.done)).length : 0
  return { ...stats, ended: over ? "done" : l?.ended, same: final === expected, lost }
}

const seed = 20261224
/** So many made-up jobs from the seed, and what went wrong in them. */
function many(runs: number, accepts: typeof ruled = ruled, enough = runs) {
  const sum = { runs: 0, ended: 0, differ: 0, lost: 0, two: 0, bad: 0, stale: 0, races: 0, redone: 0, wrong: 0, moved: 0 }
  for (let i = 0; i < runs && sum.bad + sum.differ + (sum.runs - sum.ended) < enough; i++) {
    const r = rng((seed + i) ^ 0x5bd1)
    const o: Run = { helpers: 1 + Math.floor(r() * 5), parts: 1 + Math.floor(r() * 12), faults: Math.floor(r() * 12), lies: r() < 0.5, keeper: r() < 0.5 ? "asker" : "other" }
    o.dies = o.keeper === "other" && r() < 0.4
    sum.runs++
    try {
      const x = run(seed + i, o, accepts)
      if (x.ended === "done") { sum.ended++; if (!x.same) sum.differ++; sum.lost += x.lost }
      if (x.bad === "two at one part") sum.two++
      if (x.bad) sum.bad++
      for (const k of ["stale", "races", "redone", "wrong", "moved"] as const) sum[k] += x[k]
    } catch {
      sum.bad++ // a rule that is gone can leave the record in a shape that nothing can read
    }
  }
  return sum
}

test("5,000 jobs among Macs that sleep, crash, answer late, twice and wrong all end with the same result", () => {
  const before = performance.now()
  const sum = many(5000)
  console.log("seed", seed, JSON.stringify(sum), Math.round(performance.now() - before), "ms")
  assert.deepEqual([sum.ended, sum.differ, sum.lost, sum.two, sum.bad], [5000, 0, 0, 0, 0], `seed ${seed}`)
  // the faults really happened
  for (const k of ["stale", "races", "redone", "wrong", "moved"] as const) assert.ok(sum[k] > 100, k)
  assert.ok(performance.now() - before < 30_000)
})

for (const [rule, without] of [
  ["a part is taken only when it is open", ["That part isn't open."]],
  ["a hand-in names the taking that holds", ["That taking is over.", "Someone else has it."]],
  ["nobody checks their own", ["Nobody checks their own."]],
] as const) {
  test(`without the rule that ${rule}, the jobs show it`, () => {
    const loose: typeof ruled = (s, who, nonce, b, at) => {
      const why = ruled(s, who, nonce, b, at)
      return why !== null && (without as readonly string[]).includes(why) ? null : why
    }
    const sum = many(1000, loose, 1)
    console.log(rule, JSON.stringify(sum))
    assert.ok(sum.bad + sum.differ + (sum.runs - sum.ended) > 0)
  })
}
