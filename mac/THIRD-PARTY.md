# Third-party software

## In the app

| What | Version | Licence | Copyright |
|---|---|---|---|
| [ws](https://github.com/websockets/ws) | 8.23.4 | MIT | 2011 Einar Otto Stangvik; 2013 Arnout Kazemier and contributors; 2016 Luigi Pinca and contributors |
| [salty-crypto](https://git.leastfixedpoint.com/tonyg/typescript-salty-crypto) | 1.0.0-rc.4 | MIT | 2023-2025 Tony Garnock-Jones; parts ported from public-domain code, among it Andrew Moon's Poly1305-donna |
| [@noble/ciphers](https://github.com/paulmillr/noble-ciphers) | 2.5.0 | MIT | 2022 Paul Miller; 2016 Thomas Pornin |
| [@noble/curves](https://github.com/paulmillr/noble-curves) | 2.5.2 | MIT | 2022 Paul Miller |
| [@noble/hashes](https://github.com/paulmillr/noble-hashes) | 2.5.0 and 2.5.1 | MIT | 2022 Paul Miller |
| [@scure/bip39](https://github.com/paulmillr/scure-bip39) | 2.5.0 | MIT | 2022 Patricio Palladino, Paul Miller |
| [`react`](https://react.dev), in the pages | 19.3.1 | MIT | Meta Platforms, Inc. and affiliates |
| `react-dom`, in the pages | 19.3.1 | MIT | Meta Platforms, Inc. and affiliates |
| `scheduler`, in the pages | 0.28.0 | MIT | Meta Platforms, Inc. and affiliates |
| [uqr](https://github.com/unjs/uqr), in the pages | 0.1.3 | MIT | Project Nayuki; 2023 Anthony Fu |
| [node-datachannel](https://github.com/murat-dogan/node-datachannel), with the direct line to a phone | 0.33.7 | MPL 2.0 | Murat Doğan and contributors |
| `@node-datachannel/darwin-arm64`, its library for this Mac: libdatachannel with libjuice (MPL 2.0), usrsctp and libSRTP (BSD), plog (MIT) and OpenSSL (Apache 2.0) | 0.33.7 | MPL 2.0 | Paul-Louis Ageneau; the authors of each part |
| [mediabunny](https://github.com/Vanilagy/mediabunny), for a recording on a phone | 1.66.8 | MPL 2.0 | Vanilagy and contributors |
| [detect-libc](https://github.com/lovell/detect-libc) | 2.1.2 | Apache 2.0 | Lovell Fuller and others |
| [sherpa-onnx-node](https://github.com/k2-fsa/sherpa-onnx), with the voice detector | 2.0.4 | Apache 2.0 | The sherpa-onnx authors |
| `sherpa-onnx-darwin-arm64`, its library for this Mac, with ONNX Runtime (MIT, Microsoft) | 2.0.4 | Apache 2.0 | The sherpa-onnx authors |

Also in the pages: icon shapes from [Lucide](https://lucide.dev) (ISC, Lucide Contributors 2022; portions Cole Bemis
2013-2022 as part of Feather, MIT), and the font [Figtree](https://github.com/erikdkennedy/figtree) (SIL Open Font License
1.1, in `figtree-OFL.txt` beside this file, 2022 The Figtree Project Authors).

## Node.js

The app carries a copy of Node.js, unchanged apart from its signature. Its licence (MIT, with those of the parts it includes) is in
`Contents/Resources/licences/`.

## Luma

Parts of this app follow or adapt code from [Luma](https://github.com/kaikoh95/luma), such as typing in chunks of at most
20 UTF-16 units, the order of starting and stopping a recording (`Sources/Hand/Recording.swift`) and the checks of the
Mac's switches (`Sources/Hand/Switches.swift`).

```
MIT License

Copyright (c) 2026 Kai Koh and Luma contributors

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and
associated documentation files (the "Software"), to deal in the Software without restriction, including
without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the
following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial
portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT
LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO
EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE
USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## sherpa-onnx

`sherpa-onnx-node` 2.0.4 with its library for this Mac, unchanged, from [sherpa-onnx](https://github.com/k2-fsa/sherpa-onnx).
It runs the voice detector. Copyright (c) the sherpa-onnx authors, Apache License 2.0.

## Silero VAD

`service/models/silero_vad.int8.onnx`, the voice detector of [Silero](https://github.com/snakers4/silero-vad), SHA-256
`c36d490aff5ab924ca6c7aeec4d8f6bd3d22db6fa17611b9c5b17eae58ac3a20`. MIT License, Copyright (c) 2020-present Silero Team.

## Licence texts

For each work above marked MIT, under its own copyright line, the MIT terms are those printed under Luma, from
"Permission is hereby granted" to the end.

MPL 2.0 and Apache 2.0 are at <https://www.mozilla.org/MPL/2.0/> and <https://www.apache.org/licenses/LICENSE-2.0>. The
source of the parts under the MPL is at the links above and at <https://github.com/paullouisageneau/libdatachannel>.

For Lucide, ISC:

```
Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby
granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN
AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR
PERFORMANCE OF THIS SOFTWARE.
```

## Open models for hearing, downloaded only when asked

Neither is in the app. Where the Mac itself has nothing to hear a language with, Pact offers one of these, with its
size, and downloads it from `github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/` after the person says yes.
Read both licences again before Pact is published.

- **SenseVoice** (`sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17`), for Mandarin, Cantonese, Japanese and
  Korean. FunAudioLLM / FunASR, under the FunASR Model Open Source License. `model.int8.onnx` has SHA-256
  `c71f0ce00bec95b07744e116345e33d8cbbe08cef896382cf907bf4b51a2cd51`.
- **Parakeet TDT 0.6b v3** (`sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8`), for 25 European languages. NVIDIA, under
  CC BY 4.0. `encoder.int8.onnx` has SHA-256 `269c3819b33395c9a85b68afa6378d76cb52ccb2f38cb9e657285c23e0a1ebe8`.
