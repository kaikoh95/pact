// Stand-in hands that make a real live picture: the moving one of swift/live.swift, from this Mac's own encoder, and
// nothing of the screen. Only what the live picture asks of the hands is answered.
import { execFileSync, spawn, type ChildProcessByStdio } from "node:child_process"
import type { Readable, Writable } from "node:stream"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { Hands } from "../../service/src/hands.ts"

export function buildCamera(folder: string) {
  const program = join(folder, "camera")
  execFileSync("swiftc", ["-O", fileURLToPath(new URL("swift/live.swift", import.meta.url)), "-o", program], { stdio: "pipe" })
  return program
}

export function camera(program: string, o: { width?: number; height?: number; mode?: "scroll" | "still" | "mixed" } = {}) {
  const pictures = new Set<(picture: Buffer) => void>()
  let child: ChildProcessByStdio<Writable, Readable, null> | undefined, window = 0
  const told: { do: string; with: any }[] = []
  const say = (words: string) => { if (child?.stdin.writable) child.stdin.write(words + "\n") }
  function stop() {
    child?.kill()
    child = undefined
  }
  function start(rate: number) {
    stop()
    const running = child = spawn(program, [o.width ?? 1280, o.height ?? 800, 15, rate, o.mode ?? "scroll"].map(String), { stdio: ["pipe", "pipe", "ignore"] })
    running.stdin.on("error", () => {})
    let held = Buffer.alloc(0)
    running.stdout.on("data", (data: Buffer) => {
      held = Buffer.concat([held, data])
      while (held.length >= 4 && held.length >= 4 + held.readUInt32BE(0)) {
        const length = held.readUInt32BE(0), head = Buffer.alloc(6)
        head[0] = held[4]!
        head.writeUInt32BE(window, 2)
        const picture = Buffer.concat([head, held.subarray(5, 4 + length)]) // flags, 0, window, ms, H.264
        held = held.subarray(4 + length)
        if (child === running) for (const listen of pictures) listen(picture)
      }
    })
  }
  const hands = {
    here: true,
    onPicture: (listen: (picture: Buffer) => void) => (pictures.add(listen), () => void pictures.delete(listen)),
    onHere: () => () => {},
    async ask(what: string, details: any) {
      told.push({ do: what, with: details })
      if (what === "live") {
        if (details.window === null) return stop()
        window = details.window
        start(details.rate)
        say("next") // from here on a picture is made only when one is asked for
      } else if (what === "liveNext") say("next")
      else if (what === "liveChange") {
        if (details.rate) say(`rate ${details.rate}`)
        if (details.fresh) say("key")
      }
    },
  } as unknown as Hands
  return { hands, told, stop }
}
