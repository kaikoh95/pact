import assert from "node:assert/strict"
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { openPieces } from "../src/pieces.ts"
import { cutOff, FILM, inside, remake } from "./films.ts"

const folder = (t: TestContext) => {
  const home = mkdtempSync(join(tmpdir(), "pact-pieces-"))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  return home
}

async function open(t: TestContext, file: string) {
  const film = await openPieces(file)
  t.after(() => film.close())
  return film
}

const near = (a: number, b: number, by = 0.05) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`)

test("a film is cut at its fresh pictures, and each piece plays by itself with its sound", async t => {
  const film = await open(t, FILM)
  near(film.seconds, 40, 0.1)
  assert.equal(film.keys.length, 20)
  film.keys.forEach((at, i) => near(at, i * 2))
  assert.match(film.type, /^video\/mp4; codecs="avc1\.[0-9a-f]{6},mp4a\.40\.2"$/)
  const piece = await inside(await film.piece(7))
  assert.equal(piece.pictures.length, 20)
  near(piece.pictures[0]!, 14)
  near(piece.sounds[0]!, 14, 0.1)
  near(piece.sounds.at(-1)!, 16, 0.15)
  near((await inside(await film.piece(19))).pictures.at(-1)!, 39.9)
})

test("the first piece holds the sound from the very start", async t => {
  const film = await open(t, FILM)
  const piece = await inside(await film.piece(0))
  assert.ok(piece.sounds.length > 20)
  near(piece.sounds[0]!, 0, 0.1)
})

test("sound that starts after the pictures is in the first piece too", async t => {
  const film = await open(t, await remake(join(folder(t), "late.mp4"), { soundFrom: 0.5, fragments: true }))
  const { sounds } = await inside(await film.piece(0))
  near(sounds[0]!, 0, 0.01) // held over from the first bit there is
  near(sounds[1]!, 0.5, 0.1) // and the sound itself is where it was
})

// A browser refuses a piece that has no place for sound where the others have one.
test("a piece where there is no sound still has its place for it, filled so that nothing waits", async t => {
  const film = await open(t, await remake(join(folder(t), "short.mp4"), { soundUntil: 7 }))
  for (const i of [6, 19]) {
    const piece = await inside(await film.piece(i))
    assert.ok(piece.sounds.length > 0, `piece ${i}`)
    near(piece.pictures[0]!, i * 2)
    near(piece.sounds[0]!, i * 2, 0.1)
  }
})

test("a piece's first picture can be shown by itself", async t => {
  const film = await open(t, FILM)
  const picture = await film.first(3)
  const kinds: number[] = []
  for (let i = 0; i + 4 < picture.length; i++) if (!picture[i] && !picture[i + 1] && !picture[i + 2] && picture[i + 3] === 1) kinds.push(picture[i + 4]! & 31)
  assert.deepEqual(kinds, [7, 8, 5]) // the two that say how to read it, then a whole picture
})

test("a film in fragments, one without sound and one of a second work the same", async t => {
  const home = folder(t)
  const fragments = await open(t, await remake(join(home, "f.mp4"), { fragments: true }))
  assert.equal(fragments.keys.length, 20)
  assert.equal((await inside(await fragments.piece(5))).pictures.length, 20)
  const silent = await open(t, await remake(join(home, "s.mp4"), { sound: false }))
  assert.match(silent.type, /^video\/mp4; codecs="avc1\.[0-9a-f]{6}"$/)
  assert.deepEqual((await inside(await silent.piece(1))).sounds, [])
  const short = await open(t, await remake(join(home, "1.mp4"), { seconds: 1 }))
  assert.deepEqual(short.keys, [0])
  near(short.seconds, 1, 0.1)
  assert.equal((await inside(await short.piece(0))).pictures.length, 10)
})

test("a film cut off in the middle gives what is there", async t => {
  const film = await open(t, await cutOff(join(folder(t), "cut.mp4")))
  assert.ok(film.keys.length >= 8 && film.keys.length < 20, String(film.keys.length))
  for (const i of [0, film.keys.length - 1]) assert.ok((await inside(await film.piece(i))).pictures.length > 0, String(i))
})

test("what isn't a film is refused", async t => {
  const home = folder(t)
  writeFileSync(join(home, "words.mp4"), "not a film at all")
  writeFileSync(join(home, "empty.mp4"), "")
  await assert.rejects(openPieces(join(home, "words.mp4")))
  await assert.rejects(openPieces(join(home, "empty.mp4")))
  await assert.rejects(openPieces(join(home, "none.mp4")))
})

const TRIAL = "/private/tmp/claude-501/s/854751012704/scratchpad/portal-trial/out/recording.mp4"
test("piece 200 of the trial's ten minutes", { skip: existsSync(TRIAL) ? false : "the trial's film is gone" }, async t => {
  const film = await open(t, TRIAL)
  near(film.keys[200]!, 393.9)
  const piece = await inside(await film.piece(200))
  assert.equal(piece.pictures.length, 20)
  near(piece.pictures[0]!, 393.9)
  assert.ok(piece.sounds.length > 80)
})
