import { build as bundle, transform } from "esbuild"
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { readEnv } from "../relay/env.ts"

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

export type List = { url: string; key: string }

export const setting = (name: string): string | undefined => process.env[name] || readEnv()?.[name]

export function list(): List | undefined {
  const url = setting("SUPABASE_URL"),
    key = setting("SUPABASE_KEY")
  if (url && key) return { url: new URL(url).origin, key }
}

const FORM = /<form id="interest".*?<\/form>\s*<p id="thanks".*?<\/p>\s*/s
const CONNECT = "connect-src 'self'"

async function wire(out: string, to: List | undefined): Promise<void> {
  const page = join(out, "index.html")
  const html = await readFile(page, "utf8")
  if (!FORM.test(html)) return
  if (!to) return writeFile(page, html.replace(FORM, ""))
  if (!/^[\w.-]+$/.test(to.key))
    throw new Error("SUPABASE_KEY doesn't look like a publishable key.")
  await writeFile(
    page,
    html.replace(
      '<form id="interest"',
      `<form id="interest" data-url="${to.url}/rest/v1/rpc/register_interest" data-key="${to.key}"`,
    ),
  )
  if (!to.url) return
  const headers = join(out, "_headers")
  const rules = await readFile(headers, "utf8")
  if (!rules.includes(CONNECT)) throw new Error("_headers has no connect-src to add the list to.")
  await writeFile(headers, rules.replace(CONNECT, `${CONNECT} ${to.url}`))
}

export function home(): string {
  const portal = setting("PORTAL")
  return portal ? new URL(portal).origin : ""
}

const NAMES_ITSELF = ["index.html", "privacy.html", "sitemap.xml", "robots.txt"]

async function address(out: string, at: string): Promise<void> {
  for (const name of NAMES_ITSELF) {
    const file = join(out, name)
    await writeFile(file, (await readFile(file, "utf8")).replaceAll("%PORTAL%", at))
  }
}

async function make(out: string, from: string, to: List | undefined, at: string): Promise<void> {
  const source = (path: string) => join(from, path)
  // A picture or a film that hasn't changed keeps its time, and with it its ETag.
  await cp(source("public"), out, { recursive: true, preserveTimestamps: true })
  await wire(out, to)
  await address(out, at)
  const shared = {
    bundle: true,
    minify: true,
    target: "es2022",
    legalComments: "none",
    logLevel: "warning",
    outdir: out,
  } as const
  // All are waited for, so that nothing is still writing when a failed build is cleared away.
  const parts = await Promise.allSettled([
    bundle({
      ...shared,
      entryPoints: [source("src/main.ts")],
      format: "esm",
      splitting: true,
      chunkNames: "[name]-[hash]",
    }),
    // Not a module: it has to run before the first paint.
    bundle({ ...shared, entryPoints: [source("src/early.ts")], format: "iife" }),
    readFile(source("src/style.css"), "utf8").then(async css =>
      writeFile(
        join(out, "style.css"),
        (await transform(css, { loader: "css", minify: true })).code,
      ),
    ),
  ])
  const failed = parts.find(part => part.status === "rejected")
  if (failed) throw failed.reason
}

export async function build(
  out = here("dist"),
  from = here("."),
  sends?: List,
  at = "",
): Promise<void> {
  const to = resolve(out)
  await mkdir(dirname(to), { recursive: true })
  const beside = await mkdtemp(`${to}.build-`)
  let stranded = false
  try {
    const next = join(beside, "next"),
      before = join(beside, "before")
    await mkdir(next)
    await make(next, from, sends, at)
    const had = await rename(to, before).then(
      () => true,
      (error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") throw error
        return false
      },
    )
    await rename(next, to).catch(async error => {
      if (had) await rename(before, to).catch(() => (stranded = true))
      throw error
    })
  } finally {
    if (!stranded) await rm(beside, { recursive: true, force: true })
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href)
  await build(undefined, undefined, list(), home())
