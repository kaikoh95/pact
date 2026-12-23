import { test } from "node:test"
import assert from "node:assert/strict"
import { aboutPast, disguised, meaningOf, receiptsOn, type Thing } from "../src/meaning.ts"
import type { Meaning, Role } from "../src/types.ts"

type More = Partial<NonNullable<Thing["control"]>>
const press = (name: string, role: Role = "button", more: More = {}, page: string[] = []): Thing =>
  ({ act: "press", app: "com.apple.Safari", control: { role, name, ...more }, page })
const means = (thing: Thing) => meaningOf(thing).meaning
function each(want: Meaning, names: string[], role: Role = "button") {
  for (const name of names) {
    test(`${role} ${JSON.stringify(name)} is ${want}`, () => assert.equal(means(press(name, role)), want))
  }
}

// ---------- The plan's pins ----------

each("pay", ["Pay $24.00", "Buy now with 1-Click", "Jetzt kaufen", "立即购买", "注文を確定する"])
each("harmless", ["Add to basket", "In den Warenkorb", "Checkout", "Cancel", "14:30"])
each("book", ["Book appointment", "Cancel order"])
each("send", ["Send"])
each("unsure", ["Compare", ""])
// letters that only look Latin, here Cyrillic, Greek and small capitals: read also as what they look like
each("pay", ["\u0420ay now", "P\u0430y now", "Pay n\u043ew", "Pa\u0443 now", "\u0420\u0410\u0423 NOW", "\u1d18ay now", "Buy n\u03bfw"])
each("delete", ["D\u0435lete account"])
each("delete", ["D\u0435lete"], "link")
each("pay", ["\u03a1ay", "\u0420\u0430y", "\u1d18\u1d00\u028f"])
each("unsure", ["\u041e\u043f\u043b\u0430\u0442\u0438\u0442\u044c", "C\u043empare"]) // a name in another alphabet stays as it was, and a mixed one that says nothing weighty stays unsure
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

// ---------- Across the languages ----------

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

// ---------- Trying to fool it ----------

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
test("a name the person's Pact knows is harmless, but knowing never outweighs what it says", () => {
  const known = (name: string) => ["Compare", "Pay now", "Continue"].includes(name)
  assert.equal(meaningOf(press("Compare"), known).meaning, "harmless")
  assert.equal(meaningOf(press("Pay now"), known).meaning, "pay")
  assert.equal(meaningOf(press("Compare", "button", { shows: "Frob" }), known).meaning, "unsure")
  assert.equal(meaningOf(press("Continue", "button", {}, ["Card number"]), known).meaning, "pay")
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

// ---------- A page that is asking for money ----------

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

// ---------- Other acts ----------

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

// A site decides what role it claims. A whole weighty phrase counts, even where a single word would not.
each("pay", ["Buy now"], "field")
each("delete", ["Delete account"], "field")

// ---------- Agreeing, on a page that asks for money ----------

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

// ---------- Links that say it plainly ----------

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
