// The smallest page that does what a paired browser does: pair, keep the keys, and hold a line.
import { wordlist } from "@scure/bip39/wordlists/english.js"
import { open, pair } from "../../../sealed/src/browser.ts"
import { keep, kept } from "../../../sealed/src/keep.ts"
import { say } from "../../../sealed/src/seal.ts"

const show = (id: string, words: string) => { document.getElementById(id)!.textContent = words }
const code = new URLSearchParams(location.hash.slice(1)).get("pair")
history.replaceState(null, "", location.pathname) // the code has done its part

try {
  let paired = (await kept())[0]
  if (code) {
    paired = await pair(location.origin, code, { name: "Try browser", sign: "" }, { words: three => show("words", three.map(i => wordlist[i]).join(" ")) })
    await keep(paired)
  }
  if (!paired) throw new Error("Open the address that the try printed.")
  open(paired, {
    state: state => show("state", state),
    ready: line => {
      line.onmessage = (_, data) => show("heard", say(data))
      line.send(0, "hello")
    },
  })
} catch (error) {
  show("state", (error as Error).message)
}
