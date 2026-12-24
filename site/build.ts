import { build as bundle, transform } from "esbuild"
import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises"
import { basename, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))
// A part that is fetched later has a name that changes with what is in it.
const PART = /-[0-9A-Z]{8}\.js$/

/** Makes the site as it is served: the static files as they are, the styles and the scripts made small. */
export async function build(out = here("dist")): Promise<void> {
  await mkdir(out, { recursive: true })
  await cp(here("public"), out, { recursive: true })
  const shared = {
    bundle: true,
    minify: true,
    target: "es2022",
    legalComments: "none",
    logLevel: "warning",
    outdir: out,
  } as const
  const [page] = await Promise.all([
    bundle({
      ...shared,
      entryPoints: [here("src/main.ts")],
      format: "esm",
      splitting: true,
      chunkNames: "[name]-[hash]",
      metafile: true,
    }),
    // Not a module: it has to run before the first paint.
    bundle({ ...shared, entryPoints: [here("src/early.ts")], format: "iife" }),
    readFile(here("src/style.css"), "utf8").then(async css =>
      writeFile(
        join(out, "style.css"),
        (await transform(css, { loader: "css", minify: true })).code,
      ),
    ),
  ])
  // Parts left over from an earlier build go, so nothing stale is ever served or sent.
  const made = new Set(Object.keys(page.metafile.outputs).map(file => basename(file)))
  for (const name of await readdir(out))
    if (PART.test(name) && !made.has(name)) await rm(join(out, name))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await build()
