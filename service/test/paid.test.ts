// A pay press counts as paid unless the window afterwards shows a refusal or an error.
import assert from "node:assert/strict"
import { test } from "node:test"
import { notPaid, payRefused } from "../src/paid.ts"

test("a refusal or an error in the window means it was not paid, and nothing else does", () => {
  const cases: [shown: string, refused: boolean][] = [
    ["Checkout\n| Please fill in every line.\n3 button \"Pay now\"", true],
    ["| Your card was declined.", true],
    ["| The payment did not go through", true],
    ["| We couldn't process your payment", true],
    ["| Payment failed", true],
    ["| Something went wrong", true],
    ["| Invalid card number", true],
    ["| Thank you. Your order is placed.\n| Order total $24.00", false],
    ["| Lamp C\n| Order total\n| $31.00", false], // no receipt line, and still paid
    ["", false],
  ]
  for (const [shown, refused] of cases) assert.equal(payRefused(shown), refused, shown)
})

test("what the job says of it", () => {
  assert.equal(notPaid("$24.00", "shop.example"), "The payment of $24.00 at shop.example did not go through.")
  assert.equal(notPaid(undefined, "shop.example"), "The payment at shop.example did not go through.")
})
