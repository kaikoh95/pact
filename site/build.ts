import { build as bundle, transform } from "esbuild"
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

/** Writes the site into an empty folder: the static files as they are, the styles and the scripts made small. */
async function make(out: string, from: string): Promise<void> {
  const source = (path: string) => join(from, path)
  // A picture or a film that hasn't changed keeps its time, and with it its ETag.
  await cp(source("public"), out, { recursive: true, preserveTimestamps: true })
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
 * when it is whole, so a build that fails changes nothing.
 */
export async function build(out = here("dist"), from = here(".")): Promise<void> {
  const to = resolve(out)
  await mkdir(dirname(to), { recursive: true })
  const beside = await mkdtemp(`${to}.build-`)
  // Set when the old site is in there and couldn't be put back, so that it isn't cleared away.
  let stranded = false
  try {
    const next = join(beside, "next"),
      before = join(beside, "before")
    await mkdir(next)
    await make(next, from)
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

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await build()
