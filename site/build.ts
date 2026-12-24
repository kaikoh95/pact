import { build as bundle, transform } from "esbuild"
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { readEnv } from "../relay/env.ts"

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/** Where the email form sends to: a Supabase project's address and its publishable key. */
export type List = { url: string; key: string }

/** A deployment setting: from the environment, or else from relay/.env. */
export const setting = (name: string): string | undefined => process.env[name] || readEnv()?.[name]

/** The list this deployment is set up with, if it has one. */
export function list(): List | undefined {
  const url = setting("SUPABASE_URL"),
    key = setting("SUPABASE_KEY")
  if (url && key) return { url: new URL(url).origin, key }
}

const FORM = /<form id="interest".*?<\/form>\s*<p id="thanks".*?<\/p>\s*/s
const CONNECT = "connect-src 'self'"

/** Points the form at the list and lets the page connect to it and nowhere else new. With no list the form is left out. */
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
  // An empty address is this same server, which the policy already allows.
  if (!to.url) return
  const headers = join(out, "_headers")
  const rules = await readFile(headers, "utf8")
  if (!rules.includes(CONNECT)) throw new Error("_headers has no connect-src to add the list to.")
  await writeFile(headers, rules.replace(CONNECT, `${CONNECT} ${to.url}`))
}

/** This site's own address, which is the portal's: PORTAL. Without it the addresses in the pages have no host, which is enough for a preview. */
export function home(): string {
  const portal = setting("PORTAL")
  return portal ? new URL(portal).origin : ""
}

const NAMES_ITSELF = ["index.html", "privacy.html", "sitemap.xml", "robots.txt"]

/** Writes the site's own address where a page, the sitemap or robots.txt names it in full. */
async function address(out: string, at: string): Promise<void> {
  for (const name of NAMES_ITSELF) {
    const file = join(out, name)
    await writeFile(file, (await readFile(file, "utf8")).replaceAll("%PORTAL%", at))
  }
}

/** Writes the site into an empty folder: the static files as they are, the styles and the scripts made small. */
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
    // A part that is fetched later has a name that changes with what is in it. A page left open
    // across a build can't fetch its later parts until it is reloaded, and that is accepted.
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

/**
 * Leaves exactly the site in `out`. It is made in a fresh folder beside `out` and put in place only
 * when it is whole, so a build that fails changes nothing. Without a list the page has no email form.
 */
export async function build(
  out = here("dist"),
  from = here("."),
  sends?: List,
  at = "",
): Promise<void> {
  const to = resolve(out)
  await mkdir(dirname(to), { recursive: true })
  const beside = await mkdtemp(`${to}.build-`)
  // Set when the old site is in there and couldn't be put back, so that it isn't cleared away.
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
