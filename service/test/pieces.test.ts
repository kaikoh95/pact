import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test, type TestContext } from "node:test"
import { smallOf } from "../src/files.ts"
import { openPieces } from "../src/pieces.ts"
import { fitTogether, joinFilms, mayBegin, openRecordings, type Readiness } from "../src/recordings.ts"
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
  near(sounds[0]!, 0, 0.01)
  near(sounds[1]!, 0.5, 0.1)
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
  assert.deepEqual(kinds, [7, 8, 5])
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

test("a stretch of a job's work is recorded when nothing stands in the way", () => {
  const ready: Readiness = { closing: false, awake: true, here: true, running: false, acting: true, window: true, record: undefined, setting: true }
  const rows: [Partial<Readiness>, boolean, string][] = [
    [{}, true, "the setting is on and the job was told nothing else"],
    [{ setting: false }, false, "the setting is off"],
    [{ setting: false, record: true }, true, "this job was told to be recorded"],
    [{ record: false }, false, "this job was told not to be"],
    [{ running: true }, false, "a stretch is one file: none begins while one runs"],
    [{ acting: false }, false, "another job has the desktop, this one sleeps, or the person uses the Mac"],
    [{ window: false }, false, "the job has opened nothing yet"],
    [{ awake: false }, false, "the Mac sleeps or is locked"],
    [{ here: false }, false, "the hands are away"],
    [{ closing: true }, false, "Pact is closing"],
  ]
  for (const [change, begins, why] of rows) assert.equal(mayBegin({ ...ready, ...change }), begins, why)
})

test("films go into one file only when they were made the same way", () => {
  const video = { codec: "avc1.640028", shape: "1280x800", description: "01" }, audio = { codec: "mp4a.40.2", shape: "2x48000", description: "02" }
  const rows: [Parameters<typeof fitTogether>[0], boolean, string][] = [
    [[{ video, audio }, { video, audio }], true, "the same pictures and sound"],
    [[{ video }, { video }], true, "no sound in any"],
    [[{ video, audio }, { video }], true, "sound in some: where there is none, none is heard"],
    [[{ video }, { video: { ...video, shape: "1440x900" } }], false, "another size"],
    [[{ video }, { video: { ...video, description: "03" } }], false, "pictures packed another way"],
    [[{ video, audio }, { video, audio: { ...audio, shape: "1x48000" } }], false, "another sound"],
    [[], false, "none at all"],
  ]
  for (const [films, fits, why] of rows) assert.equal(fitTogether(films), fits, why)
})

test("a job's films are joined into one, each after the one before, with nothing made anew", async t => {
  const home = folder(t), to = join(home, "one.mp4")
  const short = await remake(join(home, "short.mp4"), { seconds: 10 })
  assert.equal(await joinFilms([FILM, short], to), true)
  const [whole, first, second] = await Promise.all([to, FILM, short].map(async file => inside(readFileSync(file))))
  assert.equal(whole!.pictures.length, first!.pictures.length + second!.pictures.length)
  near(whole!.pictures[first!.pictures.length]!, 40, 0.15)
  near(whole!.pictures.at(-1)!, 49.9, 0.15)
  assert.ok(whole!.sounds.length >= first!.sounds.length + second!.sounds.length - 2)
  assert.ok(whole!.pictures.every((at, i, all) => i === 0 || at > all[i - 1]!), "in order")
  const film = await open(t, to)
  near(film.seconds, 50, 0.2)
  assert.equal(film.keys.length, 25, "and every fresh picture is still one")
})

test("a recording is given whole or as its smaller copy, with a stamp that tells one from the other", async t => {
  const home = folder(t), parts = ["one.mp4", "two.mp4"].map(name => join(home, name))
  for (const file of parts) writeFileSync(file, readFileSync(FILM))
  const kept: Record<string, unknown[]> = { one: [parts[0]], two: parts, running: [] }
  const off = () => () => {}, any = new Proxy({}, { get: () => off }) as never
  const store = { get: (kind: string, id: string) => (kind === "job" ? { recordings: kept[id]!.map(file => ({ file, from: 0, started: 0, seconds: 40, bytes: 1 })) } : undefined), list: () => [], onChange: off } as never
  const films = openRecordings({ folder: home, joined: join(home, "joined"), private: store, record: any, hands: any, jobs: any, now: () => 0, address: file => file })
  t.after(() => films.close())
  const give = (job: string, small?: true) => films.handlers.joinFilm({ job, ...(small && { small }) })
  const full = await give("one")
  assert.equal(full.url, parts[0])
  await assert.rejects(give("one", true), /no smaller copy/)
  await assert.rejects(give("running"), /no recording/)
  await remake(smallOf(parts[0]!), { seconds: 10 })
  await assert.rejects(give("two", true), /no smaller copy/, "one part of two has none")
  await remake(smallOf(parts[1]!), { seconds: 10 })
  const small = await give("one", true)
  assert.equal(small.url, smallOf(parts[0]!))
  assert.notEqual(small.stamp, full.stamp)
  const joined = await give("two", true)
  near((await open(t, joined.url!)).seconds, 20, 0.2)
  assert.deepEqual(await give("two", true), joined, "asked again it is the same file")
})
