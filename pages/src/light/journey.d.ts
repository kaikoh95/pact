// Types for the landing page's drawing, which is plain JavaScript.
declare module "*/site/public/journey/light.js" {
  export type Kind = "fire" | "water" | "grass"
  export type Hue = [number, number, number]
  export type AvatarLook = {
    alpha?: number; blink?: number; wow?: number; sway?: number; heat?: number; seed?: number; ball?: number
    sx?: number; sy?: number; lean?: number; along?: number; pull?: number; pose?: string; clip?: [number, number, number]
  }
  export type Path = { length: number; at(u: number): [x: number, y: number, dx: number, dy: number] }
  export type Light = {
    resize(w: number, h: number, ratio: number): boolean
    begin(t: number, camera: { x: number; y: number; zoom: number }, night: boolean): void
    clear(): void
    avatar(kind: Kind, x: number, y: number, size: number, look?: AvatarLook): void
    ribbon(path: Path, from: number, to: number, kind: string, wide: number, look?: { alpha?: number; even?: number | boolean; tip?: number; drop?: boolean }): void
    motes(list: number[][]): void
    label(words: string, x: number, y: number, h: number, look?: object): void
    homeBack(x: number, y: number, r: number, lit: number, tint: Hue, alpha?: number): void
    homeFront(x: number, y: number, r: number, tint: Hue, alpha?: number): void
    ring(x: number, y: number, w: number, h: number, corner: number, drawn: number, strength: number, tint: Hue): void
    ripple(x: number, y: number, r: number, strength: number, thick: number, tint: Hue): void
    pool(x: number, y: number, w: number, h: number, strength: number, tint: number[]): void
    bead(x: number, y: number, r: number, tint: Hue, alpha?: number): void
  }
  export const KIND: Record<Kind | "gold" | "clear" | "line", number>
  export const HUE: Record<Kind | "gold" | "clear", Hue>
  export function light(canvas: HTMLCanvasElement, options?: { art?: string[] }): Promise<Light>
  export function free(canvas: HTMLCanvasElement): void
}

declare module "*/site/public/journey/scene.js" {
  import type { Kind, Light } from "../../../../site/public/journey/light.js"
  export function createFace(L: Light, kind: Kind): { draw(mood: "calm" | "surprised", s: number, now: number, still: boolean, since?: number, dark?: boolean): void }
}

declare module "*/site/public/journey/path.js" {
  import type { Path } from "../../../../site/public/journey/light.js"
  export const clamp: (x: number, a?: number, b?: number) => number
  export const mix: (a: number, b: number, k: number) => number
  export const smooth: (x: number) => number
  export const soft: (t: number, a: number, b: number) => number
  export const pop: (s: number) => number
  export const random: (n: number) => number
  export function curve(...points: number[][]): Path
}
