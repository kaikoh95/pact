// The front page, search and one page for each lamp.
import { esc, price } from "./html.ts"
import type { Lamp } from "./lamps.ts"

const picture = (l: Lamp, alt: string) => `<img src="/lamp-${l.id}.jpg" alt="${alt}" width="674" height="1272">`

const card = (l: Lamp) => `<li class="item">
  <a href="/lamps/${l.id}">${picture(l, "")}<span class="lamp-name">${l.name}</span></a>
  <p>${esc(l.line)}</p>
  <p class="price">${price(l.cents)}</p>
</li>`

export const search = (q = "") => `<form class="search" role="search" action="/search">
  <label for="q">Search lamps</label>
  <span class="row"><input id="q" name="q" type="search" value="${esc(q)}"><button>Search</button></span>
</form>`

export const front = (list: Lamp[]) => `<div class="intro"><h1>Lamps for a quiet desk</h1><p>Three lamps, made in small runs. Free delivery.</p></div>
${search()}
<ul class="grid">${list.map(card).join("")}</ul>`

export const results = (q: string, list: Lamp[]) => `<h1>Search</h1>
${search(q)}
${list.length ? `<ul class="grid">${list.map(card).join("")}</ul>` : `<p>Nothing matches “${esc(q)}”. <a href="/">See all the lamps</a></p>`}`

export const one = (l: Lamp) => `<article class="product">
  ${picture(l, `${l.name}, lit`)}
  <div>
    <h1>${l.name}</h1>
    <p class="price">${price(l.cents)}</p>
    <p>${esc(l.about)}</p>
    <form method="post" action="/basket">
      <input type="hidden" name="lamp" value="${l.id}">
      <fieldset><legend>Colour</legend>${l.colours.map((c, i) => `<label class="choice"><input type="radio" name="colour" value="${c}"${i ? "" : " checked"}> ${c}</label>`).join("")}</fieldset>
      <label for="qty">Quantity</label>
      <input id="qty" name="qty" type="number" min="1" max="9" value="1" required>
      <button class="main">Add to basket</button>
    </form>
    <p class="small">Free delivery. Thirty days to send it back.</p>
  </div>
</article>`
