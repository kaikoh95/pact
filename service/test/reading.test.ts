// The order a window is read in. The same cases are read by mac/Tests/HandTests/ReadingTests.swift.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { test } from "node:test"
import { listed, readNames, type Box, type Item } from "./hand-read.ts"

type Tree = ["group", Box, Tree[]] | ["control" | "word", string, Box]
const cases: { about: string; tree: Tree[]; read: string[] }[] = JSON.parse(readFileSync(new URL("reading-cases.json", import.meta.url), "utf8"))

/** A page's tree as hand-read.ts gets it. */
function items(tree: Tree[]): Item[] {
  const found: Item[] = []
  const add = (one: Tree, within: string[]) => {
    const [kind] = one, id = `n${within.length}.${found.length}`, path = [...within, id]
    if (kind === "group") return void one[2].forEach(child => add(child, path))
    found.push({
      backend: found.length, loader: "l", offset: [0, 0], around: [], role: kind === "word" ? "StaticText" : "button", name: one[1], value: "", states: {},
      tag: "", type: "", href: "", domId: "", pressable: false, box: one[2], view: one[2], reach: true, above: false, below: false, within: path,
    })
  }
  for (const one of tree) add(one, [])
  return found
}

for (const { about, tree, read } of cases) {
  test(about, () => {
    const page = items(tree)
    const { controls, words } = listed(page, readNames(page), () => true)
    const list = [...words.map(word => `| ${word}`)]
    controls.forEach((one, i) => list.splice(one.after + i, 0, one.control.name))
    assert.deepEqual(list, read)
  })
}
