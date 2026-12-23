// What every page of the pretend places shares. Everything a visitor typed goes through esc on its way out.
const marks: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }
export const esc = (text: string) => text.replace(/[&<>"']/g, (c) => marks[c]!)
export const price = (cents: number) => `$${(cents / 100).toFixed(2)}`

export type Place = { name: string; kind: string; home: string; nav: [path: string, words: string][] }
export const shopPlace: Place = {
  name: "Tallowmere",
  kind: "shop",
  home: "/",
  nav: [["/", "Lamps"], ["/help", "Help"], ["/sign-in", "Sign in"], ["/basket", "Basket"]],
}

export type Layout = { title: string; body: string; place?: Place; count?: number; script?: string; head?: string }

export function layout(o: Layout): string {
  const place = o.place ?? shopPlace
  const nav = place.nav.map(([path, words]) => `<a href="${path}">${words}${path === "/basket" && o.count ? ` (${o.count})` : ""}</a>`).join("")
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)} · ${place.name}</title>
<link rel="stylesheet" href="/style.css">
<link rel="icon" href="/icon.svg">
${o.head ?? ""}${o.script ? `<script src="${o.script}" defer></script>` : ""}
</head>
<body class="${place.kind}">
<header class="top"><a class="brand" href="${place.home}">${place.name}</a><nav aria-label="Main">${nav}</nav></header>
<main>
${o.body}
</main>
<footer>${place.name} is a pretend ${place.kind} on this computer. Nothing here is real, and the people are made up.</footer>
</body>
</html>`
}
