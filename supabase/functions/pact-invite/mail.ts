// The email of a Pact invitation. One layout, and each kind's own fixed words: nothing a
// caller writes reaches it but their own account name, an amount or their circle's name, and
// the code in the link. A plain invitation, which makes someone a friend, has neither amount nor name.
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

/** What Pact is, under every invitation, above the portal's own address. */
const about = "Pact is an app that does things on a Mac and asks before it pays."

/** Each kind of invitation: where its link lands in the portal, and its words.
 *  {name} is the sender's account name, {amount} the amount a second yes is about and
 *  {circle} the circle's name. "figure" is the line over the amount or the circle's name,
 *  which the mail shows large on its own. "plain" is both in one line, for the text. */
export const kinds = {
  second: {
    fragment: "second",
    subject: "{name} asks for your second yes on Pact",
    heading: "{name} asks for your second yes",
    body: "{name} uses Pact, an app that does things on a Mac and asks before it pays. For bigger purchases, {name} wants you to say yes as well, after they have.",
    figure: "Your yes is asked for purchases over",
    plain: "Your yes is asked for purchases over {amount}.",
    preview: "For purchases over {amount}, {name} wants you to say yes as well.",
    button: "Accept",
    small:
      "You\u2019ll sign in, or create an account, with this email address. Only this address can accept. The link works for 7 days. Don\u2019t know {name}? Ignore this email and nothing happens.",
  },
  circle: {
    fragment: "circle",
    subject: "{name} invites you to a circle on Pact",
    heading: "{name} invites you to their circle",
    body: "{name} uses Pact, an app that does things on a Mac and asks before it pays. A circle is a group whose Pacts work on things together, and every action is accountable.",
    figure: "The circle",
    plain: "The circle: {circle}",
    preview: "{name} invites you to their circle \u201c{circle}\u201d in Pact.",
    button: "Join the circle",
    small:
      "You\u2019ll sign in, or create an account, with this email address. Only this address can accept. To join you need Pact on a Mac, and {name} lets you in from theirs. The link works for 7 days. Don\u2019t know {name}? Ignore this email and nothing happens.",
  },
  friend: {
    fragment: "friend",
    subject: "{name} invites you to Pact",
    heading: "{name} invites you to Pact",
    body: "{name} uses Pact, an app that does things on a Mac and asks before it pays. Accept, and you are {name}\u2019s friend in Pact: they can let you in to watch or help with a job. Nothing is shared until then.",
    figure: "",
    plain: "",
    preview: "{name} invites you to Pact. Accept to be their friend there.",
    button: "Accept",
    small:
      "You\u2019ll sign in, or create an account, with this email address. Only this address can accept. The link works for 7 days. Don\u2019t know {name}? Ignore this email and nothing happens.",
  },
} as const
export type Kind = keyof typeof kinds
export const isKind = (kind: unknown): kind is Kind => typeof kind === "string" && Object.hasOwn(kinds, kind)

/** The sender's avatar, if their Mac names one of these. Its colours and its picture are
 *  fixed here: a caller chooses among them and never sends a colour or an address.
 *  White on each button is over 4.5 to 1. Without one, the button is Pact's warm yellow. */
export const avatars = {
  fire: { button: "#d23a1a", picture: "/assets/fire.webp" },
  water: { button: "#1f6fe0", picture: "/assets/water.webp" },
  grass: { button: "#3d8420", picture: "/assets/grass.webp" },
} as const
export type Avatar = keyof typeof avatars
export const isAvatar = (avatar: unknown): avatar is Avatar => typeof avatar === "string" && Object.hasOwn(avatars, avatar)

/** The logo, as the portal serves it at its root: the P of the word, 192 pixels square. */
const LOGO = "/icon-192.png"
const FONT = "Figtree,'Helvetica Neue',Helvetica,Arial,sans-serif"

export function invitation(
  o:
    & { name: string; portal: string; code: string; avatar?: Avatar }
    & ({ kind: "second"; cents: number; currency: string } | { kind: "circle"; circle: string } | { kind: "friend" }),
) {
  const words = kinds[o.kind]
  // What the mail shows large: the amount, or the circle's name as a person may read it.
  const sum = o.kind === "second" ? amount(o.cents, o.currency) : "", circle = o.kind === "circle" ? shown(o.circle) : ""
  const large = sum || circle
  const put = (what: string) => what === "name" ? o.name : what === "amount" ? sum : circle
  const link = `${o.portal}/portal/#${words.fragment}=${o.code}`
  const home = o.portal.replace(/^https?:\/\//, "")
  const initial = ([...o.name][0] ?? "").toLocaleUpperCase()
  const theirs = o.avatar && avatars[o.avatar]
  const button = theirs
    ? `background-color:${theirs.button};color:#ffffff;`
    : "background-color:#ffc95c;background-image:linear-gradient(#ffe2a6,#ffc95c);color:#2b2524;"
  // Every word is escaped first, and a name, an amount or a circle's name again as it is put in.
  const fill = (line: string) => escape(line).replace(/\{(name|amount|circle)\}/g, (_, what) => escape(put(what)))
  const said = (line: string) => line.replace(/\{(name|amount|circle)\}/g, (_, what) => put(what))
  const subject = said(words.subject)
  const text = `${said(words.heading)}

${said(words.body)}
${words.plain && `\n${said(words.plain)}\n`}
${words.button}: ${link}

${said(words.small)}

${about}
${home}
`
  // Tables and inline styles, for the mail apps that know little else. The style block only
  // adds the phone's sizes and the dark colours where an app reads it. The logo is the P of
  // the word, so with pictures off its alt text and the letters beside it still read "Pact".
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
    img { border:0; outline:none; text-decoration:none }
    @media only screen and (max-width:480px) {
      .outer { padding:28px 12px 32px !important }
      .inner { padding:30px 22px 26px !important }
      .title { font-size:25px !important; line-height:31px !important }
      .action, .action a { width:100% !important; box-sizing:border-box !important }
    }
    @media (prefers-color-scheme:dark) {
      .page { background-color:#141016 !important }
      .card { background-color:#251d27 !important; border-color:#3a303b !important }
      .ink { color:#f6eeec !important }
      .soft { color:#bdb0b5 !important }
      .warm { background-color:#4a3516 !important }
      .on-warm { color:#ffdc9e !important }
      .foot { border-color:#3a303b !important }
    }
  </style>
</head>
<body class="page" style="margin:0;padding:0;background-color:#fdf6f3;">
  <div style="display:none;max-height:0;max-width:0;overflow:hidden;opacity:0;font-size:1px;line-height:1px;color:transparent;mso-hide:all;">${fill(words.preview)}${"&#847;&zwnj;&nbsp;".repeat(60)}</div>
  <table role="presentation" class="page" width="100%" border="0" cellspacing="0" cellpadding="0" bgcolor="#fdf6f3">
    <tr><td align="center" class="outer" style="padding:40px 16px 44px;font-family:${FONT};">
      <!--[if mso]><table role="presentation" width="460" align="center"><tr><td><![endif]-->
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:460px;">
        <tr><td align="center" class="ink" style="padding:0 0 22px;color:#2b2524;font-size:32px;line-height:38px;font-weight:800;letter-spacing:-1.4px;white-space:nowrap;"><img src="${
    escape(o.portal + LOGO)
  }" alt="P" width="34" height="34" class="ink" style="display:inline-block;width:34px;height:34px;vertical-align:-4px;margin-right:-1px;color:#2b2524;font-family:${FONT};font-size:32px;line-height:32px;font-weight:800;">act</td></tr>
        <tr><td align="center" class="card inner" bgcolor="#ffffff" style="padding:36px 36px 30px;border:1px solid #efe5e1;border-radius:28px;">
          ${
    (initial || theirs) &&
    `<table role="presentation" align="center" border="0" cellspacing="0" cellpadding="0" style="margin:0 auto 16px;">
            <tr>${
      initial &&
      `<td width="56" height="56" align="center" valign="middle" bgcolor="#ffc95c" style="width:56px;height:56px;border-radius:999px;background-color:#ffc95c;background-image:linear-gradient(#ffe2a6,#ffc95c);color:#2b2524;font-family:${FONT};font-size:24px;line-height:56px;font-weight:800;">${
        escape(initial)
      }</td>`
    }${
      theirs
        ? `<td width="64" height="56" align="right" valign="middle" style="width:64px;height:56px;font-size:0;line-height:0;"><img src="${
          escape(o.portal + theirs.picture)
        }" alt="" width="58" height="58" style="display:block;width:58px;height:58px;margin-left:6px;"></td>`
        : ""
    }</tr>
          </table>`
  }
          <h1 class="ink title" style="color:#2b2524;margin:0 0 12px;font-family:${FONT};font-size:27px;line-height:33px;letter-spacing:-.5px;font-weight:800;">${fill(words.heading)}</h1>
          <p class="soft" style="color:#675b5a;margin:0;font-size:16px;line-height:25px;">${fill(words.body)}</p>
          ${
    large &&
    `<table role="presentation" width="100%" border="0" cellspacing="0" cellpadding="0" style="margin:22px 0 0;">
            <tr><td align="center" class="warm" bgcolor="#ffeccb" style="padding:16px 18px 18px;border-radius:20px;background-color:#ffeccb;">
              <p class="on-warm" style="margin:0;color:#5a3a00;font-size:14px;line-height:20px;font-weight:600;">${fill(words.figure)}</p>
              <p class="on-warm" style="margin:4px 0 0;color:#5a3a00;font-size:${sum ? 30 : 24}px;line-height:${sum ? 36 : 30}px;font-weight:800;letter-spacing:-.6px;word-break:break-word;">${escape(large)}</p>
            </td></tr>
          </table>`
  }
          <table role="presentation" class="action" align="center" border="0" cellspacing="0" cellpadding="0" style="margin:24px auto 0;">
            <tr><td bgcolor="${theirs?.button ?? "#ffc95c"}" align="center" style="border-radius:999px;mso-padding-alt:16px 52px;">
              <a href="${
    escape(link)
  }" style="display:block;padding:16px 52px;${button}border-radius:999px;font-family:${FONT};font-size:17px;line-height:22px;text-decoration:none;font-weight:700;">${fill(words.button)}</a>
            </td></tr>
          </table>
          <div class="foot" style="margin-top:28px;border-top:1px solid #efe5e1;padding-top:18px;">
            <p class="soft" style="margin:0;color:#675b5a;font-size:13px;line-height:20px;">${fill(words.small)}</p>
          </div>
        </td></tr>
        <tr><td align="center" class="soft" style="padding:22px 20px 0;color:#675b5a;font-size:13px;line-height:20px;">${escape(about)}<br><span class="ink" style="color:#2b2524;font-weight:700;">${escape(home)}</span></td></tr>
      </table>
      <!--[if mso]></td></tr></table><![endif]-->
    </td></tr>
  </table>
</body>
</html>
`
  return { subject, html, text }
}
