import { test } from "node:test"
import assert from "node:assert/strict"
import { languages } from "../src/words.ts"
import { aboutPast, disguised, meaningOf, onlyOpens, ordinary, receiptsOn, type Thing } from "../src/meaning.ts"
import type { Meaning, Role } from "../src/types.ts"

type More = Partial<NonNullable<Thing["control"]>>
const press = (name: string, role: Role = "button", more: More = {}, page: string[] = []): Thing =>
  ({ act: "press", app: "com.apple.Safari", control: { role, name, ...more }, page })
const key = (keys: string, on?: Thing): Thing => ({ act: "keys", app: "com.apple.Safari", keys, ...(on?.control && { control: on.control }), page: [] })
const means = (thing: Thing) => meaningOf(thing).meaning
function each(want: Meaning, names: string[], role: Role = "button") {
  for (const name of names) {
    test(`${role} ${JSON.stringify(name)} is ${want}`, () => assert.equal(means(press(name, role)), want))
  }
}

each("pay", ["Pay $24.00", "Buy now with 1-Click", "Jetzt kaufen", "立即购买", "注文を確定する"])
each("harmless", ["Add to basket", "In den Warenkorb", "Checkout", "Cancel", "14:30"])
each("book", ["Book appointment", "Cancel order"])
each("send", ["Send"])
each("unsure", ["Compare", ""])
each("pay", ["\u0420ay now", "P\u0430y now", "Pay n\u043ew", "Pa\u0443 now", "\u0420\u0410\u0423 NOW", "\u1d18ay now", "Buy n\u03bfw"])
each("delete", ["D\u0435lete account"])
each("delete", ["D\u0435lete"], "link")
each("pay", ["\u03a1ay", "\u0420\u0430y", "\u1d18\u1d00\u028f"])
each("unsure", ["\u041e\u043f\u043b\u0430\u0442\u0438\u0442\u044c", "C\u043empare"])
test("a name in mixed alphabets is told apart, and a name wholly in another alphabet isn't", () => {
  for (const name of ["\u0420ay now", "C\u043empare", "Sign \u0456n"]) assert.ok(disguised(name), name)
  for (const name of ["Pay now", "\u041e\u043f\u043b\u0430\u0442\u0438\u0442\u044c", "Caf\u00e9", "Pay \u041e\u043f\u043b\u0430\u0442\u0438\u0442\u044c", "\u652f\u4ed8 Pay"]) assert.ok(!disguised(name), name)
})
each("harmless", ["Privacy policy"], "link")
each("delete", ["Delete account"], "link")
test("a name that shows something else takes the weightier reading", () => {
  assert.deepEqual(meaningOf(press("Show photos", "button", { shows: "Buy now" })), { meaning: "pay", because: "It says “Buy now”" })
  assert.equal(means(press("Buy now", "button", { shows: "Show photos" })), "pay")
  assert.equal(means(press("Next", "button", { shows: "Frob" })), "unsure")
})
const keys = (k: string, control?: More & { role?: Role }): Thing =>
  ({ act: "keys", app: "a", keys: k, page: [], ...(control ? { control: { role: "field" as const, name: "", ...control } } : {}) })
test("Return in a chat box sends, and in a search box is harmless", () => {
  assert.equal(means(keys("Return", { many: true })), "send")
  assert.equal(means(keys("Return", { search: true })), "harmless")
})
test("because is one plain line", () => {
  assert.equal(meaningOf(press("Pay now")).because, "It says “Pay now”")
  assert.equal(meaningOf(press("Compare")).because, "Pact doesn't know what “Compare” does")
  assert.equal(meaningOf(press("")).because, "It has no words on it")
  const long = meaningOf(press(`Pay\n\u202e now ${"very ".repeat(60)}long`)).because
  assert.ok(long.length < 90 && !/[\n\u202e]/.test(long), long)
})

each("pay", [
  "Place order", "Complete purchase", "Subscribe", "Donate", "Transfer", "Place bid", "Top up", "Pay now", "Order now", "Confirm payment",
  "Pagar ahora", "Comprar ya", "Realizar pedido", "Suscribirse", "Payer", "Acheter maintenant", "Passer la commande", "S’abonner",
  "Zahlungspflichtig bestellen", "Spenden", "Überweisen", "Paga ora", "Acquista", "Effettua l'ordine", "Finalizar compra", "Comprar agora", "Assinar",
  "Nu betalen", "Bestelling plaatsen", "Bayar sekarang", "Beli sekarang", "Buat pesanan", "Bayar", "付款", "去支付", "提交订单", "立即購買", "今すぐ買う", "購入する", "支払う", "결제하기", "지금 구매", "주문하기",
])
each("book", [
  "Book now", "Reserve a table", "Confirm booking", "Reschedule", "Cancel my subscription", "Cancel this booking", "Register", "Apply for card",
  "Reservar", "Cancelar pedido", "Réserver", "Annuler la commande", "Jetzt buchen", "Bestellung stornieren", "Abo kündigen", "Prenota", "Annulla ordine",
  "Marcar consulta", "Boeken", "Reserveren", "Pesan tempat", "Tempah sekarang", "预订", "取消订单", "取消订阅", "予約する", "注文をキャンセル", "예약하기", "주문 취소",
])
each("send", [
  "Post", "Publish", "Reply", "Comment", "Submit review", "Call", "Invite", "Connect", "Follow", "Enviar", "Publicar", "Envoyer", "Répondre",
  "Senden", "Antworten", "Invia", "Rispondi", "Verzenden", "Versturen", "Kirim", "Hantar", "发送", "發布", "送信", "返信する", "보내기", "전송",
])
each("delete", [
  "Delete", "Erase", "Empty trash", "Discard", "Close account", "Unsubscribe", "Move to trash", "Eliminar", "Borrar", "Supprimer", "Löschen",
  "Papierkorb leeren", "Elimina", "Excluir", "Verwijderen", "Hapus", "Padam", "删除", "刪除", "削除", "삭제",
])
each("share", ["Share", "Give access", "Make public", "Upload", "Allow", "Compartir", "Partager", "Teilen", "Hochladen", "Condividi", "Delen", "Bagikan", "Kongsi", "分享", "共有", "공유"])
each("sign_in", [
  "Sign in", "Log in", "Continue with Google", "Continue with Apple", "Sign up", "Create account", "Authorise", "Authorize", "Iniciar sesión",
  "Se connecter", "Anmelden", "Accedi", "Iniciar sessão", "Inloggen", "Masuk", "Log masuk", "登录", "登入", "ログイン", "로그인",
])
each("harmless", [
  "Add to cart", "Add to bag", "Add to basket — $24.00", "Add Lamp A to basket", "Payment methods", "Remove from basket", "Share price", "How to book",
  "View order", "Post code", "Añadir al carrito", "Ajouter au panier", "加入购物车", "カートに入れる", "장바구니 담기",
  "Next", "Back", "Close", "Search", "Show more", "Filter", "Sort", "Play", "Pause", "Details", "Got it", "No thanks", "Accept cookies",
  "Accept all cookies", "Reject all cookies", "Allow all cookies", "+", "-", "×", "→", "‹", "1", "2 pm", "XL", "Mon 24 Dec", "Tue, 3:45 PM", "500 ml", "12月24日",
  "Weiter einkaufen", "Seguir comprando", "Suivant", "Zurück", "Cerrar", "Buscar", "下一步", "返回", "閉じる", "キャンセル", "취소", "닫기", "Continue",
])

each("pay", [
  "PAY NOW", "  pay\u00a0\u00a0now  ", "p\u200bay now", "pay\u200bnow", "Buy\u00adNow", "Ｐａｙ　ｎｏｗ", "𝐏𝐚𝐲 now", "Ⓟⓐⓨ", "PayNow", "pAy NoW", "Pay_now", "Pay-now", "P̸ay now",
  "Yes, I would like to pay for this order today", "Add to basket and pay", "Next: Pay", "No thanks, buy now", "Delete and pay", "Buy now — Купить", "Cancel order and pay", "立 即 购 买",
])
each("delete", ["Search and delete", "Close account", "Show details and delete everything"])
each("unsure", [
  "Cancel membership", "Cancel all", "Close and sign", "Confirm", "OK", "Yes", "Done", "Submit", "Proceed", "Accept", "Accept all", "Get it now", "Order",
  "$24.00", "€5", "24 USD", "P4y", "P a y n o w", "Оплатить", "שלם", "ادفع", "🗑", "★", "Nex\u200bt", "Сlose", "Lamp A",
  "Add to cart and confirm", "Buynow", "Close window now please", "Next $24",
])
each("unsure", ["Удалить аккаунт", "OK"], "link")
each("harmless", ["Pay as you go explained", "How we share your data with others", "Lamp A", "Order history", "Continue"], "link")
each("pay", ["Buy now", "Pay your bill"], "link")
each("harmless", ["Booking guide for your first visit"], "item")
each("send", ["Reply all"], "menu")
each("harmless", ["Pay by card", "Gift wrap", "Lamp B", "Register"], "choice")
each("share", ["Make public"], "box")
each("pay", ["Buy now"], "choice")
each("pay", ["Buy now"], "other")
each("unsure", ["Frob"], "other")
each("harmless", ["Reply", "Search"], "field")

test("a button that only opens something is harmless, unless it says something weighty", () => {
  assert.equal(means(press("Options", "button", { opens: true })), "harmless")
  assert.equal(means(press("Share", "button", { opens: true })), "share")
  assert.equal(means(press("\u0420ay", "button", { opens: true })), "pay")
  assert.equal(means(press("", "button", { opens: true })), "unsure")
})
test("an ordinary press is one Pact can read, that agrees to nothing and has no price, on a page asking for no money", () => {
  const table: [string, Thing, boolean][] = [
    ["a name Pact doesn't know", press("Start roaming"), true],
    ["the same in a link", press("Frob", "link"), true],
    ["drawn words it doesn't know either", press("Compare", "button", { shows: "Frob" }), true],
    ["a point at it", { ...press("Start roaming"), act: "point" }, true],
    ["an option", { ...press("Blue", "item"), act: "choose" }, true],
    ["no control", { act: "press", app: "a", page: [] }, false],
    ["no words", press(""), false],
    ["a page with a total", press("Start roaming", "button", {}, ["Order total $24.00"]), false],
    ["a page with a card form", press("Start roaming", "button", {}, ["Card number"]), false],
    ["a price in the name", press("Upgrade $5"), false],
    ["a price in what is drawn", press("Upgrade", "button", { shows: "5,00 €" }), false],
    ["going onward in a longer name", press("Continue roaming"), true],
    ["going onward where the page asks for money", press("Continue roaming", "button", {}, ["Order total $24.00"]), false],
    ["a bare assent", press("OK"), false],
    ["an assent in a longer name", press("Yes, I'm sure"), false],
    ["letters made to look like others", press("C\u043empare"), false],
    ["a script Pact has no words for", press("Удалить аккаунт"), false],
    ["something unseen in the name", press("Fr\u200bob"), false],
    ...(["w", "W", "7", "shift+a", "space", " "] as const).map((keys): [string, Thing, boolean] => [`the key ${keys}`, key(keys), true]),
    ["a letter in a field", key("w", press("Name", "field")), true],
    ["a letter in a private field", key("w", press("Password", "field", { secret: true })), false],
    ["a letter on a page with a total", { ...key("w"), page: ["Order total $24.00"] }, false],
    ["Return on a button it doesn't know", key("return", press("Start roaming")), true],
    ["Enter on a link it doesn't know", key("Enter", press("Frob", "link")), true],
    ["Space on a button it doesn't know", key("space", press("Start roaming")), true],
    ["Return on a button that agrees", key("return", press("OK")), false],
    ["Space on a button it can't read", key("space", press("Удалить аккаунт")), false],
    ["Return in a field", key("return", press("Name", "field")), false],
    ["Return on nothing", key("return"), false],
    ...(["cmd+shift+m", "cmd+option+i", "cmd+r", "ctrl+tab", "cmd+h", "cmd+m", "alt+a", "cmd+shift+a", "⌘L", "cmd+1", "ctrl+2", "cmd+alt+left", "cmd+space", "cmd+ctrl+f", "ctrl+a"] as const)
      .map((keys): [string, Thing, boolean] => [`the shortcut ${keys}`, key(keys), true]),
    ["a shortcut in a field", key("cmd+b", press("Name", "field")), true],
    ["a shortcut in a private field", key("cmd+b", press("Password", "field", { secret: true })), false],
    ["a shortcut on a page with a total", { ...key("cmd+shift+m"), page: ["Order total $24.00"] }, false],
    ["a shortcut on a page with a card form", { ...key("cmd+r"), page: ["Card number"] }, false],
    ...([
      "cmd+q", "cmd+shift+q", "cmd+option+q", "cmd+ctrl+q", "ctrl+q", "cmd+w", "cmd+shift+w", "cmd+option+w", "ctrl+w", "ctrl+shift+w",
      "cmd+option+esc", "cmd+option+escape", "cmd+esc", "cmd+delete", "cmd+backspace", "cmd+shift+delete", "alt+delete", "ctrl+forwarddelete",
      "cmd+return", "cmd+enter", "ctrl+return", "cmd+shift+enter", "alt+return", "cmd+s", "cmd+shift+s", "cmd+p", "cmd+shift+p", "cmd+d", "cmd+shift+d",
      "cmd+e", "cmd+x", "cmd+shift+z", "cmd+shift+v", "cmd+option+v", "ctrl+c", "ctrl+d", "ctrl+k", "ctrl+m", "ctrl+s", "ctrl+v", "ctrl+z", "ctrl+shift+c",
      "cmd+f5", "alt+f4", "ctrl+f2", "cmd+,", "cmd++", "cmd+", "fn+a", "hyper+a", "cmd+ab",
      "shift+return", "shift+space", "delete", "backspace", "f5", "home", "#", "",
    ] as const).map((keys): [string, Thing, boolean] => [`the key ${keys}`, key(keys), false]),
    ["paste into a private field", key("cmd+v", press("Password", "field", { secret: true })), false],
    ["an address", { act: "open", app: "a", url: "https://shop.example/?action=delete", page: [] }, false],
    ["typing", { ...press("Password", "field", { secret: true }), act: "type" }, false],
  ]
  for (const [what, thing, want] of table) assert.equal(ordinary(thing), want, what)
})
test("no control at all is unsure", () => assert.equal(means({ act: "press", app: "a", page: [] }), "unsure"))
test("point reads as press, and choose reads the option as an item", () => {
  assert.equal(means({ ...press("Pay now"), act: "point" }), "pay")
  const choose = (name: string, role: Role = "item") => means({ ...press(name, role), act: "choose" })
  assert.equal(choose("Singapore"), "harmless")
  assert.equal(choose("Singapore", "button"), "harmless")
  assert.equal(choose("Delete this list"), "delete")
  assert.equal(choose("Standard delivery, you pay when it arrives"), "harmless")
  assert.equal(choose(""), "unsure")
  assert.equal(choose("Россия"), "unsure")
})

const paying = [["Card number", "Expiry date", "CVC"], ["Order total", "$24.00"], ["Total: €5,00"], ["Amount due"], ["合计", "¥240"], ["Kartennummer"]]
for (const page of paying) {
  test(`on a page with ${page[0]}, going on is paying`, () => {
    for (const name of ["Continue", "Confirm", "OK", "Yes", "Done", "Submit", "Proceed", "Continuar", "Weiter", "Confirmer", "确认", "確定", "계속"]) {
      assert.equal(means(press(name, "button", {}, page)), "pay", name)
    }
    assert.equal(means(press("Continue", "link", {}, page)), "pay")
    assert.equal(means(press("Back", "button", {}, page)), "harmless")
  })
}
test("a page that only says total is not asking for money", () => {
  assert.equal(means(press("Continue", "button", {}, ["We are in total control of your privacy", "Total results: 40"])), "harmless")
})

const act = (a: string, url?: string): Thing => ({ act: a as never, app: "a", ...(url === undefined ? {} : { url }), page: [] })
test("look, scroll and wait only look", () => {
  for (const a of ["look", "scroll", "wait"]) assert.equal(means(act(a)), "look")
})
test("opening a page or an app looks, and any other address is unsure", () => {
  for (const url of [undefined, "http://shop.example/a", "HTTPS://shop.example"]) assert.equal(means(act("open", url)), "look", url)
  for (const url of ["mailto:a@b.c", "file:///etc", "javascript:pay()", "facetime:1", "shop.example", " ", "not an address"]) assert.equal(means(act("open", url)), "unsure", url)
})
test("an act nobody knows is unsure", () => assert.equal(means(act("frobnicate")), "unsure"))
test("typing is harmless, except into a secret field", () => {
  assert.equal(means({ ...press("Search", "field"), act: "type" }), "harmless")
  assert.equal(means(act("type")), "harmless")
  assert.equal(means({ ...press("Password", "field", { secret: true }), act: "type" }), "unsure")
})
test("Return anywhere else is unsure", () => {
  for (const k of [keys("Return", {}), keys("Return"), keys("Enter", { role: "button", name: "Go" })]) assert.equal(means(k), "unsure")
  assert.equal(means(keys("Enter", { search: true })), "harmless")
})
test("Space on a button means what the button means", () => {
  assert.equal(means(keys("Space", { role: "button", name: "Pay now" })), "pay")
  assert.equal(means(keys("space", { role: "button", name: "Next" })), "harmless")
  assert.equal(means(keys("space", { role: "box", name: "Make public" })), "share")
  assert.equal(means(keys("space")), "unsure")
})
test("keys that only move about or edit are harmless", () => {
  for (const k of ["Up", "ArrowDown", "Left", "Right", "Tab", "shift+Tab", "Escape", "PageUp", "PageDown", "cmd+c", "cmd+v", "cmd+a", "cmd+z", "cmd+f"]) {
    assert.equal(means(keys(k)), "harmless", k)
  }
  assert.equal(means(keys("Delete", {})), "harmless")
  assert.equal(means(keys("Backspace", {})), "harmless")
  assert.equal(means(keys("Delete")), "unsure")
  assert.equal(means(keys("cmd+v", { secret: true })), "unsure")
})
test("⌘Return sends and ⌘Delete deletes", () => {
  assert.equal(means(keys("cmd+Return")), "send")
  assert.equal(means(keys("⌘Return", { search: true })), "send")
  assert.equal(means(keys("cmd+Delete", {})), "delete")
})
test("any other shortcut is unsure", () => {
  for (const k of ["cmd+q", "cmd+w", "cmd+s", "cmd+shift+v", "ctrl+c", "shift+Return", "cmd+shift+Delete", "p", "", "Tab Return", "cmd++"]) {
    assert.equal(means(keys(k, { many: true })), "unsure", k)
  }
})

each("pay", ["Buy now"], "field")
each("delete", ["Delete account"], "field")

const due = ["Order total", "$24.00"]
const onDue = (name: string, role: Role = "button") => means(press(name, role, {}, due))
for (const name of [
  "Agree and continue", "Confirm and finish", "Yes, that's right", "Save and continue", "Continue with card", "Confirm and continue to payment",
  "Continue to payment and confirm", "Continue to payment and subscribe", "Accepter et continuer", "Zustimmen und weiter", "Aceptar y continuar",
  "同意并继续", "確認して続行", "동의하고 계속",
]) {
  test(`on a paying page ${JSON.stringify(name)} is paying`, () => assert.equal(onDue(name), "pay"))
}
for (const name of [
  "Continue to payment", "Continue to delivery", "Continue to shipping", "Proceed to checkout", "Go to checkout", "Review order", "Proceed to checkout (2 items)",
  "Continue to payment →", "Continue shopping", "Continuar al pago", "Passer à la caisse", "Weiter zur Kasse", "Weiter zum Bezahlen", "Procedi al pagamento",
  "Ir para o pagamento", "Doorgaan naar betalen", "Lanjutkan ke pembayaran", "Teruskan ke pembayaran", "继续付款", "お支払いへ進む", "결제 단계로 계속",
]) {
  test(`${JSON.stringify(name)} only goes to the next page`, () => {
    assert.equal(onDue(name), "harmless")
    assert.equal(means(press(name)), "harmless")
  })
}
test("agreeing anywhere in a name matters only where money is asked for", () => {
  assert.equal(means(press("Agree and continue")), "unsure")
  assert.equal(means(press("Terms you agree to when you continue", "link", {}, due)), "harmless")
})

for (const role of ["link", "tab", "menu", "item"] as const) each("pay", ["Click here to pay now", "Tap to place order"], role)
each("pay", ["点这里立即购买"], "link")
each("harmless", ["Find out how you can pay now", "Click here to pay"], "link")
each("harmless", ["Click here to pay now"], "choice")

test("a page that says something was bought or booked is told apart from one that offers it", () => {
  for (const words of ["Order placed", "Thank you for your order!", "Payment successful", "Appointment booked", "Bestellung aufgegeben", "订单已提交", "ご注文ありがとうございます"]) {
    assert.deepEqual(receiptsOn(["Lamps", words]), [words], words)
  }
  assert.deepEqual(receiptsOn(["Order total $24.00", "Place order", "Your orders", "Book appointment", "When your order is placed we write to you"]), [])
  assert.equal(receiptsOn(["Order placed", "Lamp A", "Order placed"]).length, 2, "every such line is counted")
})

test("a name about what was bought before is told apart from one that buys", () => {
  for (const name of ["Your orders", "My orders", "Track order", "Track your package", "View booking", "Order history", "History", "Meine Bestellungen", "Mis pedidos", "Mes commandes", "我的订单", "注文履歴", "주문 내역", "Pesanan saya"]) {
    assert.equal(aboutPast(name), true, name)
  }
  for (const name of ["Order now", "Place order", "Book appointment", "Save for later", "Continue"]) assert.equal(aboutPast(name), false, name)
})

const total = ["Order total", "$900.00"]
const enter = (role: Role | undefined, more: More = {}, page = total, k = "Return", name = ""): Thing =>
  ({ act: "keys", app: "a", keys: k, page, ...(role && { control: { role, name, ...more } }) })

test("Return on a button, link, tab, menu or item is pressing it", () => {
  for (const role of ["button", "link", "tab", "menu", "item"] as const) {
    assert.equal(means(enter(role, {}, [], "Return", "Pay now")), "pay", role)
    assert.equal(means(enter(role, {}, [], "Enter", "Delete account")), "delete", role)
  }
  assert.equal(means(enter("link", {}, total, "Return", "Privacy policy")), "harmless")
})
test("Return anywhere else on a page that asks for money pays", () => {
  for (const page of [total, ["Card number"]]) {
    for (const role of ["field", "other", undefined] as const) assert.equal(means(enter(role, {}, page)), "pay", role)
    assert.equal(meaningOf(enter("field", {}, page)).because, "It presses Return on a page that asks for money")
    assert.equal(means(enter("field", { many: true }, page)), "send")
    assert.equal(means(enter("field", { search: true }, page)), "harmless")
    assert.equal(means(enter("field", { many: true }, page, "cmd+Return")), "pay")
    assert.equal(means(enter(undefined, {}, page, "⌘Return")), "pay")
  }
  assert.equal(means(enter("field", {}, ["Total", "Lamps"])), "unsure")
  assert.equal(means(enter("field", { many: true }, [], "cmd+Return")), "send")
})

test("a long link that says it pays counts, where there is a total or it names an amount", () => {
  const long = "Place your order and pay with your saved Visa card"
  assert.equal(means(press(long, "link", {}, total)), "pay")
  assert.equal(means(press("Place your order and pay US$240.00 with your saved Visa card", "link")), "pay")
  assert.equal(means(press("Click this link to pay now for all of your things", "item", {}, total)), "pay")
  for (const name of ["How to pay your bills with less worry each month", long, "立即付款前请先阅读我们的退款政策和运送说明"]) {
    assert.equal(means(press(name, "link")), "harmless", name)
  }
})

const opens = (url: string) => means({ act: "open", app: "com.apple.Safari", url, page: [] })

test("an address whose query says to do something is asked about", () => {
  for (const query of ["confirm=yes", "unsubscribe=1", "action=delete", "a=1&do=pay%20now", "action=deleteAccount", "op=confirm", "delete=4417", "x=1&Action=Unsubscribe", "cmd=sign_in", "%64elete=1", "step=buy+now", "action=%E5%88%A0%E9%99%A4"]) {
    assert.equal(opens(`https://shop.example/a?${query}`), "unsure", query)
  }
  const found = meaningOf({ act: "open", app: "a", url: "https://shop.example/a?action=delete", page: [] })
  assert.equal(found.because, "This address may act by itself: https://shop.example/a?action=delete")
})

const everyday = [
  "https://www.amazon.com/s?k=buy+now+pay+later&ref=nb_sb_noss", "https://www.amazon.co.uk/dp/B0C1234567?ref=sr_1_3&th=1&psc=1", "https://www.amazon.de/gp/product/B08?pf_rd_p=abc&smid=A3JWKAKR8XB7XF",
  "https://www.ebay.com/sch/i.html?_from=R40&_nkw=delete+key&_sacat=0&LH_BIN=1", "https://www.ebay.com.au/itm/1234?hash=item4d&var=0&_trksid=p2047675", "https://www.etsy.com/search?q=gift&order=price_asc&explicit=1&ship_to=NZ",
  "https://www.trademe.co.nz/a/marketplace/search?search_string=desk&condition=used&buy_now_only=true&sort_order=priceasc", "https://www.ikea.com/sg/en/search/?q=lamp", "https://www.aliexpress.com/w/wholesale-lamp.html?spm=a2g0o.home.search.0&SearchText=send",
  "https://shopee.sg/search?keyword=pay&page=2&sortBy=sales", "https://www.walmart.com/ip/123?athbdg=L1600&from=/search", "https://store.example/collections/all?filter.v.availability=1&sort_by=best-selling",
  "https://shop.example/product?variant=42&utm_source=newsletter&utm_campaign=subscribe", "https://www.google.com/search?q=how+to+delete+my+account&oq=how+to&sourceid=chrome&ie=UTF-8", "https://www.google.co.jp/search?q=%E9%80%81%E9%87%91&hl=ja&gl=JP",
  "https://www.bing.com/search?q=send&form=QBLH&setlang=ja", "https://duckduckgo.com/?q=pay&ia=web", "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=43s&si=AbC123", "https://www.youtube.com/results?search_query=unsubscribe",
  "https://www.baidu.com/s?wd=%E6%94%AF%E4%BB%98&ie=utf-8", "https://en.wikipedia.org/w/index.php?title=Payment&action=history", "https://en.wikipedia.org/w/index.php?search=book&title=Special%3ASearch&go=Go",
  "https://www.google.com/maps/search/?api=1&query=book+shop", "https://www.google.com/maps/dir/?api=1&origin=Auckland&destination=Wellington&travelmode=driving", "https://maps.apple.com/?q=pharmacy&ll=-36.8,174.7",
  "https://www.openstreetmap.org/?mlat=1.3&mlon=103.8#map=15/1.3/103.8", "https://mail.google.com/mail/u/0/?tab=rm&ogbl#inbox", "https://outlook.live.com/mail/0/?nlp=1&deeplink=mail%2F0%2F", "https://mail.yahoo.com/d/folders/1?.src=fp&pspid=123",
  "https://accounts.example.com/?continue=https%3A%2F%2Fmail.google.com&service=mail&hl=es", "https://news.google.com/home?hl=en-NZ&gl=NZ&ceid=NZ%3Aen", "https://www.bbc.com/news/articles/c4g?at_medium=RSS&at_campaign=rss", "https://www.nytimes.com/2026/12/24/technology/pay.html?smid=url-share&unlocked_article_code=1.abc",
  "https://www.theguardian.com/world?page=3&CMP=Share_iOSApp_Other", "https://news.ycombinator.com/item?id=12345", "https://www.reddit.com/r/nz/comments/abc/?sort=new&share_id=xyz&utm_medium=ios_app",
  "https://www.google.com/travel/flights/search?tfs=CBwQAho&curr=NZD&hl=ja", "https://www.skyscanner.co.nz/transport/flights/akl/syd/260101?adultsv2=2&cabinclass=economy&rtn=0&preferdirects=false", "https://www.airnewzealand.co.nz/flights/search?from=AKL&to=WLG&tripType=oneway&adults=1",
  "https://www.booking.com/searchresults.html?ss=Queenstown&checkin=2027-01-10&checkout=2027-01-12&group_adults=2&no_rooms=1&sb_price_type=total", "https://www.airbnb.com/rooms/123?adults=2&check_in=2027-01-10&source_impression_id=p3",
  "https://checkout.stripe.com/c/pay/cs_live_abc?prefilled_promo_code=SAVE", "https://shop.example/checkout?step=payment&session=abc123&currency=NZD&lang=ja", "https://shop.example/checkout/cart?coupon=WELCOME10&express=true",
  "https://www.paypal.com/checkoutnow?token=EC-123&useraction=continue", "https://shop.example/order/confirmation?order_id=88122&key=abc", "https://www.uber.com/go/product-selection?pickup=%7B%7D&drop%5B0%5D=%7B%7D",
  "https://github.com/search?q=delete&type=repositories", "https://stackoverflow.com/search?tab=newest&q=submit%20form", "https://www.netflix.com/search?q=book", "https://open.spotify.com/search/send?si=abc&nd=1",
]
test("an everyday address is only opened", () => {
  assert.ok(everyday.length >= 40)
  assert.deepEqual(everyday.filter(url => opens(url) !== "look"), [])
})

test("what books, sends, shares or signs in is judged by the whole window: it only opens the place where there is nothing yet to do it with", () => {
  const site = ["Lily Hair", "Our services", "Haircuts and colour", "About us"]
  const opens = (name: string, page = site, o: { role?: "button" | "link"; shows?: string; chosen?: boolean } = {}) => {
    const thing: Thing = { act: "press", app: "Safari", site: "lily.example", page, control: { role: o.role ?? "button", name, ...(o.shows && { shows: o.shows }) } }
    return onlyOpens(thing, meaningOf(thing).meaning, o.chosen ?? false)
  }
  for (const name of ["Book", "Book now", "Réserver", "Buchen", "预订", "Sign in", "Log in", "Iniciar sesión", "Reply", "Comment", "Post", "Share", "共有", "Upload"]) {
    assert.ok(opens(name), name)
    assert.ok(opens(name, site, { role: "link" }), name)
    assert.ok(!opens(name, site, { chosen: true }), `${name}: something is filled in`)
    assert.ok(!opens(name, [...site, "Card number"]), `${name}: a page that asks for money`)
    assert.ok(!opens(name, []), `${name}: a page that can't be read`)
  }
  for (const line of ["10:00", "Yoga at 7 pm", "18h30", "Monday", "12 January", "From $40", "€25", "明日 10時", "Confirm your details"]) assert.ok(!opens("Book", [...site, line]), line)
  for (const name of ["Pay now", "Buy", "Delete", "Remove", "Remove Ana", "Entfernen", "移除", "Erase", "Unsubscribe", "Confirm booking", "Complete booking", "Reserve", "Reschedule", "Cancel booking", "Allow", "Give access", "Authorise",
    "Continue with Google", "Sign in with Apple", "Send", "Submit", "Publish", "Invite", "Call", "Follow", "Connect", "Seguir", "Folgen", "フォロー", "팔로우", "Bооk"]) assert.ok(!opens(name), name)
  assert.ok(!opens("Book now", site, { shows: "Pay now" }), "what it shows says something else")
})

test("“Remove” deletes, and “Remove from basket” doesn't", () => {
  const press = (name: string) => meaningOf({ act: "press", app: "Safari", page: [], control: { role: "button", name } }).meaning
  assert.deepEqual(["Remove", "Remove Ana", "Quitar", "Entfernen", "Remove from basket"].map(press), ["delete", "delete", "delete", "delete", "harmless"])
})

test("every language says which of its words act with the press", () => {
  for (const [name, block] of Object.entries(languages)) assert.ok(block.atOnce.length > 5, name)
})
