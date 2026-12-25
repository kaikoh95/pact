// What an update does to the Mac (update.ts decides, this file only carries it out): the download into a folder of
// Pact's own, the look at what came before anything changes, and the start of the installer apart from Pact.
// Nothing here changes the Pact in the Applications folder: only mac/install.sh does, once Pact has closed for it.
import { execFile, spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import { chmodSync, copyFileSync, createWriteStream, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, statSync } from "node:fs"
import { dirname, join } from "node:path"
import { limits } from "../../engine/src/limits.ts"
import { HOPS, type Found } from "./update.ts"

/** Left by mac/update.sh in Pact's folder once the installer has finished: what it ended with. */
export const UPDATE_RESULT = "update-result"
const SCRIPTS = ["install.sh", "meets.sh", "update.sh"] // mac/pack.mjs puts them into the app, under Resources/update
const WAIT = 30_000 // for GitHub to begin answering, and between two pieces of the file
const MOST = limits.app.updateMegabytes * 1024 * 1024

const runs = (program: string, args: string[], stop?: AbortSignal) => new Promise<{ ok: boolean; out: string }>(done => {
  execFile(program, args, { timeout: 10 * 60_000, maxBuffer: 1024 * 1024, ...(stop && { signal: stop }) }, (error, out) => done({ ok: !error, out: String(out).trim() }))
})

/** What codesign, the app's own Info.plist and mac/meets.sh say about an app. */
export async function lookAt(app: string, running: string, meets: string, stop?: AbortSignal): Promise<Found> {
  const whole = lstatSync(app, { throwIfNoEntry: false })?.isDirectory() === true
  const read = async (key: string) => { const said = await runs("/usr/bin/plutil", ["-extract", key, "raw", "-o", "-", join(app, "Contents/Info.plist")], stop); return said.ok ? said.out : undefined }
  return {
    sound: whole && (await runs("/usr/bin/codesign", ["--verify", "--deep", "--strict", app], stop)).ok,
    identifier: whole ? await read("CFBundleIdentifier") : undefined,
    version: whole ? await read("CFBundleShortVersionString") : undefined,
    meets: whole && (await runs("/bin/bash", [meets, running, app], stop)).ok,
  }
}

export function macUpdate(o: { home: string; resources: string; apps?: string }) {
  const folderOf = () => join(o.home, "update")
  const scripts = join(o.resources, "update")
  // Contents/Resources of the app that runs. Started from the repository, there is no app.
  const running = dirname(dirname(o.resources))
  const identifier = async () => { const said = await runs("/usr/bin/plutil", ["-extract", "CFBundleIdentifier", "raw", "-o", "-", join(running, "Contents/Info.plist")]); return said.ok ? said.out : undefined }

  let able: boolean | undefined
  const detach = async (image: string) => {
    try { if (statSync(image).dev === statSync(dirname(image)).dev) return } catch { return } // nothing is mounted there
    if (!(await runs("/usr/bin/hdiutil", ["detach", image])).ok) await runs("/usr/bin/hdiutil", ["detach", image, "-force"])
  }

  return {
    /** The installer puts Pact into the Applications folder and opens it from there, so that is where this one has to be. */
    able(): boolean {
      if (able === undefined) {
        try {
          able = realpathSync(running) === join(realpathSync(o.apps ?? "/Applications"), "Pact.app") && SCRIPTS.every(name => existsSync(join(scripts, name)))
        } catch { able = false }
      }
      return able
    },

    async download(address: string, may: (address: string, first: boolean) => boolean, stop: AbortSignal): Promise<{ folder: string; file: string }> {
      const folder = join(folderOf(), randomBytes(8).toString("hex")), file = join(folder, "Pact.dmg")
      mkdirSync(folder, { recursive: true, mode: 0o700 })
      chmodSync(folderOf(), 0o700)
      // Nothing is heard for this long, at the start or between two pieces: it is given up.
      const quiet = new AbortController()
      let timer = setTimeout(() => quiet.abort(), WAIT)
      const heard = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(), WAIT) }
      try {
        let at = address
        for (let hop = 0; ; hop++) {
          if (hop > HOPS || !may(at, hop === 0)) throw new Error("not a release's address")
          // Nothing about the person or their Mac goes along. Sent on by hand, so that each address is looked at first.
          const answer = await fetch(at, { redirect: "manual", credentials: "omit", headers: { "user-agent": "Pact" }, signal: AbortSignal.any([stop, quiet.signal]) })
          heard()
          if (![301, 302, 303, 307, 308].includes(answer.status)) return await keep(answer)
          const next = answer.headers.get("location")
          await answer.body?.cancel().catch(() => {})
          if (!next) throw new Error("sent on to nowhere")
          at = new URL(next, at).href
        }
      } finally { clearTimeout(timer) }

      async function keep(answer: Response) {
        if (answer.status !== 200 || !answer.body) throw new Error("no file")
        if (Number(answer.headers.get("content-length") ?? 0) > MOST) throw new Error("too large")
        const out = createWriteStream(file, { mode: 0o600 })
        let bytes = 0
        try {
          for await (const piece of answer.body) {
            heard()
            bytes += piece.byteLength
            if (bytes > MOST) throw new Error("too large")
            if (!out.write(piece)) await new Promise<void>(done => out.once("drain", () => done()))
          }
        } finally {
          await new Promise<void>(done => out.end(() => done()))
        }
        if (!bytes) throw new Error("empty")
        return { folder, file }
      }
    },

    async check(got: { folder: string; file: string }, stop: AbortSignal): Promise<{ found: Found; running: { identifier: string | undefined }; app: string }> {
      const image = join(got.folder, "image"), app = join(got.folder, "new", "Pact.app"), meets = join(scripts, "meets.sh")
      const own = { identifier: await identifier() }
      mkdirSync(image, { mode: 0o700 })
      let found: Found
      try {
        // Read-only, shown nowhere, and nothing in it is opened.
        const mounted = await runs("/usr/bin/hdiutil", ["attach", got.file, "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", image], stop)
        if (!mounted.ok) throw new Error("not an image")
        const inside = join(image, "Pact.app")
        found = await lookAt(inside, running, meets, stop)
        // A copy for the installer, which takes its build away at the end and so can't work from the image.
        if (found.sound) {
          mkdirSync(dirname(app), { mode: 0o700 })
          if (!(await runs("/usr/bin/ditto", [inside, app], stop)).ok) throw new Error("no copy")
        }
      } finally {
        await detach(image)
      }
      // The copy is what goes in, so it is the copy that is looked at last. The installer looks once more.
      if (found.sound) found = await lookAt(app, running, meets, stop)
      return { found, running: own, app }
    },

    hand(folder: string, app: string): number {
      for (const name of SCRIPTS) {
        copyFileSync(join(scripts, name), join(folder, name))
        chmodSync(join(folder, name), 0o700)
      }
      rmSync(join(o.home, UPDATE_RESULT), { force: true })
      // Apart from Pact, so that it outlives it: its own session, nothing of Pact's open in it, and only what it needs
      // around it. PACT_HOME is this Pact's own folder, where the installer leaves its notes.
      const installer = spawn("/bin/bash", [join(folder, "update.sh"), folder, o.home, app], {
        detached: true, stdio: "ignore", cwd: "/",
        env: { HOME: process.env.HOME ?? "", PATH: "/usr/bin:/bin:/usr/sbin:/sbin", PACT_HOME: o.home },
      })
      installer.unref()
      if (installer.pid === undefined) throw new Error("the installer didn't start")
      return installer.pid
    },

    result(): number | undefined {
      try {
        const code = Number(readFileSync(join(o.home, UPDATE_RESULT), "utf8").trim())
        return Number.isSafeInteger(code) ? code : undefined
      } catch { return }
    },

    alive(pid: number): boolean {
      try { return process.kill(pid, 0) } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM" }
    },

    /** Takes away one try's folder, or with none whatever any try left. An image still mounted is let go first. */
    clean(folder?: string): void {
      const all = folderOf()
      void (async () => {
        try {
          const tries = folder ? [folder] : existsSync(all) ? readdirSync(all).map(name => join(all, name)) : []
          for (const one of tries) {
            if (dirname(one) !== all) continue
            await detach(join(one, "image")).catch(() => {})
            rmSync(one, { recursive: true, force: true })
          }
          if (!folder) rmSync(join(o.home, UPDATE_RESULT), { force: true })
        } catch { /* the next start takes it away */ }
      })()
    },
  }
}
