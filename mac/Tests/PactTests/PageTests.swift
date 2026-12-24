import Foundation
import Hand
import Testing
import WebKit
@testable import Pact

@MainActor @Suite(.timeLimit(.minutes(1)), .serialized)
struct PageTests {
  static let secret = "s3cret-s3cret-s3cret-s3cret"
  static let html = """
    <!doctype html><meta charset="utf-8"><title>Page</title><a id="out" href="https://example.com/a">out</a><a id="new" target="_blank" href="https://example.com/b">new</a>
    <script type="module">
    window.sawAtFirst = location.hash
    window.heard = []
    addEventListener("pact", event => heard.push(JSON.stringify(event.detail)))
    </script>
    """

  final class Seen {
    var heard: [ToApp] = [], opened: [URL] = [], loaded = 0
  }

  func page(_ kind: PageKind, _ site: Site, nowhere: UInt16 = 9) async throws -> (Page, Seen) {
    let seen = Seen()
    let page = Page(kind, address: site.address, secret: Self.secret, nowhere: nowhere, open: { seen.opened.append($0) })
    page.heard = { seen.heard.append($0) }
    page.loaded = { seen.loaded += 1 }
    page.load()
    try await until { seen.loaded > 0 }
    return (page, seen)
  }

  func until(_ done: () async throws -> Bool) async throws {
    for _ in 0..<300 {
      if try await done() { return }
      try await Task.sleep(for: .milliseconds(10))
    }
    Issue.record("It didn't happen within 3 s.")
  }

  func js(_ page: Page, _ code: String) async throws -> String {
    try await page.view.evaluateJavaScript("String(\(code))") as? String ?? ""
  }

  @Test func theWindowAndTheStageGetTheirAddressWithTheCode() async throws {
    let site = try await Site(Self.html)
    let (window, _) = try await page(.window, site)
    let (stage, _) = try await page(.stage, site)
    #expect(try await js(window, "sawAtFirst") == "#code=\(Self.secret)")
    #expect(try await js(window, "location.pathname") == "/")
    #expect(try await js(stage, "location.pathname") == "/stage")
    #expect(try await js(stage, "sawAtFirst") == "#code=\(Self.secret)")
    // The secret is never in a request.
    #expect(site.requests.allSatisfy { !$0.contains(Self.secret) })
  }

  /// While nobody can see the screen its pages are hidden, and AppKit then takes the keyboard from a hidden view.
  @Test func whoeverHadTheKeyboardGetsItBackWhenThePageShowsAgain() async throws {
    let (page, _) = try await page(.window, try await Site(Self.html))
    let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 300, height: 200), styleMask: [.titled], backing: .buffered, defer: true)
    window.isReleasedWhenClosed = false
    let box = NSView(frame: NSRect(x: 0, y: 0, width: 300, height: 200))
    window.contentView = box
    page.view.frame = box.bounds
    box.addSubview(page.view)

    #expect(window.makeFirstResponder(page.view))
    page.view.away(true)
    page.view.away(true) // asleep, and then locked too
    #expect(page.view.isHidden && window.firstResponder !== page.view)
    page.view.away(false)
    #expect(!page.view.isHidden && window.firstResponder === page.view)

    // A page that didn't have it doesn't take it.
    window.makeFirstResponder(nil)
    page.view.away(true)
    page.view.away(false)
    #expect(window.firstResponder !== page.view)
    #expect(!window.isVisible)
  }

  @Test func theCodeDoesNotStayInTheAddressOrTheHistory() async throws {
    let (window, _) = try await page(.window, try await Site(Self.html))
    try await until { try await js(window, "location.hash") == "" }
    try await until { window.view.url?.absoluteString.contains(Self.secret) == false }
    #expect(window.view.backForwardList.currentItem?.url.absoluteString.contains(Self.secret) == false)
    #expect(window.view.backForwardList.backList.isEmpty)
    #expect(window.view.title?.contains(Self.secret) == false)
  }

  @Test func whatThePageSaysIsHeardIfItIsTheirs() async throws {
    let site = try await Site(Self.html)
    let (window, seen) = try await page(.window, site)
    _ = try await js(window, "webkit.messageHandlers.pact.postMessage({ areas: [[1, 2, 3, 4]] })")
    _ = try await js(window, "webkit.messageHandlers.pact.postMessage({ drag: true })")
    try await until { !seen.heard.isEmpty }
    #expect(seen.heard == [.drag])
    let (stage, other) = try await page(.stage, site)
    _ = try await js(stage, "webkit.messageHandlers.pact.postMessage({ drag: true })")
    _ = try await js(stage, "webkit.messageHandlers.pact.postMessage({ areas: [[1, 2, 3, 4]] })")
    try await until { !other.heard.isEmpty }
    #expect(other.heard == [.areas([Frame(x: 1, y: 2, w: 3, h: 4)])])
  }

  @Test func thePageHearsTheApp() async throws {
    let (window, _) = try await page(.window, try await Site(Self.html))
    window.say(.go("/job/'; alert(1); '"))
    window.say(.pointer(nil))
    try await until { try await js(window, "heard.length") == "2" }
    #expect(try await js(window, "heard.join(' ')") == #"{"go":"/job/'; alert(1); '"} {"pointer":null}"#)
  }

  @Test func aClickedLinkOpensInTheBrowserAndNothingElseLeaves() async throws {
    let (window, seen) = try await page(.window, try await Site(Self.html))
    _ = try await js(window, "document.getElementById('out').click()")
    try await until { seen.opened.count == 1 }
    _ = try await js(window, "document.getElementById('new').click()")
    try await until { seen.opened.count == 2 }
    _ = try await js(window, "location.href = 'https://example.com/c'")
    _ = try await js(window, "window.open('https://example.com/d')")
    try await Task.sleep(for: .milliseconds(300))
    #expect(seen.opened.map(\.path) == ["/a", "/b"])
    #expect(window.view.url?.host() == "127.0.0.1")
  }

  /// The page only ever needs this Mac, so everything else has a proxy that leads nowhere. Loopback never goes by it.
  @Test func nothingLeavesThisMac() async throws {
    let site = try await Site(Self.html), ear = try await Site()
    let (window, _) = try await page(.window, site, nowhere: ear.port)
    #expect(ear.requests.isEmpty)
    _ = try await js(window, "new Image().src = 'http://pact.invalid/x'")
    try await until { !ear.requests.isEmpty }
    #expect(ear.requests.allSatisfy { $0.contains("pact.invalid") })
    #expect(site.requests.first == "GET / HTTP/1.1")
  }
}

extension PageTests {
  /// Whoever keeps the stage keeps its page: nothing else does.
  @Test func theLayersPageHearsTheStageAndIsHeardByIt() async throws {
    let site = try await Site(Self.html), mac = FakeDesk(), panel = Panel.make()
    var went: [String] = []
    let stage = Stage.of(Page(.stage, address: site.address, secret: Self.secret, open: { _ in }), panel: panel, desk: mac.desk, quiet: true) { went.append($0) }
    let view = try #require(panel.contentView as? WKWebView)
    try await until { try await view.evaluateJavaScript("typeof heard") as? String == "object" }
    mac.places[7] = CGRect(x: 100, y: 200, width: 400, height: 300)
    mac.top = 7
    stage.over(Hand.Seen(id: 7, pid: 1, bundle: "x", frame: .zero))
    stage.clicked(NSPoint(x: 300, y: 600))
    try await until { try await view.evaluateJavaScript("heard.join()") as? String == #"{"clicked":"page"}"# }
    _ = try await view.evaluateJavaScript("webkit.messageHandlers.pact.postMessage({ go: '/job/1' }); 1")
    try await until { went == ["/job/1"] }
    _ = try await view.evaluateJavaScript("webkit.messageHandlers.pact.postMessage({ areas: [[0, 0, 500, 500]] }); 1")
    mac.pointer = NSPoint(x: 110, y: 790)
    stage.pointer(mac.pointer)
    try await until { !panel.ignoresMouseEvents }
  }
}
