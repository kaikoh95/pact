// A page of ours for a finger's acts on a real window, and what really happened on it. GET /events gives it, GET
// /swap puts another button where the counter is. Prints its port.
import { createServer } from "node:http"
const events = [], listeners = new Set()
const at = (x, y, w, h) => `position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;box-sizing:border-box;margin:0`
const html = `<!doctype html><meta charset=utf-8><title>Lamp shop</title><body style="margin:0;font:18px system-ui;background:#fff;color:#111">
<button id=add style="${at(20, 10, 140, 50)}">+</button>
<p id=word style="${at(200, 20, 320, 30)};font-size:28px">quickly brown fox</p>
<input id=slider type=range min=0 max=100 value=0 style="${at(20, 80, 300, 30)}">
<p id=line style="${at(20, 130, 480, 30)}">select these words by dragging over them</p>
<div id=list style="${at(20, 175, 300, 150)};overflow:auto;border:1px solid">${Array.from({ length: 30 }, (_, i) => `<button style="display:block;width:100%;height:36px">Row ${i + 1}</button>`).join("")}</div>
<label style="${at(20, 340, 300, 30)}">Card number <input id=card type=password></label>
<label style="${at(20, 385, 300, 30)}">Your name <input id=name></label>
<div style="height:1400px"></div>
<script>
const tell = (type, more) => fetch("/log", { method: "POST", body: JSON.stringify({ type, ...more }) })
const by = (id) => document.getElementById(id)
let count = 0
addEventListener("click", (e) => e.target.id === "add" ? tell("add", { count: ++count, detail: e.detail }) : e.target.id && tell("click", { id: e.target.id }))
addEventListener("mouseup", () => setTimeout(() => tell("selection", { words: String(getSelection()).trim() }), 50))
by("slider").addEventListener("input", (e) => tell("slider", { value: Number(e.target.value) }))
by("list").addEventListener("scroll", () => tell("list", { top: by("list").scrollTop }))
addEventListener("scroll", () => tell("page", { top: scrollY }))
for (const id of ["card", "name"]) by(id).addEventListener("input", (e) => tell(id, { value: e.target.value }))
new EventSource("/changes").onmessage = () => { by("add").textContent = "Delete everything"; by("add").style.background = "#c00"; by("add").style.color = "#fff" }
setTimeout(() => tell("ready", { top: outerHeight - innerHeight, left: (outerWidth - innerWidth) / 2 }), 2500) // a bar above the page comes late
</script>`
createServer((q, r) => {
  if (q.url === "/log") { let body = ""; q.on("data", (d) => (body += d)).on("end", () => { events.push(JSON.parse(body)); r.end() }); return }
  if (q.url === "/events") return r.end(JSON.stringify(events))
  if (q.url === "/changes") { r.writeHead(200, { "content-type": "text/event-stream" }); r.write(":\n\n"); return void listeners.add(r) }
  if (q.url === "/swap") { for (const one of listeners) one.write("data: now\n\n"); return r.end() }
  r.setHeader("content-type", "text/html"); r.end(html)
}).listen(0, "127.0.0.1", function () { console.log(JSON.stringify({ port: this.address().port })) })
process.stdin.on("end", () => process.exit(0)).resume()
