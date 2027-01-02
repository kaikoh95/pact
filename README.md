<div align="center">

<img src="site/public/icon-192.png" width="84" alt="">

# Pact

**The layer above all AI, made for your ecosystem.**

It does things for you on your Mac, and asks before it matters.

[Get started](https://pact.kaikoh.io/) · [How it works](architecture/README.md) · [Download](https://github.com/kaikoh95/pact/releases/latest) · [Build it](architecture/build.md) · [Changes](CHANGELOG.md)

<a href="media/pact.mp4"><img src="media/pact.webp" width="880" alt="A short film of Pact. Its three characters fold into the logo. A phone is paired with a Mac by matching three words. A desk lamp is asked for on the phone, and Pact finds it on the Mac. The person takes over to enter a card and hands back. Pact asks before it pays. Friends join and agree on a table. It all draws back into Pact's Now page."></a>

<sub>Made-up shop and people. The Pact screens are the real ones. [Watch it with music](media/pact.mp4)</sub>

</div>

Tell Pact what you want, such as "a desk lamp under $30". An AI picks the steps and Pact does them on your real screen. You can
watch, say something halfway, take over or stop at any time.

- **From anywhere.** Sign in or pair on your phone or any browser, and ask, watch and answer from there.
- **Take over any time.** Use the Mac's screen from your phone, then hand back. Pact can't see while you have it, and private
  fields are covered before it looks again.
- **On all your Macs.** They find each other and work as one.
- **With friends.** Everyone's own Pact works on their own Mac, and the group agrees before anything is bought.

## Get started

The quickest way is **[pact.kaikoh.io](https://pact.kaikoh.io/)**.

You need:

- **A Mac** with Apple silicon and macOS 15 or newer.
- **An AI you already use on that Mac:** Claude Code or Codex, signed in, or a local AI through Ollama or LM Studio. One is enough,
  or have several. Use another one? [Let us know](https://github.com/kaikoh95/pact/issues/new) and we can look at adding it.

Pact finds them by itself, and you choose which it may use. **Pact adds no cost of its own.** You only pay your AI provider for what
you use, as you do now, and a local AI costs nothing to ask.

1. Download the newest [release](https://github.com/kaikoh95/pact/releases/latest) and move Pact to Applications.
2. Open it, choose your AI, and turn on the two switches it asks for: to see the screen, and to click and type.
3. Ask for something.

Releases aren't notarised by Apple yet, so macOS may ask you to confirm the first time. You can also
[build it yourself](architecture/build.md).

## Use it from your phone: two ways

Pact itself always runs on your Mac. To reach it from a phone or another browser, it needs a small server in between, which
passes on sealed messages it can't read.

**1. Pact Cloud, ready to use.** We host that server at [pact.kaikoh.io](https://pact.kaikoh.io/), and the download is set up for it.

- **With an account:** sign in on your Mac and your phone with Kaikoh Passport, the one account for all kaikoh.io apps. They find
  each other, and so do your other Macs.
- **Without an account:** pair a browser with a code. The pairing is kept only on that Mac and in that browser.

If Pact Cloud helps you, you can [buy me a coffee](https://buymeacoffee.com/kaikoh) to help pay for its servers.

**2. Host it all yourself.** Fork this repository, put the server on your own Cloudflare account, and build the app for your
address. Everything is then hosted and managed fully on your side, and nothing goes through Pact Cloud. Pairing works straight
away, and you can add your own sign-in. [Deploy your own portal](architecture/deploy-portal.md) has the steps.

## How it works

| | |
| --- | --- |
| [Overview](architecture/README.md) | The parts, the folders and the words used in the code |
| [One Mac](architecture/one-mac.md) | From asking to done |
| [The portal](architecture/portal.md) | Pairing, and using Pact from your phone |
| [Several Macs](architecture/several-macs.md) | How they find each other, and what Now shows |
| [Other people](architecture/people.md) | Your Circle, visits, rooms and shared jobs |
| [Trust and data](architecture/trust.md) | Who can see what, and where it is kept |
| [Build and run](architecture/build.md) | Set up, tests, and checking a proof |
| [Deploy your own portal](architecture/deploy-portal.md) | Run the whole thing yourself |
| [Platform limits](architecture/limits.md) | Every fixed number, in one file |

## Is it safe?

Pact is built so that you don't have to trust the AI.

- **Code decides, not the AI.** The AI can only propose a step. Pact's own rules allow it, refuse it or ask you.
- **It asks first.** Pact asks before it pays, books, sends, deletes, shares or signs in, every time. You set the limits:
  a small amount it may pay, and people it may message, without asking.
- **Your passwords and cards stay yours.** You type them yourself, and Pact covers them from the AI.
- **Nobody can listen in.** Connections to your Mac are encrypted from end to end, and your Mac opens no port to the internet.
- **Only who you let in.** You approve each browser you pair with a code, or it signs in to your own account. Remove one at any
  time.
- **Everything is on record.** Each step is signed on your Mac, so a later change shows.
- **It stays on your Mac.** Jobs, recordings and keys are kept there. What the AI needs to see goes to the AI you chose, or
  nowhere if it runs on your Mac.

It can't protect you from a web page that lies about its own buttons, or from someone who already controls your Mac.
[Trust and data](architecture/trust.md) has the details.

**Before you rely on it,** check it through yourself. Pact is early work. Read the trust page,
look at the code, set low limits, and start with small jobs while you watch.

## Report a problem

- **A bug or an idea:** [open an issue](https://github.com/kaikoh95/pact/issues/new). Say what you did, what happened, and your
  Pact and macOS versions.
- **A security problem:** [report it privately](https://github.com/kaikoh95/pact/security/advisories/new), so it can be fixed
  before others learn of it. [SECURITY.md](SECURITY.md) says what counts.

## Where it stands

Pact is early work. It has had little use on real shops and sites, uses only the main display, and hasn't been tried with a
real local AI. Recipes stay on the Mac that has them. There is no version for Windows, Linux or Intel Macs.

[Contributing](CONTRIBUTING.md) says how to help. MIT licence, © 2026 [Kai Koh](https://kaikoh.io): see [LICENSE](LICENSE) and
[NOTICE.md](NOTICE.md).
