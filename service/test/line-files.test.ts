import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { askForFile, readFilePiece } from "../../sealed/src/files.ts"
import { openFiles } from "../src/files.ts"
import { openLine } from "../src/line.ts"
import { everything } from "../src/reach.ts"
import { openViews } from "../src/views.ts"

test("a new line gives a file only once it was told of what shows it, also when nothing there changed", t => {
  const home = mkdtempSync(join(tmpdir(), "pact-line-files-"))
  const views = openViews(), files = openFiles(), server = createServer()
  const line = openLine({ server, views, files, commands: {}, door: { code: () => "", enter: () => ({ key: "k" }) } })
  t.after(() => { line.close(); views.close(); rmSync(home, { recursive: true, force: true }) })
  const path = join(home, "film.mp4")
  writeFileSync(path, "film")
  const url = files.address(path)
  views.provide("me", () => ({ picture: url }) as never)
  const got: (number | undefined)[] = [], said: string[] = []
  const wire = { behind: false, send: (text: string) => said.push(text), file: (data: Uint8Array) => got.push(readFilePiece(data).total), close() {}, enter: () => ({ key: "k" }), onmessage(_: string) {}, onfile(_: Uint8Array) {}, ondrain() {}, onclose() {} }
  line.serve(wire as never, everything)
  wire.onmessage(JSON.stringify({ hello: {} }))
  wire.onfile(askForFile(1, url, 0))
  wire.onmessage(JSON.stringify({ watch: { me: 1 } }))
  wire.onfile(askForFile(2, url, 0))
  wire.onclose()
  assert.deepEqual(got, [undefined, 4])
})
