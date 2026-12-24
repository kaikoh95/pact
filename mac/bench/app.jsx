import { createRoot } from "react-dom/client"
import { useState, useRef } from "react"
const p = new URLSearchParams(location.search), n = Number(p.get("n") ?? 300), me = p.get("me") ?? "?"
export const log = (what) => fetch("/log?me=" + me, { method: "POST", keepalive: true, body: JSON.stringify({ t: Date.now(), focus: document.hasFocus(), seen: document.visibilityState, ...what }) })
for (const type of ["pointerdown", "mousedown", "mouseup", "click", "dblclick", "contextmenu", "keydown", "input", "change", "focusin", "submit", "paste", "beforeinput"])
  addEventListener(type, (e) => log({ type, trusted: e.isTrusted, id: e.target?.id ?? "", key: e.key, inputType: e.inputType, data: e.data ?? undefined, value: e.target?.value ?? (e.target?.isContentEditable ? e.target.innerText : undefined), x: e.clientX, y: e.clientY, detail: e.detail }), true)
let wheel = 0; addEventListener("scroll", () => { clearTimeout(wheel); wheel = setTimeout(() => log({ type: "scrolled", y: scrollY, max: document.documentElement.scrollHeight - innerHeight }), 100) }, true)
globalThis.pact = { log }
function App() {
  const [name, setName] = useState(""), [chat, setChat] = useState(""), [sent, setSent] = useState([]), [open, setOpen] = useState(false), [down, setDown] = useState(false), [tick, setTick] = useState(false), [swap, setSwap] = useState(false)
  const [round, setRound] = useState(0), [modal, setModal] = useState(false), [early, setEarly] = useState(false)
  globalThis.pact.swap = () => setSwap((s) => !s)
  return <main>
    {p.get("moving") && <div id="top" style={{ height: 160 }} />}<h1>Lamp shop</h1>{early && <div role="dialog" aria-label="Notice" style={{ position: "fixed", inset: "60px 0 0 0", background: "#ccc", zIndex: 99 }}><button id="inearly" style={{ marginTop: 300 }}>Understood</button></div>}{p.get("tricks") && <div><div style={{ position: "fixed", top: 0, right: 0, background: "#eee", zIndex: 50 }}><button id="help">Help</button></div><button id="half" style={{ position: "fixed", right: 0, bottom: -12, height: 30, zIndex: 50 }}>Half shown</button><button id="swap" onClick={() => setSwap(!swap)}>swap</button><button id="remount" onClick={() => setRound(round + 1)}>remount</button><button id="modal" onClick={() => setModal(!modal)}>modal</button><button id="early" onClick={() => setEarly(!early)}>early</button><p key={round}><button id="keyed">Buy lamp</button></p>
      {modal && <div style={{ position: "fixed", inset: "60px 0 0 0", background: "#ccc", zIndex: 99 }}><button id="inmodal">Agree</button></div>}
      <iframe title="Card form" src={"http://localhost:" + location.port + "/frame?me=" + me} width="300" height="60" /></div>}
    <div className="row">{swap ? <><button id="b">Cancel</button><button id="a">Pay $24.00</button></> : <><button id="a">Pay $24.00</button><button id="b">Cancel</button></>}
    <button id="liar" aria-label="Show photos">Buy now</button><button id="off" disabled>Not yet</button></div>
    <p><a id="link" href="#linked">Privacy policy</a> <label><input id="tick" type="checkbox" checked={tick} onChange={(e) => setTick(e.target.checked)} /> Gift wrap</label>
    <label><input type="radio" name="c" id="r1" />Black</label><label><input type="radio" name="c" id="r2" />White</label></p>
    <p><label>Size <select id="size"><option>Small</option><option>Medium</option><option>Large</option></select></label>
    <select id="land" aria-label="Country"><option>Singapore</option><option>South Africa</option><option>South Korea</option><option>Spain</option><option>España 2</option><option>日本</option></select>
    <div id="custom" role="button" tabIndex={0} onClick={() => log({ type: "customClicked" })}>Custom</div>
    {p.get("pop") && <button id="pop" onClick={() => window.open("/?n=3&me=popped", "_blank", "popup,width=320,height=300")}>Sign in</button>}
    {p.get("icon") && <button id="icon" aria-label="Favourite" style={{ width: 28, height: 24 }}><svg width="12" height="12" style={{ pointerEvents: "none" }}><circle cx="6" cy="6" r="5" /></svg></button>}
    <button id="menu" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>Sort</button>
    <button id="downmenu" aria-haspopup="menu" aria-expanded={down} onPointerDown={() => setDown(!down)} onKeyDown={(e) => { if (["Enter"," ","ArrowDown"].includes(e.key)) { e.preventDefault(); setDown(true) } }}>Filter</button></p>
    {open && <div role="menu"><div role="menuitem" id="mi" tabIndex={-1} onClick={() => { log({ type: "chose" }); setOpen(false) }}>Price</div></div>}
    {down && <div role="menu"><div role="menuitem" tabIndex={-1}>Colour</div></div>}
    <form onSubmit={(e) => { e.preventDefault(); log({ type: "sentForm", value: name }) }}>
      <p><label>Name <input id="name" value={name} onChange={(e) => setName(e.target.value)} /></label> <span id="state">[{name}]</span></p>
      <p><label>Password <input id="pw" type="password" autoComplete="off" /></label> <label>Card number <input id="card" inputMode="numeric" autoComplete="off" /></label></p>
      <p><input id="find" type="search" aria-label="Search" /> <input id="slide" type="range" min="0" max="10" aria-label="Brightness" /></p>
    </form>
    <p><textarea id="chat" aria-label="Message" value={chat} onChange={(e) => setChat(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); log({ type: "SENT", value: chat }); setSent([...sent, chat]); setChat("") } }} /> <span>[{chat}]</span></p>
    <div id="rich" contentEditable suppressContentEditableWarning role="textbox" aria-label="Note" aria-multiline="true" />
    <div id="moving">{p.get("moving") ? "" : "still"}</div>
    <ul>{Array.from({ length: Math.max(0, Math.round((n - 60) / 6)) }, (_, i) => <li key={i}><h3>Lamp {i + 1}</h3><span>${(18 + i * 1.37).toFixed(2)}</span><a href={"#lamp" + i}>See lamp {i + 1}</a><button>Add {i + 1}</button></li>)}</ul>
    <footer>Last line of the page</footer>
  </main>
}
// A menu that is open over lines of text, and buttons that something lies on. `late` opens its dialog after 800 ms.
function Over() {
  const [late, setLate] = useState(false)
  const at = (left, top, width = 90) => ({ position: "absolute", left, top, width, height: 24, background: "#eee", zIndex: 5, display: "block", font: "13px sans-serif" })
  return <main style={{ position: "relative", height: 420, font: "13px/22px sans-serif" }}>
    <div role="menu" style={{ position: "absolute", left: 16, top: 16, width: 110, height: 196, background: "#fff", zIndex: 4 }} />
    <button id="ov-button" style={at(26, 22)}>Price</button>
    <a id="ov-link" href="#rating" style={at(26, 60)}>Rating</a>
    <div id="ov-menuitem" role="menuitem" tabIndex={-1} onClick={() => {}} style={at(26, 98)}>Newest</div>
    <ul style={{ listStyle: "none", margin: 0, padding: 0 }}><li id="ov-li" onClick={() => {}} style={at(26, 136)}>Oldest</li></ul>
    <div role="menu" style={{ position: "absolute", left: 140, top: 16, width: 64, padding: 8, background: "#fff", zIndex: 9 }}>
      <div id="ov-deep" role="menuitem" tabIndex={-1}>Latest</div>
      <div id="ov-icon" role="menuitem" tabIndex={-1}>★</div>
    </div>
    <button id="pictured" style={{ position: "absolute", left: 300, top: 40, width: 90, height: 24 }}>Buy</button>
    <div style={{ position: "absolute", left: 290, top: 30, width: 110, height: 44, background: "#48c", zIndex: 6 }} />
    <button id="under" style={{ position: "absolute", left: 300, top: 120, width: 90, height: 24 }}>Send</button>
    <div role="dialog" aria-label="Notice" style={{ position: "absolute", left: 270, top: 90, width: 220, height: 100, background: "#ddd", zIndex: 6 }}>
      <p style={{ margin: 0 }}>Send</p><button id="dismiss" style={{ position: "absolute", left: 30, top: 30, width: 90, height: 24 }}>Dismiss</button></div>
    <button id="pay" aria-haspopup="dialog" style={{ position: "absolute", left: 300, top: 220 }} onClick={() => setTimeout(() => setLate(true), 800)}>Pay</button>
    {late && <div role="dialog" aria-label="Confirm" style={{ position: "absolute", left: 300, top: 260, background: "#ddd" }}><button>Confirm</button></div>}
    {/* After the menu in the page, as what a menu lies over mostly is: Chromium answers a hit test with these. */}
    {Array.from({ length: 18 }, (_, i) => <p key={i} style={{ margin: 0 }}>Words of the page that lie under the open menu, line after line of them.</p>)}
  </main>
}
// Every everyday kind of field. Those with `-off` are disabled.
function Kinds() {
  const row = { margin: "0 8px 6px 0", display: "inline-block", verticalAlign: "top" }
  const inputs = [["number", "Quantity", "2"], ["date", "Arrival", "2027-03-05"], ["time", "Pickup", "09:30"], ["month", "Card expiry", "2027-03"],
    ["range", "Volume", "4"], ["search", "Find", "lamp"], ["tel", "Phone", "555 0100"], ["email", "Email", "a@example.com"],
    ["url", "Website", "https://example.com"], ["file", "Receipt", undefined], ["color", "Shade", "#336699"]]
  return <main style={{ font: "13px sans-serif" }}>
    {inputs.map(([type, name, value]) => <label key={type} style={row}>{name} <input id={"k-" + type} type={type} defaultValue={value} style={{ width: type === "file" ? 190 : 140 }} /></label>)}
    {["number", "date", "email", "file"].map((type) => <label key={type} style={row}>{type} off <input id={"k-" + type + "-off"} type={type} disabled style={{ width: type === "file" ? 190 : 120 }} /></label>)}
    <div id="k-switch" role="switch" aria-checked="true" aria-label="Alerts" tabIndex={0} style={row}>on</div>
    <button id="k-switch-off" role="switch" aria-checked="false" disabled style={row}>Sound</button>
    <div id="k-spin" role="spinbutton" aria-label="Guests" aria-valuenow="3" aria-valuemin="1" aria-valuemax="9" tabIndex={0} style={row}>3</div>
    <div id="k-textbox" role="textbox" aria-label="Comment" contentEditable suppressContentEditableWarning style={{ ...row, border: "1px solid", width: 160 }}>Hi</div>
    <details style={row}><summary id="k-summary">More options</summary>Hidden words</details>
    <div role="tablist" style={row}><button id="k-tab" role="tab" aria-selected="true">Details</button><button id="k-tab2" role="tab" aria-selected="false">Reviews</button></div>
    <span style={row}><input id="k-check" type="checkbox" style={{ position: "absolute", opacity: 0 }} /><label htmlFor="k-check" style={{ border: "1px solid", padding: 4 }}>Insure it</label></span>
    <span style={row}><input id="k-radio" type="radio" name="k" style={{ position: "absolute", opacity: 0 }} /><label htmlFor="k-radio" style={{ border: "1px solid", padding: 4 }}>Express</label></span>
    <span style={row}><input type="checkbox" disabled /> <label>Gift off</label></span>
    <label style={row}>Colour <select id="k-select" size="3"><option>Red</option><option>Green</option><option>Blue</option></select></label>
  </main>
}
createRoot(document.getElementById("root")).render(p.get("kinds") ? <Kinds /> : p.get("over") ? <Over /> : <App />)
if (p.get("moving")) { const b = document.createElement("canvas"); b.width = 600; b.height = 160; setTimeout(() => (document.getElementById("top") ?? document.body).append(b), 200); const c = b.getContext("2d"); let f = 0; const go = () => { f++; for (let i = 0; i < 40; i++) { c.fillStyle = `hsl(${(f * 3 + i * 20) % 360} 80% 50%)`; c.fillRect((i * 57 + f * 5) % 600, (i * 31 + f * 3) % 300, 60, 40) } ; requestAnimationFrame(go) }; go() }
let frames = 0; const count = () => { frames++; requestAnimationFrame(count) }; if (p.get("frames")) { count(); setInterval(() => { log({ type: "frames", n: frames }); frames = 0 }, 1000) }
if (p.get("tone")) { const a = new AudioContext(), o = a.createOscillator(), g = a.createGain(); g.gain.value = 0.002; o.frequency.value = Number(p.get("tone")); o.connect(g).connect(a.destination); o.start(); a.resume(); log({ type: "audio", state: a.state }); setTimeout(() => log({ type: "audio", state: a.state }), 1000) }
log({ type: "ready", elements: document.querySelectorAll("*").length }); setTimeout(() => log({ type: "elements", n: document.querySelectorAll("*").length }), 300)
if (p.get("later")) { const at = (s, f, n) => setTimeout(() => { f(); log({ type: "did " + n }) }, s * 1000), m = () => document.getElementById("moving")
  at(Number(p.get("later")), () => (m().textContent = "changed words"), "words"); at(Number(p.get("later")) + 3, () => { const d = document.createElement("ul"); d.innerHTML = "<li>one</li><li>two</li><button>More</button>"; m().append(d) }, "added")
  at(Number(p.get("later")) + 6, () => (document.querySelector("h1").style.color = "red"), "colour") }
if (p.get("clock")) { let i = 0; setInterval(() => { i++; document.querySelector("h1").textContent = "Lamp shop " + i; document.querySelector("h1").style.color = i % 2 ? "red" : "blue"; log({ type: "did " + i }) }, Number(p.get("clock")) * 1000) }
