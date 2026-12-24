// What sound.test.ts opens in a browser: the page's sound, within reach of the test.
import { openSound } from "../src/sound/call.ts"

Object.assign(window, { openSound })
