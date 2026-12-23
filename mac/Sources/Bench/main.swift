// The only thing that opens windows for the bench tests. Each is behind everything and never active.
//   Bench window <url> <x> <y> <w> <h> <seconds>     our own WKWebView (x, y from the screen's top left)
//   Bench cover <x> <y> <w> <h> <seconds>            an opaque window in front, to cover another
//   Bench chromium <url> <x> <y> <w> <h> <seconds>   Playwright's Chromium with a new profile folder
// It prints {"pid":…,"window":…}, takes commands on its input and ends with it: move x y | size w h | second <url> <x> <y> | js <code> | top | back | quit
// At the end it prints {"frontChanged":…}.
import AppKit
import WebKit

let arguments = CommandLine.arguments
guard arguments.count >= 2, ["window", "cover", "chromium"].contains(arguments[1]) else { Rules.fail("Usage: Bench window|cover|chromium …") }
let kind = arguments[1]
let numbers = arguments.dropFirst(kind == "cover" ? 2 : 3).compactMap(Double.init)
guard numbers.count == 5 else { Rules.fail("The bench needs x, y, width, height and seconds.") }
let (x, y, width, height, seconds) = (numbers[0], numbers[1], numbers[2], numbers[3], min(numbers[4], 120))
Rules.refuseIfSomebodyIsThere()

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
func frontPid() -> pid_t { NSWorkspace.shared.frontmostApplication?.processIdentifier ?? 0 }
let frontAtStart = frontPid()

/// Lines on the input, then nil when it ends, on the main actor.
func listen(_ heard: @escaping @MainActor (String?) -> Void) {
  Thread.detachNewThread {
    while let line = readLine() { DispatchQueue.main.async { heard(line) } }
    DispatchQueue.main.async { heard(nil) }
  }
}

var endings: [@MainActor () -> Void] = []
@MainActor func finish() -> Never {
  for one in endings { one() }
  report(["frontChanged": frontPid() != frontAtStart])
  exit(0)
}
let signals = [SIGTERM, SIGINT].map { number in
  signal(number, SIG_IGN)
  let source = DispatchSource.makeSignalSource(signal: number, queue: .main)
  source.setEventHandler { MainActor.assumeIsolated { () -> Void in finish() } }
  source.resume()
  return source
}
// Somebody who comes back gets their screen at once.
let watch = DispatchSource.makeTimerSource(queue: .main)
watch.schedule(deadline: .now() + 0.5, repeating: 0.5)
watch.setEventHandler { MainActor.assumeIsolated { () -> Void in if !Presence.nobodyThere(Presence.readings()) { finish() } } }
watch.resume()
DispatchQueue.main.asyncAfter(deadline: .now() + seconds) { MainActor.assumeIsolated { () -> Void in finish() } }

if kind == "chromium" {
  Chromium.start(url: arguments[2], at: CGRect(x: x, y: y, width: width, height: height))
} else {
  Ours.start(url: kind == "window" ? arguments[2] : nil, at: CGRect(x: x, y: y, width: width, height: height))
}
app.run()
