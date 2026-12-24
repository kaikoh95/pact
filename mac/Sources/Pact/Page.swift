// One of the app's two pages in its web view: the window at /, or the layer at /stage. It keeps the page at our own
// address, keeps the secret out of its history, and carries what the page and the app tell each other.
import Hand
import Network
import WebKit

@MainActor final class Page: NSObject {
  let view: PageView
  var heard: (ToApp) -> Void = { _ in }
  var loaded: () -> Void = {}
  var failed: () -> Void = {}
  var lost: () -> Void = {} // whatever it had told no longer holds
  var gaveUp: () -> Void = {} // it keeps crashing, and isn't loaded again by itself
  private var crashes: [ContinuousClock.Instant] = []

  private let kind: PageKind
  private let address: URL
  private let secret: String
  private let open: (URL) -> Void

  /// `open` takes a link to the person's browser. `nowhere` is a port where nothing listens.
  init(_ kind: PageKind, address: URL, secret: String, nowhere: UInt16 = 9, open: @escaping (URL) -> Void) {
    (self.kind, self.address, self.secret, self.open) = (kind, address, secret, open)
    let configuration = WKWebViewConfiguration()
    // Nothing of the page is kept on disk, least of all the key it gets for the secret.
    let store = WKWebsiteDataStore.nonPersistent()
    // Our pages need this Mac only, which never goes by a proxy. Whatever else they might ask for leads nowhere,
    // and a proxy of the Mac's own never sees their line.
    store.proxyConfigurations = [ProxyConfiguration(httpCONNECTProxy: .hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: nowhere)!))]
    configuration.websiteDataStore = store
    configuration.preferences.javaScriptCanOpenWindowsAutomatically = false
    // A call's sound plays as soon as Pact speaks: the tap on Call was the person's say.
    configuration.mediaTypesRequiringUserActionForPlayback = []
    view = PageView(frame: .zero, configuration: configuration)
    super.init()
    configuration.userContentController.add(Listener(self), name: "pact")
    view.navigationDelegate = self
    view.uiDelegate = self
    view.setValue(false, forKey: "drawsBackground") // what is behind shows: the layer is clear, and nothing flashes white
  }

  func load() {
    var parts = URLComponents(url: address, resolvingAgainstBaseURL: false)!
    parts.path = kind == .window ? "/" : "/stage"
    parts.fragment = "code=\(secret)"
    view.load(URLRequest(url: parts.url!))
  }

  func say(_ message: FromApp) {
    // As an argument, so that nothing in it is ever read as code.
    view.callAsyncJavaScript("dispatchEvent(new CustomEvent('pact', { detail }))", arguments: ["detail": message.detail], in: nil, in: .page)
  }

  fileprivate func got(_ message: WKScriptMessage) {
    let origin = message.frameInfo.securityOrigin
    guard message.frameInfo.isMainFrame, origin.host == address.host(), origin.port == address.port,
          let said = ToApp(message.body), said.allowed(from: kind) else { return }
    heard(said)
  }
}

extension Page: WKNavigationDelegate, WKUIDelegate {
  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
    switch Visit.to(action.request.url, ours: address, secret: secret, clicked: action.navigationType == .linkActivated) {
    case .load:
      if action.targetFrame != nil { return .allow }
      view.load(action.request) // there are no other windows
    case .outside: open(action.request.url!)
    case .refuse: break
    }
    return .cancel
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    // The page has its code by now. Out of the address it goes, and with it out of the history.
    view.evaluateJavaScript("if (location.hash.startsWith('#code=')) history.replaceState(history.state, '', location.pathname + location.search)")
    loaded()
  }

  func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) { fail(error) }
  func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) { fail(error) }
  private func fail(_ error: any Error) {
    if (error as NSError).code != NSURLErrorCancelled { failed() }
  }

  func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { crashed() }

  /// The microphone, for a call: only Pact's own window at Pact's own address. macOS still asks the person once.
  func webView(_ webView: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin, initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision {
    Self.mayHear(kind, host: origin.host, port: origin.port, mainFrame: frame.isMainFrame, microphone: type == .microphone, ours: address) ? .grant : .deny
  }

  /// A page from another address or port, a frame inside a page, the layer over other apps and the camera are each refused.
  nonisolated static func mayHear(_ kind: PageKind, host: String, port: Int, mainFrame: Bool, microphone: Bool, ours: URL) -> Bool {
    kind == .window && mainFrame && microphone && host == ours.host() && port == ours.port
  }

  /// Loaded again, at most three times in a minute.
  func crashed(at now: ContinuousClock.Instant = .now) {
    crashes = crashes.filter { now - $0 < .seconds(60) } + [now]
    lost()
    if crashes.count > 3 { gaveUp() } else { load() }
  }
}

/// A web view that takes the first click in a window that isn't active, and remembers where the last one began.
final class PageView: WKWebView {
  private(set) var pressed: NSEvent?
  private var hadKeys = false

  /// Hidden while nobody can see it, so that it draws nothing. AppKit takes the keyboard from a hidden view and
  /// doesn't give it back by itself.
  func away(_ away: Bool) {
    guard away != isHidden else { return }
    if away {
      hadKeys = (window?.firstResponder as? NSView)?.isDescendant(of: self) == true
      isHidden = true
    } else {
      isHidden = false
      if hadKeys { window?.makeFirstResponder(self) }
    }
  }
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
  /// Moves are heard also while Pact isn't active: the layer has to know when the pointer has left an area.
  override func updateTrackingAreas() {
    super.updateTrackingAreas()
    for one in trackingAreas where one.owner === self && one.userInfo?["pact"] != nil { removeTrackingArea(one) }
    addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseMoved, .activeAlways, .inVisibleRect], owner: self, userInfo: ["pact": true]))
  }
  override func mouseDown(with event: NSEvent) {
    pressed = event
    super.mouseDown(with: event)
  }
}

/// WebKit holds on to who listens, so this stands in between and holds the page only weakly.
private final class Listener: NSObject, WKScriptMessageHandler {
  weak var page: Page?
  init(_ page: Page) { self.page = page }
  func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) { page?.got(message) }
}
