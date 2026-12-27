import assert from "node:assert/strict"
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"
import type { News } from "../src/brains/brain.ts"
import { claude } from "../src/brains/claude.ts"

// stands in for Claude Code: it ends its look, and says what it used only a moment later, as the real one does
const PROGRAM = `#!${process.execPath}
const { url } = JSON.parse(process.argv[process.argv.indexOf("--mcp-config") + 1]).mcpServers.pact
process.stdin.once("data", async () => {
  await fetch(url, { method: "POST", headers: { authorization: "Bearer " + process.env.PACT_TOKEN }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "look_done", arguments: { found: "nothing new" } } }) }).then(got => got.text())
  setTimeout(() => console.log(JSON.stringify({ type: "result", usage: { input_tokens: 100, output_tokens: 5 }, result: "" })), 200)
})
`

test("what an AI used is still heard when its look is over and it is told to stop", async t => {
  const home = mkdtempSync(join(tmpdir(), "pact-tokens-")), file = join(home, "claude")
  t.after(() => rmSync(home, { recursive: true, force: true }))
  writeFileSync(file, PROGRAM)
  chmodSync(file, 0o700)
  let stopped!: Promise<void>
  const heard: News[] = []
  const run = claude({ home, file }).run({
    job: "j", brief: "Look.", wish: "Look", news: news => void heard.push(news),
    use: async () => { stopped = run.stop(); return { words: "Written down.", ended: true } },
  })
  while (!stopped) await new Promise(done => setTimeout(done, 10))
  await stopped
  assert.deepEqual(heard.filter(one => one.is === "used"), [{ is: "used", in: 100, out: 5, cached: 0 }])
})
