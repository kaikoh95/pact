// What `node service/src/portal.ts --try` does: a meeting point and a portal on this Mac only, with keys that are thrown away
// afterwards, and one small page for a browser to pair with. It says yes to whoever scans, so it is for trying and nothing else.
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import { build } from "vite"
import { openPortal } from "../../service/src/portal.ts"
import { say } from "../../sealed/src/seal.ts"
import { startLocal } from "./local.ts"

export async function run() {
  const folder = mkdtempSync(join(tmpdir(), "pact-try-"))
  await build({ configFile: false, logLevel: "silent", root: fileURLToPath(new URL("try", import.meta.url)), build: { outDir: join(folder, "page"), target: "es2023" } })
  const local = await startLocal({ assets: join(folder, "page") })
  const portal = openPortal({ home: folder, at: local.at, now: Date.now })

  portal.onLine((_, line) => {
    line.onmessage = (_, data) => line.send(0, `The Mac heard: ${say(data)}`)
  })
  const stop = async () => {
    portal.close()
    await local.stop()
    local.remove()
    rmSync(folder, { recursive: true, force: true })
    process.exit(0)
  }
  process.on("SIGINT", () => void stop())
  process.on("SIGTERM", () => void stop())
  process.on("SIGUSR2", () => { for (const browser of portal.list()) portal.end(browser.id) })

  await new Promise<void>(done => {
    const off = portal.onChange(() => { if (portal.reached()) { off(); done() } })
  })
  const { code } = await portal.code({ what: "mine" })
  portal.onChange(() => {
    for (const asked of portal.asks()) {
      console.log(`The Mac shows: ${asked.words.join(" ")}`)
      portal.answer(asked.id, true)
      console.log("This try says yes by itself.")
    }
  })
  console.log(`Open ${local.at}/#pair=${code}\nIt works once, for two minutes. Ctrl-C ends the try.`)
}
