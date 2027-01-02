import assert from "node:assert/strict"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { managesAt } from "../../sealed/src/passport.ts"
import { openAccount } from "../src/account.ts"

test("signing out ends the account on this Mac and no pairing", async t => {
  const home = mkdtempSync(join(tmpdir(), "pact-account-")), ended: string[] = [], file = join(home, "account.json")
  writeFileSync(file, JSON.stringify({ id: "me", name: "Ana", tokens: { access: "a", refresh: "r", until: 1e15 } }))
  const list = [{ id: "phone", by: "account" }, { id: "laptop" }] as never
  const account = openAccount({
    home, at: "http://127.0.0.1:1", now: () => 0, later: () => () => {}, mac: () => "Mac", changed() {}, added() {}, about: () => ({}) as never,
    portal: { proof: () => ({ meet: "m", line: "l", authorization: "x" }), admit: async () => undefined, list: () => list, end: id => { ended.push(id) } },
  })
  t.after(() => { account.close(); rmSync(home, { recursive: true, force: true }) })
  assert.equal(account.seen()?.name, "Ana")
  await account.ask({ out: true }, true)
  assert.deepEqual([account.id(), existsSync(file), ended], [undefined, false, []])
})

test("the page to manage the account is whatever the portal names, and only a plain https address", () => {
  assert.equal(managesAt({ manage: "https://example.com/account" }), "https://example.com/account")
  for (const manage of ["http://example.com/account", "javascript:alert(1)", "https://a.example/?x=1", "", undefined]) assert.equal(managesAt({ manage }), undefined)
})
