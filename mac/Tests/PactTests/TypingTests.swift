// When the layer's page says that it needs the keyboard, tried with the page's own rule in WebKit, which is what the
// app shows it in. The window is never shown.
import AppKit
import Testing
import WebKit
@testable import Pact

@MainActor @Suite(.serialized, .timeLimit(.minutes(1))) struct TypingTests {
  /// pages/src/stage/typing.ts as a browser takes it.
  func rule() throws -> String {
    let file = OwnLineTests.repository.appending(path: "pages/src/stage/typing.ts").path
    let strip = "process.stdout.write(require('node:module').stripTypeScriptTypes(require('node:fs').readFileSync(process.argv[1], 'utf8')))"
    let (status, code) = try SignTests.run(StandIn.node.path, ["-e", strip, file])
    #expect(status == 0)
    return code.replacingOccurrences(of: "export ", with: "")
  }

  @Test func saysSoOnEveryPressInABoxAndWhenTheBoxGoes() async throws {
    let site = try await Site("""
      <!doctype html><meta charset="utf-8"><div id="bar"><input id="box"></div><button id="other">b</button>
      <script type="module">
      \(try rule())
      watchTyping((typing) => webkit.messageHandlers.pact.postMessage({ typing }))
      </script>
      """)
    let pages = PageTests()
    let (page, seen) = try await pages.page(.stage, site)
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 300, height: 200), styleMask: [.titled], backing: .buffered, defer: true)
    window.isReleasedWhenClosed = false
    window.contentView = page.view
    /// What the page said while `js` ran.
    func said(_ js: String) async throws -> [ToApp] {
      let from = seen.heard.count
      _ = try await pages.js(page, js)
      try await Task.sleep(for: .milliseconds(200))
      return Array(seen.heard.dropFirst(from))
    }
    let press = "box.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))"

    #expect(try await said("box.focus()") == [.typing(true)])
    // The app may have taken the keyboard back without the page knowing, when the layer went away.
    #expect(try await said(press) == [.typing(true)])
    #expect(try await said(press) == [.typing(true)])
    // WebKit says nothing when the box that has the keyboard is taken away.
    #expect(try await said("bar.remove()") == [.typing(false)])
    #expect(try await said("document.body.insertAdjacentHTML('beforeend', '<input id=next>'), next.focus()") == [.typing(true)])
    #expect(try await said("other.focus(), next.blur()") == [.typing(false)])
    #expect(!window.isVisible)
  }
}
