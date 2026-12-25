// The email of a Pact invitation. One layout, and each kind's own fixed words: nothing a
// caller writes reaches it but their own account name, an amount and the code in the link.
const escape = (text: string) => text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

/** "$100.00", or "NZ$100.00": cents are hundredths of any currency, as in Pact. */
export function amount(cents: number, currency: string) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    currencyDisplay: "symbol",
  }).format(cents / 100)
}

/** A name as a person may read it: no control or direction characters, 60 at most. */
export function shown(name: unknown) {
  if (typeof name !== "string") return ""
  return [
    ...name.replace(
      /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu,
      "",
    ),
  ].slice(0, 60).join("").trim()
}

/** Each kind of invitation: where its link lands in the portal, and its words.
 *  {name} is the sender's account name and {amount} the amount it is about. */
export const kinds = {
  second: {
    fragment: "second",
    subject: "{name} asks for your second yes on Pact",
    heading: "{name} asks for your second yes",
    body: "{name} uses Pact, an app that does things on a Mac and asks before it pays. For purchases over {amount}, {name} wants you to say yes as well, after they have.",
    preview: "For purchases over {amount}, {name} wants you to say yes as well.",
    button: "Accept",
    small:
      "You\u2019ll sign in, or create an account, with this email address. Only this address can accept. The link works for 7 days. Don\u2019t know {name}? Ignore this email and nothing happens.",
  },
} as const
export type Kind = keyof typeof kinds
export const isKind = (kind: unknown): kind is Kind => typeof kind === "string" && Object.hasOwn(kinds, kind)

export function invitation(
  o: {
    kind: Kind
    name: string
    cents: number
    currency: string
    portal: string
    code: string
  },
) {
  const words = kinds[o.kind], sum = amount(o.cents, o.currency)
  const link = `${o.portal}/portal/#${words.fragment}=${o.code}`
  const fill = (line: string, bold = false) =>
    escape(line).replace(
      /\{(name|amount)\}/g,
      (_, what) => what === "name" ? escape(o.name) : bold ? `<b class="ink" style="color:#2b2524;">${escape(sum)}</b>` : escape(sum),
    )
  const said = (line: string) =>
    line.replace(
      /\{(name|amount)\}/g,
      (_, what) => what === "name" ? o.name : sum,
    )
  const subject = said(words.subject)
  const text = `${said(words.heading)}

${said(words.body)}

${words.button}: ${link}

${said(words.small)}
`
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${fill(words.subject)}</title>
  <style>
    body, table, td, a { -webkit-text-size-adjust:100%; -ms-text-size-adjust:100% }
    table, td { mso-table-lspace:0; mso-table-rspace:0 }
    @media only screen and (max-width:480px) {
      .outer { padding:24px 12px !important }
      .inner { padding:26px 20px 26px !important }
      .title { font-size:24px !important; line-height:30px !important }
      .action { width:100% !important }
    }
    @media (prefers-color-scheme:dark) {
      .page { background-color:#141016 !important }
      .card { background-color:#251d27 !important; border-color:#3a303b !important }
      .ink { color:#f6eeec !important }
      .soft { color:#bdb0b5 !important }
      .foot { border-color:#3a303b !important }
    }
  </style>
</head>
<body class="page" style="margin:0;padding:0;background-color:#fdf6f3;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;mso-hide:all;">${fill(words.preview)}</div>
  <table role="presentation" class="page" width="100%" border="0" cellspacing="0" cellpadding="0" bgcolor="#fdf6f3">
    <tr><td align="center" class="outer" style="padding:36px 16px;font-family:Figtree,'Helvetica Neue',Helvetica,Arial,sans-serif;">
      <!--[if mso]><table role="presentation" width="440" align="center"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:440px;">
        <tr><td align="center" class="ink" style="padding:0 0 20px;color:#2b2524;font-size:22px;line-height:28px;font-weight:800;letter-spacing:-.4px;">Pact</td></tr>
        <tr><td align="center" class="card inner" bgcolor="#ffffff" style="padding:32px 34px 30px;border:1px solid #efe5e1;border-radius:24px;">
          <h1 class="ink title" style="color:#2b2524;margin:0 0 14px;font-size:26px;line-height:32px;letter-spacing:-.5px;font-weight:800;">${fill(words.heading)}</h1>
          <p class="soft" style="color:#675b5a;margin:0;font-size:16px;line-height:25px;">${fill(words.body, true)}</p>
          <table role="presentation" class="action" align="center" border="0" cellspacing="0" cellpadding="0" style="margin:24px auto 0;">
            <tr><td bgcolor="#ffc95c" align="center" style="border-radius:999px;mso-padding-alt:14px 36px;">
              <a href="${
    escape(link)
  }" style="display:block;padding:14px 36px;background-color:#ffc95c;border-radius:999px;font-size:16px;line-height:20px;color:#2b2524;text-decoration:none;font-weight:700;">${fill(words.button)}</a>
            </td></tr>
          </table>
          <div class="foot" style="margin-top:26px;border-top:1px solid #efe5e1;padding-top:18px;">
            <p class="soft" style="margin:0;color:#675b5a;font-size:14px;line-height:21px;">${fill(words.small)}</p>
          </div>
        </td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>
`
  return { subject, html, text }
}
