import assert from "node:assert/strict"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { openFiles } from "../src/files.ts"

async function serving(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "pact-files-"))
  const files = openFiles()
  const server = createServer((request, response) => {
    if (!files.serve(request, response)) response.writeHead(418).end()
  })
  await new Promise<void>(done => server.listen(0, "127.0.0.1", done))
  t.after(() => { server.closeAllConnections(); server.close(); rmSync(dir, { recursive: true, force: true }) })
  const at = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  const file = (name: string, contents: string) => { const path = join(dir, name); writeFileSync(path, contents); return path }
  return { files, at, file }
}

test("a file has an address nobody can guess, the same one each time", async t => {
  const { files, at, file } = await serving(t)
  const path = file("shot.jpg", "picture")
  const address = files.address(path)
  assert.match(address, /^\/file\/[A-Za-z0-9_-]{43}$/)
  assert.equal(files.address(path), address)
  assert.notEqual(files.address(file("other.jpg", "x")), address)
  const got = await fetch(at + address)
  assert.equal(got.status, 200)
  assert.equal(got.headers.get("content-type"), "image/jpeg")
  assert.equal(got.headers.get("accept-ranges"), "bytes")
  assert.equal(await got.text(), "picture")
})

test("only addresses it gave are served", async t => {
  const { at } = await serving(t)
  for (const path of ["/file/" + "a".repeat(43), "/file/..%2f..%2fetc%2fpasswd", "/file/"]) assert.equal((await fetch(at + path)).status, 404)
  assert.equal((await fetch(at + "/other")).status, 418)
})

test("a recording answers range requests", async t => {
  const { files, at, file } = await serving(t)
  const address = at + files.address(file("job.mp4", "0123456789"))
  const part = async (range: string) => {
    const got = await fetch(address, { headers: { range } })
    return [got.status, got.headers.get("content-range"), await got.text()]
  }
  assert.deepEqual(await part("bytes=2-5"), [206, "bytes 2-5/10", "2345"])
  assert.deepEqual(await part("bytes=7-"), [206, "bytes 7-9/10", "789"])
  assert.deepEqual(await part("bytes=-3"), [206, "bytes 7-9/10", "789"])
  assert.deepEqual(await part("bytes=5-500"), [206, "bytes 5-9/10", "56789"])
  assert.deepEqual(await part("bytes=10-"), [416, "bytes */10", ""])
  assert.deepEqual(await part("bytes=6-2"), [416, "bytes */10", ""])
  assert.deepEqual(await part("nonsense"), [200, null, "0123456789"])
})

test("a file that is gone is not found, and only reading is allowed", async t => {
  const { files, at, file } = await serving(t)
  const path = file("gone.png", "x")
  const address = at + files.address(path)
  assert.equal((await fetch(address, { method: "POST" })).status, 405)
  const head = await fetch(address, { method: "HEAD" })
  assert.equal(head.headers.get("content-length"), "1")
  rmSync(path)
  assert.equal((await fetch(address)).status, 404)
})
