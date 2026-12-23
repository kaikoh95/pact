// pack.mjs <repository> <Resources>: copies what the service needs at run time, and nothing else: its code and the
// engine's, the built pages, and the packages that code imports. No tests, no maps, no types, no development packages.
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, writeFileSync } from "node:fs"
import { isBuiltin } from "node:module"
import { dirname, join } from "node:path"

const [repository, out] = process.argv.slice(2)
if (!repository || !out) throw new Error("Usage: pack.mjs <repository> <Resources>")
for (const page of ["index.html", "stage.html"]) {
  if (!existsSync(join(repository, "pages/dist", page))) throw new Error("The pages aren't built. Run pnpm build first.")
}

const never = /(\.map|\.md|\.DS_Store|\.test\.[cm]?[jt]s)$/
function copy(from, to, leave) {
  cpSync(from, to, { recursive: true, dereference: true, filter: path => path === from || (!never.test(path) && !leave.test(path.slice(from.length))) })
  prune(to)
}
function prune(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) if (entry.isDirectory()) prune(join(folder, entry.name))
  if (!readdirSync(folder).length) rmdirSync(folder)
}

mkdirSync(out, { recursive: true })
writeFileSync(join(out, "package.json"), JSON.stringify({ type: "module" }))
for (const code of ["service/src", "engine/src", "pages/dist"]) copy(join(repository, code), join(out, code), /^$/)

/** The packages a file imports. Imports of types only are gone when it runs. */
function imports(source) {
  const found = [
    ...source.matchAll(/^[ \t]*(?:import|export)\s+(?!type\b)(?:[^"'`();=]*?\bfrom\s*)?["']([^"'\n]+)["']/gm),
    ...source.matchAll(/\bimport\(\s*["']([^"'\n]+)["']\s*\)/g),
  ].map(match => match[1])
  return found.filter(name => !name.startsWith(".") && !name.startsWith("/") && !isBuiltin(name))
    .map(name => name.split("/").slice(0, name.startsWith("@") ? 2 : 1).join("/"))
}

/** Where a package is, looked for as Node does it: beside the one that asks, then further up. */
function find(name, from) {
  for (let folder = from; ; folder = dirname(folder)) {
    const at = join(folder, "node_modules", name)
    if (existsSync(join(at, "package.json"))) return realpathSync(at)
    if (folder === dirname(folder)) return
  }
}

const wanted = []
for (const code of ["service/src", "engine/src"]) {
  for (const path of readdirSync(join(out, code), { recursive: true })) {
    if (!/\.[cm]?[jt]s$/.test(path)) continue
    for (const name of imports(readFileSync(join(out, code, path), "utf8"))) wanted.push({ name, from: realpathSync(repository), needed: true, under: out })
  }
}

// One copy of each package at the top. Where another version of it is needed, that one goes inside whoever needs it.
const top = new Map(), placed = new Set()
while (wanted.length) {
  const { name, from, needed, under } = wanted.shift()
  const at = find(name, from)
  if (!at) {
    if (needed) throw new Error(`The package ${name} isn't installed.`)
    continue
  }
  if (!top.has(name)) top.set(name, at)
  const to = join(top.get(name) === at ? out : under, "node_modules", name)
  if (placed.has(to)) continue
  placed.add(to)
  // .ts never runs from node_modules, so none of it is needed there.
  copy(at, to, /(\.[cm]?ts$)|\/(node_modules|test|tests|__tests__|example|examples|docs)(\/|$)/)
  const own = JSON.parse(readFileSync(join(at, "package.json"), "utf8"))
  for (const dependency of Object.keys(own.dependencies ?? {})) wanted.push({ name: dependency, from: at, needed: true, under: to })
  for (const dependency of Object.keys({ ...own.optionalDependencies, ...own.peerDependencies })) wanted.push({ name: dependency, from: at, needed: false, under: to })
}
