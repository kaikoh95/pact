// PactClean: the clean window. A stranger's page, driven by somebody else's words, on the helper's Mac, so it has nothing
// of anybody's: a store of its own that is gone with the program, no way out but the service's doorway, nothing to open
// but web addresses, and no answer to any question for a password or a certificate. It never comes to the front.
//
// PactClean --door <port> --folder <for downloads> [--url <address>] [--windowless]. The hands give no address at the start.
// In: one line of {"open": address} at a time. It ends when that ends. Out: one line of JSON for each thing that happens.
import AppKit
import Network
import WebKit

func stop(_ words: String) -> Never {
  FileHandle.standardError.write(Data("\(words)\n".utf8))
  exit(1)
}

func say(_ line: [String: String]) {
  guard var bytes = try? JSONSerialization.data(withJSONObject: line, options: .withoutEscapingSlashes) else { return }
  bytes.append(0x0A)
  try? FileHandle.standardOutput.write(contentsOf: bytes)
}

// What a part may download: 10 files, 100 MB in all.
let mostBytes: Int64 = 100 * 1024 * 1024
let mostFiles = 10

// WebKit goes past a proxy to this Mac and to addresses written as numbers: these it may not load at all.
let near = [
  "[0-9.]+", "\\[", "([^/:?#]*\\.)?localhost\\.?", "[^/:?#]*\\.local\\.?", "[^./:?#\\[\\]@]+\\.?",
]
let blocked = near.flatMap { host in
  // With and without a name before the address. A content rule knows no "or".
  ["^[a-z]+://\(host)", "^[a-z]+://[^/?#]*@\(host)"].map { $0 + (host == "\\[" ? "" : "[:/]") }
}

@MainActor
final class Clean: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
  private let folder: String
  private var view: WKWebView!
  private var window: NSWindow?
  private var coming: [ObjectIdentifier: (download: WKDownload, path: String, from: String)] = [:]
  private var saved: (bytes: Int64, files: Int) = (0, 0)
  private var watch: Timer?
  private var ready = false, waiting: String?

  init(folder: String) { self.folder = folder }

  private static func web(_ url: URL?) -> Bool { ["http", "https", "about", "blob", "data"].contains(url?.scheme?.lowercased() ?? "") }

  func open(_ address: String) {
    guard ready else { return waiting = address }
    guard let url = URL(string: address), let scheme = url.scheme?.lowercased() else { return say(["refused": ""]) }
    guard scheme == "http" || scheme == "https" else { return say(["refused": scheme]) }
    view.load(URLRequest(url: url))
  }

  func start(door: NWEndpoint.Port, address: String?, windowless: Bool) {
    let config = WKWebViewConfiguration()
    let store = WKWebsiteDataStore.nonPersistent()
    var proxy = ProxyConfiguration(httpCONNECTProxy: .hostPort(host: "127.0.0.1", port: door))
    proxy.allowFailover = false
    store.proxyConfigurations = [proxy]
    config.websiteDataStore = store
    config.mediaTypesRequiringUserActionForPlayback = .all
    config.allowsAirPlayForMediaPlayback = false
    config.preferences.javaScriptCanOpenWindowsAutomatically = false
    config.preferences.isElementFullscreenEnabled = false // it would take the screen
    // Covered or behind, as it mostly is, its pages still run at their usual pace.
    config.preferences.inactiveSchedulingPolicy = .none
    // Private switches of WebKit. WebRTC goes past every proxy, so without that one there is no clean window.
    guard config.preferences.responds(to: NSSelectorFromString("_setPeerConnectionEnabled:")) else { stop("This Mac's WebKit can't keep a page in.") }
    for name in ["PeerConnectionEnabled", "MediaDevicesEnabled", "MediaStreamEnabled", "DNSPrefetchingEnabled", "ApplePayEnabled",
                 "NotificationsEnabled", "SpeechRecognitionEnabled", "JavaScriptCanAccessClipboard", "AllowsPictureInPictureMediaPlayback"]
    where config.preferences.responds(to: NSSelectorFromString("_set\(name):")) {
      config.preferences.setValue(false, forKey: name.hasPrefix("DNS") ? name : name.prefix(1).lowercased() + name.dropFirst())
    }
    config.userContentController.addUserScript(WKUserScript(source: """
      for (const name of ["geolocation", "credentials", "mediaDevices"]) delete Navigator.prototype[name]
      for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport"]) delete window[name]
      """, injectionTime: .atDocumentStart, forMainFrameOnly: false))

    view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1200, height: 800), configuration: config)
    view.navigationDelegate = self
    view.uiDelegate = self
    if view.responds(to: NSSelectorFromString("_setPageMuted:")) { view.setValue(1, forKey: "pageMuted") }
    if view.responds(to: NSSelectorFromString("_setCanUseCredentialStorage:")) { view.setValue(false, forKey: "canUseCredentialStorage") }
    if !windowless { show() }

    // What is asked for before the list is in waits for it.
    let go = { [self] in
      ready = true
      if let first = waiting ?? address { open(first) }
    }
    #if DEBUG
    // Only to show that the test of the list can tell when there is none.
    if ProcessInfo.processInfo.environment["PACT_CLEAN_NO_LIST"] != nil { return go() }
    #endif
    let rules = "[" + blocked.map { #"{"trigger":{"url-filter":\#(quoted($0))},"action":{"type":"block"}}"# }.joined(separator: ",") + "]"
    // The compiled list lives in a folder only until it is taken in.
    let place = FileManager.default.temporaryDirectory.appendingPathComponent("pact-clean-\(UUID().uuidString)")
    try? FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
    guard let lists = WKContentRuleListStore(url: place) else { stop("The list of blocked addresses couldn't be made.") }
    lists.compileContentRuleList(forIdentifier: "near", encodedContentRuleList: rules) { list, _ in
      MainActor.assumeIsolated {
        try? FileManager.default.removeItem(at: place)
        guard let list else { stop("The list of blocked addresses couldn't be made.") }
        self.view.configuration.userContentController.add(list)
        go()
      }
    }
  }

  private func quoted(_ words: String) -> String {
    String(decoding: (try? JSONSerialization.data(withJSONObject: words, options: .fragmentsAllowed)) ?? Data(), as: UTF8.self)
  }

  /// A window the hands can use, behind every other, that never becomes the one typed in by itself.
  private func show() {
    let window = NSWindow(contentRect: view.frame, styleMask: [.titled, .resizable], backing: .buffered, defer: false)
    window.title = "Pact"
    window.contentView = view
    window.isReleasedWhenClosed = false
    window.center()
    window.orderBack(nil)
    self.window = window
  }

  /// Unfinished downloads go with the program.
  func end() {
    for one in coming.values { try? FileManager.default.removeItem(atPath: one.path) }
  }

  // MARK: Where it may go

  func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
    guard Self.web(action.request.url) else {
      say(["refused": action.request.url?.scheme ?? ""])
      return .cancel
    }
    if action.shouldPerformDownload { return .download }
    // Allowed, and never handed to an app that claims the address (WebKit's own, unnamed, value).
    return WKNavigationActionPolicy(rawValue: WKNavigationActionPolicy.allow.rawValue + 2) ?? .allow
  }

  func webView(_ view: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
    let attached = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") == true
    return attached || !response.canShowMIMEType ? .download : .allow
  }

  func webView(_ view: WKWebView, respondTo challenge: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
    Self.answer(challenge)
  }

  /// The server's own certificate is checked as always. Everything else that asks for something of the Mac's gets nothing.
  private static func answer(_ challenge: URLAuthenticationChallenge) -> (URLSession.AuthChallengeDisposition, URLCredential?) {
    challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust ? (.performDefaultHandling, nil) : (.cancelAuthenticationChallenge, nil)
  }

  func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) { say(["loaded": view.url?.absoluteString ?? ""]) }

  func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    say(["failed": ((error as NSError).userInfo[NSURLErrorFailingURLStringErrorKey] as? String) ?? ""])
  }

  func webViewWebContentProcessDidTerminate(_ view: WKWebView) { say(["failed": view.url?.absoluteString ?? ""]) }

  // MARK: What a page may ask of the person: nothing

  /// A new window of the page's is this one.
  func webView(_ view: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if Self.web(action.request.url) { view.load(action.request) } else { say(["refused": action.request.url?.scheme ?? ""]) }
    return nil
  }

  func webView(_ view: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async {}
  func webView(_ view: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo) async -> Bool { false }
  func webView(_ view: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo) async -> String? { nil }
  func webView(_ view: WKWebView, runOpenPanelWith parameters: WKOpenPanelParameters, initiatedByFrame frame: WKFrameInfo) async -> [URL]? { nil }
  func webView(_ view: WKWebView, decideMediaCapturePermissionsFor origin: WKSecurityOrigin, initiatedBy frame: WKFrameInfo, type: WKMediaCaptureType) async -> WKPermissionDecision { .deny }

  // MARK: Downloads

  func webView(_ view: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
  func webView(_ view: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
    let from = response.url?.absoluteString ?? ""
    if response.expectedContentLength > mostBytes - saved.bytes || saved.files + coming.count >= mostFiles {
      say(["tooBig": from])
      return nil
    }
    var name = String((suggestedFilename as NSString).lastPathComponent.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) }.map(Character.init))
    name = String(String(name.drop { $0 == "." || $0 == " " }).suffix(120))
    if name.isEmpty || name.contains("/") { name = "file" }
    var path = "\(folder)/\(name)", n = 1
    while FileManager.default.fileExists(atPath: path) || coming.values.contains(where: { $0.path == path }) {
      n += 1
      path = "\(folder)/\(n) \(name)"
    }
    coming[ObjectIdentifier(download)] = (download, path, from)
    watching()
    return URL(fileURLWithPath: path)
  }

  private static func size(_ path: String) -> Int64 { ((try? FileManager.default.attributesOfItem(atPath: path))?[.size] as? Int64) ?? 0 }

  /// A file that didn't say how big it is, or said less, is stopped on the way.
  private func watching() {
    guard watch == nil else { return }
    watch = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { _ in
      MainActor.assumeIsolated {
        for (key, one) in self.coming where self.saved.bytes + max(Self.size(one.path), one.download.progress.completedUnitCount) > mostBytes {
          self.coming[key] = nil
          one.download.cancel { _ in MainActor.assumeIsolated { try? FileManager.default.removeItem(atPath: one.path) } }
          say(["tooBig": one.from])
        }
        if self.coming.isEmpty {
          self.watch?.invalidate()
          self.watch = nil
        }
      }
    }
  }

  func downloadDidFinish(_ download: WKDownload) {
    guard let one = coming.removeValue(forKey: ObjectIdentifier(download)) else { return }
    let size = Self.size(one.path)
    guard saved.bytes + size <= mostBytes else {
      try? FileManager.default.removeItem(atPath: one.path)
      return say(["tooBig": one.from])
    }
    saved = (saved.bytes + size, saved.files + 1)
    try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: one.path)
    var url = URL(fileURLWithPath: one.path), values = URLResourceValues()
    values.quarantineProperties = [
      kLSQuarantineAgentNameKey as String: "Pact",
      kLSQuarantineTypeKey as String: kLSQuarantineTypeWebDownload as String,
      kLSQuarantineDataURLKey as String: one.from,
    ]
    guard (try? url.setResourceValues(values)) != nil else { return _ = try? FileManager.default.removeItem(atPath: one.path) }
    say(["downloaded": one.path, "from": one.from])
  }

  func download(_ download: WKDownload, didFailWithError error: Error, resumeData: Data?) {
    guard let one = coming.removeValue(forKey: ObjectIdentifier(download)) else { return }
    try? FileManager.default.removeItem(atPath: one.path)
    say(["failed": one.from])
  }

  func download(_ download: WKDownload, respondTo challenge: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
    Self.answer(challenge)
  }
}

var given: [String: String] = [:], windowless = false
var rest = Array(CommandLine.arguments.dropFirst())
while let name = rest.first {
  rest.removeFirst()
  if name == "--windowless" { windowless = true } else if let value = rest.first {
    given[name] = value
    rest.removeFirst()
  }
}
guard let door = given["--door"].flatMap(UInt16.init).flatMap({ NWEndpoint.Port(rawValue: $0) }), door.rawValue > 0, let folder = given["--folder"]
else { stop("Usage: PactClean --door <port> --folder <folder>") }

let app = NSApplication.shared
app.setActivationPolicy(windowless ? .prohibited : .accessory)
let clean = Clean(folder: folder)
clean.start(door: door, address: given["--url"], windowless: windowless)

listen(clean)
app.run()
