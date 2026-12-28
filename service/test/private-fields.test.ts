import assert from "node:assert/strict"
import { test } from "node:test"
import type { Control, Sight } from "../src/hand.ts"
import { asksPrivate, clean, hide, privateField, privateNames } from "../src/private-fields.ts"

const control = (name: string, more: Partial<Control> = {}): Control => ({ mark: name, role: "field", name, at: [0, 0, 10, 10], after: 0, ...more })

const named: [string, string[]][] = [
  ["password", ["Password", "Your PIN", "Contraseña", "Mot de passe", "Passwort", "Kennwort", "Parola d'accesso", "Senha", "Palavra-passe", "Wachtwoord",
    "Kata sandi", "Kata laluan", "密码", "密碼", "パスワード", "暗証番号", "비밀번호", "PASSCODE"]],
  ["card", ["Card number", "CVC", "CVV", "Expiry date", "Name on card", "Security code", "Número de tarjeta", "Numéro de carte", "Kartennummer",
    "Numero della carta", "Número do cartão", "Kaartnummer", "Nomor kartu", "Nombor kad", "卡号", "カード番号", "카드 번호"]],
  ["code", ["Verification code", "One-time code", "OTP", "Enter the 6-digit code", "Código de verificación", "Code de vérification", "Bestätigungscode",
    "Codice di verifica", "Código de verificação", "Verificatiecode", "Kode verifikasi", "Kod pengesahan", "验证码", "驗證碼", "認証コード", "인증번호"]],
  ["check", ["I'm not a robot", "Verify you are human", "CAPTCHA", "No soy un robot", "Je ne suis pas un robot", "Ich bin kein Roboter", "Non sono un robot",
    "Não sou um robô", "Ik ben geen robot", "Saya bukan robot", "我不是机器人", "私はロボットではありません", "로봇이 아닙니다"]],
]

test("a private field is known by its name, in twelve languages", () => {
  for (const [what, names] of named) for (const name of names) {
    assert.equal(privateField(control(name, what === "check" ? { role: "box" } : {})), what, name)
  }
})

test("other fields are not private, and neither is a button or a link that only speaks of one", () => {
  for (const name of ["Search", "Email", "Quantity", "Country", "Discount code", "Post code", "Gift card message", "Shipping address", "Pineapple", "Spinning wheel size", "Message"]) {
    assert.equal(privateField(control(name)), undefined, name)
  }
  assert.equal(privateField(control("Forgot password?", { role: "link" })), undefined)
  assert.equal(privateField(control("Change password", { role: "button" })), undefined)
  assert.equal(privateField(control("Add card number", { role: "button" })), undefined)
})

test("the Mac's own word for a password field is enough, and words beside a nameless field count", () => {
  assert.equal(privateField(control("", { secret: true })), "password")
  assert.equal(privateField(control("", { near: "Card number" })), "card")
  assert.equal(privateField(control("Expiry month", { role: "menu" })), "card")
})

test("a sign-in code and a pairing code are codes, and signing in by itself is not", () => {
  for (const words of ["Your sign-in code is shown below", "Enter this pairing code"]) assert.ok(asksPrivate(words), words)
  assert.ok(!asksPrivate("Sign in"))
})

test("the hands get the same names as patterns", () => {
  const matches = (name: string) => privateNames.some(pattern => new RegExp(pattern, "iu").test(name))
  for (const [what, names] of named) if (what !== "check") for (const name of names) assert.ok(matches(name), name)
  for (const name of ["Search", "Pineapple", "Shopping basket", "Post code"]) assert.ok(!matches(name), name)
})

test("card numbers in a page's words are hidden, by their check digit, and other numbers stay", () => {
  for (const words of ["4242 4242 4242 4242", "Your card 4242-4242-4242-4242 was used", "378282246310005", "６０１１　１１１１　１１１１　１１１７", "no. 4111.1111.1111.1111."]) {
    const [hidden] = hide([words])
    assert.doesNotMatch(hidden!.normalize("NFKC"), /\d{4}/, words)
    assert.match(hidden!, /••••/)
  }
  const split = hide(["Card", "4242", "4242", "4242", "4242", "Total"])
  assert.doesNotMatch(split.join(" "), /4242/)
  assert.deepEqual([split[0], split.at(-1)], ["Card", "Total"])
  for (const words of ["Order 4242 4242 4242 4241", "$1,234,567.00", "Call 64 21 123 4567", "Ref 1234567890123", "Lamp A $24.00"]) assert.deepEqual(hide([words]), [words])
})

test("what a window shows is cleaned before anything else sees it", () => {
  const sight: Sight = {
    window: { id: 1, app: "Safari", bundle: "s", title: "Pay 4242 4242 4242 4242", frame: [0, 0, 800, 600], front: true, url: "https://shop.example/pay?card=4242424242424242" },
    scale: 1, more: { up: false, down: false },
    controls: [control("Card number", { value: "4242 4242 4242 4242" }), control("CVC", { value: "987" }), control("Note", { value: "mine is 4111111111111111" }),
      control("Password", { value: "hunter2-secret", options: ["hunter2-secret"] })],
    words: ["987", "hunter2-secret", "Visa 4111 1111 1111 1111", "Total $24.00"],
  }
  const got = clean(sight)
  const text = JSON.stringify(got)
  for (const secret of ["4242", "987", "hunter2", "4111"]) assert.ok(!text.includes(secret), secret)
  assert.ok(got.words.includes("Total $24.00"))
  assert.equal(sight.controls[1]!.value, "987", "the one given is left as it was")
})

test("a line that goes takes its figure with it, and each other figure follows its own line", () => {
  const at = (line: number) => ({ line, at: [1, line, 1, 1] as [number, number, number, number] })
  const got = clean({
    window: { id: 1, app: "Safari", bundle: "com.apple.Safari", title: "Checkout", frame: [0, 0, 800, 600], front: true }, scale: 1, more: { up: false, down: false },
    controls: [{ mark: "1", role: "field", name: "Password", value: "90210-secret", at: [1, 1, 1, 1], after: 0 }],
    words: ["90210-secret", "Order total", "$24.00"],
    figures: [at(0), at(2)],
  })
  assert.deepEqual(got.words, ["Order total", "$24.00"])
  assert.deepEqual(got.figures, [{ line: 1, at: [1, 2, 1, 1] }])
})
