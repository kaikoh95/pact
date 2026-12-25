// pack.mjs <repository> <Resources>: copies what the service needs at run time, and nothing else: its code and the
// engine's, the built pages, and the packages that code imports. No tests, no maps, no types, no development packages.
// It also writes the app's Info.plist, with package.json's version.
import { chmodSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmdirSync, writeFileSync } from "node:fs"
import { isBuiltin } from "node:module"
import { basename, dirname, join } from "node:path"

const [repository, out] = process.argv.slice(2)
if (!repository || !out) throw new Error("Usage: pack.mjs <repository> <Resources>")
for (const page of ["index.html", "stage.html"]) {
  if (!existsSync(join(repository, "pages/dist", page))) throw new Error("The pages aren't built. Run pnpm build first.")
}

const never = /(\.map|\.md|\.test\.[cm]?[jt]s|\/\.[^/]+)$/
function copy(from, to, leave = () => false) {
  cpSync(from, to, { recursive: true, dereference: true, filter: path => path === from || (!never.test(path) && !leave(path.slice(from.length))) })
  prune(to)
}
function prune(folder) {
  for (const entry of readdirSync(folder, { withFileTypes: true })) if (entry.isDirectory()) prune(join(folder, entry.name))
  if (!readdirSync(folder).length) rmdirSync(folder)
}

mkdirSync(out, { recursive: true })
// The version goes along: the service says it to the pages, which show it under Settings. So does the repository,
// which is where the service asks whether a newer Pact is out.
const release = JSON.parse(readFileSync(join(repository, "package.json"), "utf8"))
if (!/^\d+\.\d+\.\d+$/.test(release.version)) throw new Error(`package.json's version has to be three numbers, such as 0.1.15. It is ${JSON.stringify(release.version)}.`)
writeFileSync(join(out, "package.json"), JSON.stringify({ type: "module", version: release.version, repository: release.repository }))
// package.json's version is the only one a release changes. In an app (Contents/Resources) the Info.plist beside
// Resources gets it here, before the app is signed. Then both are read again: an app that says two numbers is not built.
if (basename(out) === "Resources" && basename(dirname(out)) === "Contents") {
  const plist = join(dirname(out), "Info.plist"), key = /(<key>CFBundleShortVersionString<\/key>\s*<string>)[^<]*(<\/string>)/g
  const written = readFileSync(join(repository, "mac/Info.plist"), "utf8")
  if (written.match(key)?.length !== 1) throw new Error("mac/Info.plist has to have CFBundleShortVersionString once.")
  writeFileSync(plist, written.replace(key, `$1${release.version}$2`))
  const inPlist = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]*)<\/string>/.exec(readFileSync(plist, "utf8"))?.[1]
  const inPack = JSON.parse(readFileSync(join(out, "package.json"), "utf8")).version
  if (inPlist !== release.version || inPack !== release.version) throw new Error(`The app would say two versions: Info.plist ${inPlist}, its package.json ${inPack}, the repository's package.json ${release.version}.`)
}
const code = ["service/src", "engine/src", "sealed/src"]
const models = existsSync(join(repository, "service/models")) ? ["service/models"] : []
for (const one of [...code, ...models, "pages/dist"]) copy(join(repository, one), join(out, one))
// The platform's limits, which the engine reads from two folders above its own.
cpSync(join(repository, "limits.json"), join(out, "limits.json"))
// What an update of the owner's own needs, since nothing of mac/ is on their Mac: the installer a release install
// runs, the check that a newer Pact has the same signer, and what starts the two apart from Pact (service/src/update-mac.ts).
mkdirSync(join(out, "update"), { recursive: true })
for (const script of ["install.sh", "meets.sh", "update.sh"]) {
  cpSync(join(repository, "mac", script), join(out, "update", script))
  chmodSync(join(out, "update", script), 0o755)
}
// The portal this app is built for: PORTAL in relay/.env, which is this deployment's own and never committed. Without it the app has none.
const settings = join(repository, "relay/.env")
const portal = existsSync(settings) ? /^[ \t]*PORTAL[ \t]*=[ \t]*["']?(https?:\/\/[^\s"']+)/m.exec(readFileSync(settings, "utf8"))?.[1] : undefined
if (portal) writeFileSync(join(out, "portal.json"), JSON.stringify({ portal }))
else console.error("No PORTAL in relay/.env: this app is built without a portal, so no phone can reach it.")

/** The packages a file imports. Imports of types only are gone when it runs. */
function imports(source) {
  const found = [
    ...source.matchAll(/^[ \t]*(?:import|export)\s+(?!type\b)(?:[^"'`();=]*?\bfrom\s*)?["']([^"'\n]+)["']/gm),
    ...source.matchAll(/\bimport\(\s*["']([^"'\n]+)["']\s*\)/g),
    // A package with compiled parts is asked for by require, also as createRequire(...)("name").
    ...source.matchAll(/(?:\brequire|\bcreateRequire\([^()\n]*\))\(\s*["']([^"'\n]+)["']\s*\)/g),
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
for (const one of code) {
  for (const path of readdirSync(join(out, one), { recursive: true })) {
    if (!/\.[cm]?[jt]s$/.test(path)) continue
    for (const name of imports(readFileSync(join(out, one, path), "utf8"))) wanted.push({ name, from: realpathSync(repository), to: out, needed: true })
  }
}

// .ts never runs from node_modules, so none of it is needed there.
const unneeded = /(\.[cm]?ts|\/tsconfig\.json)$|\/(node_modules|test|tests|__tests__|example|examples|docs)(\/|$)/
/** What nothing here asks for, in packages that bring along far more than they run with. */
const spare = {
  mediabunny: /^\/(src|dist\/bundles)(\/|$)/,
  "node-datachannel": /^\/(src|CMakeLists\.txt|rollup\.config\.mjs|dist\/(cjs|esm\/index\.mjs|esm\/polyfill))(\/|$)/,
}

const packed = new Map() // where a package was put -> where it came from
/** What Node would find from a folder of the packed app. */
function packedFor(name, to) {
  for (let folder = to; ; folder = dirname(folder)) {
    const from = packed.get(join(folder, "node_modules", name))
    if (from || folder === out || folder === dirname(folder)) return from
  }
}

while (wanted.length) {
  const { name, from, to, needed } = wanted.shift()
  if (name.startsWith("@types/")) continue // types only: nothing of them runs
  const at = find(name, from)
  if (!at) {
    if (needed) throw new Error(`The package ${name} isn't installed.`)
    continue
  }
  const there = packedFor(name, to)
  if (there === at) continue
  // One version lies on top, where everybody finds it. Another goes under whoever needs it, as npm lays them out.
  const place = join(there ? to : out, "node_modules", name)
  packed.set(place, at)
  copy(at, place, path => unneeded.test(path) || spare[name]?.test(path))
  const own = JSON.parse(readFileSync(join(at, "package.json"), "utf8"))
  for (const dependency of Object.keys(own.dependencies ?? {})) wanted.push({ name: dependency, from: at, to: place, needed: true })
  for (const dependency of Object.keys({ ...own.optionalDependencies, ...own.peerDependencies })) wanted.push({ name: dependency, from: at, to: place, needed: false })
}
