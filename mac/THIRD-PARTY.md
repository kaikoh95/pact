# Third-party software

## Node.js

The app carries a copy of Node.js, unchanged. Its licence (MIT, with those of the parts it includes) is in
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
It runs the voice detector. Copyright (c) the sherpa-onnx authors, Apache License 2.0
(<https://www.apache.org/licenses/LICENSE-2.0>).

## Silero VAD

`service/models/silero_vad.int8.onnx`, the voice detector of [Silero](https://github.com/snakers4/silero-vad), SHA-256
`c36d490aff5ab924ca6c7aeec4d8f6bd3d22db6fa17611b9c5b17eae58ac3a20`. MIT License, Copyright (c) 2020-present Silero Team:

```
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
