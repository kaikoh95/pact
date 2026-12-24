# What comes from others

## In the app and its pages

| What | Version | Licence | Copyright |
|---|---|---|---|
| [Node.js](https://nodejs.org), carried as it is inside the app | 25 | MIT, with those of its parts | Node.js contributors |
| [ws](https://github.com/websockets/ws) | 8.23.4 | MIT | 2011 Einar Otto Stangvik; 2013 Arnout Kazemier and contributors; 2016 Luigi Pinca and contributors |
| [@noble/curves](https://github.com/paulmillr/noble-curves) | 2.5.2 | MIT | 2022 Paul Miller |
| [@noble/hashes](https://github.com/paulmillr/noble-hashes) | 2.5.0 and 2.5.1 | MIT | 2022 Paul Miller |
| [@scure/bip39](https://github.com/paulmillr/scure-bip39) | 2.5.0 | MIT | 2022 Patricio Palladino, Paul Miller |
| [salty-crypto](https://git.leastfixedpoint.com/tonyg/typescript-salty-crypto) | 1.0.0-rc.4 | MIT | 2023-2025 Tony Garnock-Jones; more in [mac/THIRD-PARTY.md](mac/THIRD-PARTY.md) |
| [@noble/ciphers](https://github.com/paulmillr/noble-ciphers) | 2.5.0 | MIT | 2022 Paul Miller; 2016 Thomas Pornin |
| [node-datachannel](https://github.com/murat-dogan/node-datachannel) with its library for this Mac | 0.33.7 | MPL 2.0 | Murat Doğan and contributors; the library's parts are in [mac/THIRD-PARTY.md](mac/THIRD-PARTY.md) |
| [mediabunny](https://github.com/Vanilagy/mediabunny) | 1.66.8 | MPL 2.0 | Vanilagy and contributors |
| [uqr](https://github.com/unjs/uqr), in the pages | 0.1.3 | MIT | Project Nayuki; 2023 Anthony Fu |
| [React](https://react.dev) (`react`, `react-dom`, `scheduler`), in the pages | 19.3.1, 0.28.0 | MIT | Meta Platforms, Inc. and affiliates |
| Icon shapes from [Lucide](https://lucide.dev), in the pages | | ISC | Lucide Contributors 2022; portions Cole Bemis 2013-2022 as part of Feather (MIT) |
| [Figtree](https://github.com/erikdkennedy/figtree), the font in the pages | | SIL Open Font License 1.1, in [figtree-OFL.txt](site/public/assets/figtree-OFL.txt) | 2022 The Figtree Project Authors |
| Code followed or adapted from [Luma](https://github.com/kaikoh95/luma) | | MIT, in full in [mac/THIRD-PARTY.md](mac/THIRD-PARTY.md) | see there |

The app keeps this file, the Node.js licence, the font's licence and `mac/THIRD-PARTY.md` in
`Contents/Resources/licences/`. Each package also keeps its own licence file there, beside its code.

## In the tests

The published Noise cases in `relay/test/vectors/`, of which only those for 25519, ChaChaPoly and BLAKE2s are kept,
unchanged:

- `snow.txt`: from [snow](https://github.com/mcginty/snow), Apache-2.0 or MIT, Copyright (c) 2021 Jake McGinty (MIT).
- `cacophony.txt`: the cases of [cacophony](https://github.com/haskell-cryptography/cacophony), which is in the public
  domain (the Unlicense), as snow carries them.

## Used only to build and test

The tools listed under `devDependencies` in `package.json` are not part of the app. Each comes with its own licence
when installed.

## Licence texts

### MIT

For each work above marked MIT, under its copyright line:

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
> documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
> rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
> persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
> Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
> WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
> COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
> OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

### ISC (Lucide)

> Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby
> granted, provided that the above copyright notice and this permission notice appear in all copies.
>
> THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL
> IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
> INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN
> AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
> PERFORMANCE OF THIS SOFTWARE.
