// The tests' own meeting point.
import assert from "node:assert/strict"
import { execFileSync, spawn } from "node:child_process"
import { test } from "node:test"
import { setTimeout as sleep } from "node:timers/promises"
import { fileURLToPath } from "node:url"

const running = (folder: string) => execFileSync("/bin/ps", ["-axo", "command"], { encoding: "utf8", maxBuffer: 1 << 26 }).split("\n").filter(line => line.includes(folder)).length

test("it ends with its test, however that ends", { timeout: 60_000 }, async () => {
  const script = `
    const { startLocal } = await import(${JSON.stringify(fileURLToPath(new URL("local.ts", import.meta.url)))})
    console.log((await startLocal()).folder)`
  const one = spawn(process.execPath, ["--input-type=module", "-e", script], { stdio: ["ignore", "pipe", "inherit"] })
  const folder = await new Promise<string>(done => one.stdout.once("data", data => done(String(data).trim())))
  assert.ok(running(folder) > 0)
  one.kill("SIGKILL")
  for (let tries = 0; tries < 50 && running(folder); tries++) await sleep(100)
  assert.equal(running(folder), 0)
})
