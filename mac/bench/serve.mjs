// The bench page, and what really happened on it. GET /events?me=x&since=n. Prints its port.
import { createServer } from "node:http"
import { readFileSync } from "node:fs"
const js = readFileSync(new URL("./dist/app.js", import.meta.url)), events = []
const html = `<!doctype html><meta charset=utf-8><title>Lamp shop</title><style>#a{background:#e00000;color:#fff;border:0}body{font:14px system-ui;margin:12px;background:#fff;color:#111}.row{display:flex;gap:8px}#custom{display:inline-block;padding:4px 8px;border:1px solid}#rich{border:1px solid;min-height:30px}[role=menu]{position:absolute;background:#eee;padding:8px;z-index:9}li{display:flex;gap:12px;align-items:center}textarea{height:40px}</style><div id=root></div><script type=module src=/app.js></script>`
let port = 0
const server = createServer((q, r) => {
  const u = new URL(q.url, "http://x"), me = u.searchParams.get("me")
  if (u.pathname === "/log") { let b = ""; q.on("data", (d) => (b += d)).on("end", () => { events.push({ me, ...JSON.parse(b) }); r.end() }); return }
  if (u.pathname === "/events") return r.end(JSON.stringify(events.filter((e) => e.me === me).slice(Number(u.searchParams.get("since") ?? 0))))
  if (u.pathname === "/clear") { events.length = 0; return r.end() }
  if (u.pathname === "/frame") return r.setHeader("content-type", "text/html"), r.end(`<label>Card <input id=framecard></label><button id=framepay onclick="fetch('/log?me=${me}',{method:'POST',body:JSON.stringify({type:'framePaid',trusted:event.isTrusted})})">Pay in frame</button>`)
  if (u.pathname === "/app.js") return r.setHeader("content-type", "text/javascript"), r.end(js)
  r.setHeader("content-type", "text/html"); r.end(html)
})
server.listen(0, "127.0.0.1", () => { port = server.address().port; console.log(JSON.stringify({ port })) })
// It ends with whoever started it.
process.stdin.on("end", () => process.exit(0)).resume()
