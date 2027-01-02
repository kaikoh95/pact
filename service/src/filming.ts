import { spawn } from "node:child_process"
import { limits, seconds } from "../../engine/src/limits.ts"
import type { Kind } from "../../engine/src/types.ts"
import type { Directed } from "./weave.ts"
import type { Box, Found } from "./contract.ts"

/** What the page that draws the video is told (pages/src/film). Times are seconds of the video. */
export type FilmPlan = {
  kind: Kind; pact: string; mac: string; title: string; result?: string; found?: Found; went?: string; state: "done" | "stopped" | "failed"; took: number
  scenes: Directed["scenes"]; seconds: number; chat?: Directed["chat"]
  steps: { at: number; words: string; who: "pact" | "you" | "friend"; spot?: Box }[]
}
export type Filmer = (asked: { to: string; small: string; sound: string; plan: FilmPlan; parts: Pick<Directed, "calls" | "films"> }, told: (share: number) => void) => { done: Promise<void>; stop(): void }

/** The Mac's own program hosts the page and mixes the sound (mac/Sources/Voice/Filming.swift). */
export const openFilmer = (o: { program(): string; pages: string; later(ms: number, done: () => void): () => void }): Filmer => ({ to, small, sound, plan, parts }, told) => {
  const child = spawn(o.program(), ["film"], { stdio: ["pipe", "pipe", "pipe"] })
  let wrong = ""
  let off = () => {}
  const wait = () => { off(); off = o.later(seconds(limits.film.quietSeconds), () => { wrong = "it went quiet"; child.kill("SIGKILL") }) }
  wait()
  child.stdout.setEncoding("utf8").on("data", (text: string) => {
    wait()
    const share = Number(text.trim().split("\n").at(-1))
    if (share >= 0 && share <= 1) told(share)
  })
  child.stderr.setEncoding("utf8").on("data", (text: string) => { wrong = (wrong + text).slice(-300) })
  child.stdin.on("error", () => {}) // it has gone, and "close" says so
  const files = plan.scenes.flatMap(scene => scene.what === "film" ? [scene.file] : [])
  // The page names a film by its number, so no path of the Mac's is ever told to a page.
  const shown = { ...plan, scenes: plan.scenes.map(scene => scene.what === "film" ? { ...scene, file: String(files.indexOf(scene.file)) } : scene) }
  child.stdin.end(JSON.stringify({ pages: o.pages.replace(/\/$/, ""), films: files, to, small, sound: { to: sound, ...parts }, plan: shown }))
  return {
    stop: () => void child.kill("SIGKILL"),
    done: new Promise((done, failed) => {
      child.on("error", error => { off(); failed(error) })
      child.on("close", code => { off(); if (code === 0) done(); else failed(new Error(`No video was made: ${wrong || code}`)) })
    }),
  }
}
