// PactClean: the clean window. A stranger's page, driven by somebody else's words, on the helper's Mac, so it has nothing
// of anybody's: a store of its own that is gone with the program, no way out but the service's doorway, nothing to open
// but web addresses, and no answer to any question for a password or a certificate. It never comes to the front.
//
// PactClean --door <port> --folder <for downloads> [--url <address>] [--windowless]. The hands give no address at the start.
// In: one line of {"open": address} at a time. It ends when that ends. Out: one line of JSON for each thing that happens.
import AppKit
import AVFoundation
import Network
import Security
import WebKit

func stop(_ words: String) -> Never {
  FileHandle.standardError.write(Data("\(words)\n".utf8))
  exit(1)
}

/// Nothing told is longer than this: an address can be a whole file (data:), and a line goes through the hands to the service.
let mostSigns = 2000

func say(_ line: [String: String]) {
  guard var bytes = try? JSONSerialization.data(withJSONObject: line.mapValues { String($0.prefix(mostSigns)) }, options: .withoutEscapingSlashes) else { return }
  bytes.append(0x0A)
  try? FileHandle.standardOutput.write(contentsOf: bytes)
}

// What a part may download: 10 files, 100 MB in all, those still coming counted with those saved.
let mostBytes: Int64 = 100 * 1024 * 1024
let mostFiles = 10
/// A download that hasn't grown for this long is stopped: a server that goes silent would keep its file there for the whole part.
let stalled: TimeInterval = 60
/// What a download is called until it is whole. Whatever has this name in a part's folder is unfinished, also after a
/// crash: this program clears them at its start, and the hands (Clean.swift) when it has gone. The same word is there.
let unfinished = ".pact-coming-"

// What a page may take of the Mac. The page's process is looked at every 2 seconds.
/// More memory than this and the page is ended. The number is ours: big enough for a heavy site, far under what hurts a Mac.
let mostMemory: UInt64 = 1024 * 1024 * 1024
/// A page that hasn't started loading this long after it was asked for is stuck in the page before: that one is ended.
let stuck: TimeInterval = 10

// WebKit goes past a proxy to this Mac and to addresses written as numbers: these it may not load at all.
let near = [
  "[0-9.]+", "\\[", "([^/:?#]*\\.)?localhost\\.?", "[^/:?#]*\\.local\\.?", "[^./:?#\\[\\]@]+\\.?",
]
let blocked = near.flatMap { host in
  // With and without a name before the address. A content rule knows no "or".
  ["^[a-z]+://\(host)", "^[a-z]+://[^/?#]*@\(host)"].map { $0 + (host == "\\[" ? "" : "[:/]") }
} + ["^wss?://"]
// No WebSocket at all, also from a worker, which no script of ours reaches. WebKit's WebSockets go past the doorway, and one
// that a far site sends on (302) to this Mac or its network was followed there: the list sees only the first address.

/// Whether a host is this Mac or written as a number, as the list above has it. For what the list is asked too late.
func isNear(_ host: String) -> Bool {
  let name = host.lowercased()
  return name.range(of: #"^[0-9.]+$|^\[|:|^localhost\.?$|\.localhost\.?$|\.local\.?$|^[^.]+\.?$"#, options: .regularExpression) != nil
}

/// A store that is never saved and that connects to no server before a page really loads from it. Pressing a link to a
/// near address made WebKit connect there ahead of the load, before the list refused it. Private to WebKit: without it,
/// the plain store, and the navigation is still refused below.
@MainActor func cleanStore() -> WKWebsiteDataStore {
  let plain = WKWebsiteDataStore.nonPersistent()
  let make = NSSelectorFromString("initNonPersistentConfiguration"), with = NSSelectorFromString("_initWithConfiguration:"), off = NSSelectorFromString("setAllowsServerPreconnect:")
  guard let kind = NSClassFromString("_WKWebsiteDataStoreConfiguration") as? NSObject.Type, kind.instancesRespond(to: make), kind.instancesRespond(to: off),
        WKWebsiteDataStore.instancesRespond(to: with),
        let raw = (kind as AnyObject).perform(NSSelectorFromString("alloc"))?.takeUnretainedValue() as? NSObject,
        let settings = raw.perform(make)?.takeUnretainedValue() as? NSObject else { return plain }
  settings.setValue(false, forKey: "allowsServerPreconnect")
  guard let empty = (WKWebsiteDataStore.self as AnyObject).perform(NSSelectorFromString("alloc"))?.takeUnretainedValue() as? NSObject,
        let store = empty.perform(with, with: settings)?.takeUnretainedValue() as? WKWebsiteDataStore, !store.isPersistent else { return plain }
  return store
}

/// Nothing of the page's reaches the Mac beside the window: the clipboard is a board of this program's own, nothing is
/// said aloud, and no sheet of the helper's apps and people opens. All three were reached by a page after one press.
@MainActor func keepIn() {
  let own = NSPasteboard.withUniqueName()
  if let meta = object_getClass(NSPasteboard.self) {
    let general: @convention(block) (AnyObject) -> NSPasteboard = { _ in own }
    let named: @convention(block) (AnyObject, AnyObject?) -> NSPasteboard = { _, _ in own }
    if let method = class_getInstanceMethod(meta, NSSelectorFromString("generalPasteboard")) { method_setImplementation(method, imp_implementationWithBlock(general)) }
    if let method = class_getInstanceMethod(meta, NSSelectorFromString("pasteboardWithName:")) { method_setImplementation(method, imp_implementationWithBlock(named)) }
  }
  let silent: @convention(block) (AnyObject, AnyObject?) -> Void = { _, _ in }
  if let method = class_getInstanceMethod(AVSpeechSynthesizer.self, NSSelectorFromString("speakUtterance:")) { method_setImplementation(method, imp_implementationWithBlock(silent)) }
  let unshown: @convention(block) (AnyObject, NSRect, AnyObject?, UInt) -> Void = { _, _, _, _ in }
  if let method = class_getInstanceMethod(NSSharingServicePicker.self, NSSelectorFromString("showRelativeToRect:ofView:preferredEdge:")) { method_setImplementation(method, imp_implementationWithBlock(unshown)) }
  // A colour field brought up the Mac's colour picker, which also wrote its settings to the helper's disk. WebKit shows
  // it in a popover, and nothing of this program's needs one. The colour panel itself is never put on the screen either:
  // as a method of its own, since the one it has is every window's.
  if let method = class_getInstanceMethod(NSPopover.self, NSSelectorFromString("showRelativeToRect:ofView:preferredEdge:")) { method_setImplementation(method, imp_implementationWithBlock(unshown)) }
  for name in ["orderFront:", "makeKeyAndOrderFront:"] {
    let selector = NSSelectorFromString(name)
    if let method = class_getInstanceMethod(NSColorPanel.self, selector) { class_replaceMethod(NSColorPanel.self, selector, imp_implementationWithBlock(silent), method_getTypeEncoding(method)) }
  }
}

@MainActor
final class Clean: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
  private let folder: String
  private var view: WKWebView!
  private var window: NSWindow?
  private struct Coming {
    let download: WKDownload
    let path, name, from: String // where it is until it is whole, what it will be called, where it came from
    let order: Int
    var size: Int64 = 0
    var grew = ProcessInfo.processInfo.systemUptime
  }
  private var coming: [ObjectIdentifier: Coming] = [:]
  private var began = 0
  private var saved: (bytes: Int64, files: Int) = (0, 0)
  private var watch: Timer?
  private var ready = false, waiting: String?
  /// What was asked for and hasn't started loading yet, and until when it may take.
  private var due: (url: URL, by: TimeInterval)?
  /// The page's process was ended by this program: that it has gone is not told as a failure.
  private var ended = false

  init(folder: String) { self.folder = folder }

  private static func web(_ url: URL?) -> Bool { ["http", "https", "about", "blob", "data"].contains(url?.scheme?.lowercased() ?? "") }

  func open(_ address: String) {
    guard ready else { return waiting = address }
    guard let url = URL(string: address), let scheme = url.scheme?.lowercased() else { return say(["refused": ""]) }
    guard scheme == "http" || scheme == "https" else { return say(["refused": scheme]) }
    due = (url, ProcessInfo.processInfo.systemUptime + stuck)
    view.load(URLRequest(url: url))
  }

  // MARK: What a page may take of the Mac

  private var page: pid_t? {
    guard view.responds(to: NSSelectorFromString("_webProcessIdentifier")), let pid = (view.value(forKey: "_webProcessIdentifier") as? NSNumber)?.int32Value, pid > 0 else { return nil }
    return pid
  }

  /// The memory a process holds, as Activity Monitor counts it, compressed memory too. Nothing where macOS doesn't say.
  private static func memory(_ pid: pid_t) -> UInt64? {
    var use = rusage_info_v4()
    let said = withUnsafeMutablePointer(to: &use) { $0.withMemoryRebound(to: rusage_info_t?.self, capacity: 1) { proc_pid_rusage(pid, RUSAGE_INFO_V4, $0) } }
    return said == 0 ? use.ri_phys_footprint : nil
  }

  /// The page's process is ended, by WebKit where it can, and the window is empty until the next load.
  private func endPage() {
    ended = true
    let end = NSSelectorFromString("_killWebContentProcessAndResetState")
    if view.responds(to: end) { view.perform(end) } else if let page { kill(page, SIGKILL) }
  }

  private func look() {
    if let asked = due, ProcessInfo.processInfo.systemUptime > asked.by {
      // Once: the new page has a process of its own, and nothing of the old one's is in its way.
      due = nil
      endPage()
      view.load(URLRequest(url: asked.url))
    } else if let page, let memory = Self.memory(page), memory > mostMemory {
      say(["tooHeavy": view.url?.absoluteString ?? ""])
      due = nil
      endPage()
    }
  }

  func start(door: NWEndpoint.Port, address: String?, windowless: Bool) {
    let config = WKWebViewConfiguration()
    let store = cleanStore()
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
      for (const name of ["geolocation", "credentials", "mediaDevices", "share", "canShare", "clipboard"]) delete Navigator.prototype[name]
      for (const name of ["RTCPeerConnection", "webkitRTCPeerConnection", "RTCDataChannel", "WebTransport", "WebSocket", "speechSynthesis", "SpeechSynthesisUtterance"]) delete window[name]
      """, injectionTime: .atDocumentStart, forMainFrameOnly: false))

    view = WKWebView(frame: NSRect(x: 0, y: 0, width: 1200, height: 800), configuration: config)
    view.navigationDelegate = self
    view.uiDelegate = self
    if view.responds(to: NSSelectorFromString("_setPageMuted:")) { view.setValue(1, forKey: "pageMuted") }
    if view.responds(to: NSSelectorFromString("_setCanUseCredentialStorage:")) { view.setValue(false, forKey: "canUseCredentialStorage") }
    if !windowless { show() }
    // What an earlier program for this part left unfinished, if it was killed.
    for name in (try? FileManager.default.contentsOfDirectory(atPath: folder)) ?? [] where name.hasPrefix(unfinished) { try? FileManager.default.removeItem(atPath: "\(folder)/\(name)") }
    Timer.scheduledTimer(withTimeInterval: 2, repeats: true) { _ in MainActor.assumeIsolated { self.look() } }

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

  /// Unfinished downloads go with the program, and so does anything AppKit kept of it for the next time. Only where the
  /// program stands alone: inside the app its preferences are the app's own, and those stay.
  func end() {
    for one in coming.values { try? FileManager.default.removeItem(atPath: one.path) }
    guard Bundle.main.bundleIdentifier == nil else { return }
    UserDefaults.standard.removePersistentDomain(forName: ProcessInfo.processInfo.processName)
    CFPreferencesAppSynchronize(kCFPreferencesCurrentApplication)
  }

  // MARK: Where it may go

  func webView(_ view: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
    guard Self.web(action.request.url) else {
      say(["refused": action.request.url?.scheme ?? ""])
      return .cancel
    }
    // The list would refuse it too, but only once WebKit has gone there: a near address is never set out for.
    if let host = action.request.url?.host, ["http", "https"].contains(action.request.url?.scheme?.lowercased() ?? ""), isNear(host) {
      say(["refused": "near"])
      return .cancel
    }
    if action.shouldPerformDownload { return .download }
    // Allowed, and never handed to an app that claims the address (WebKit's own, unnamed, value).
    return WKNavigationActionPolicy(rawValue: WKNavigationActionPolicy.allow.rawValue + 2) ?? .allow
  }

  func webView(_ view: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
    let attached = (response.response as? HTTPURLResponse)?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased().hasPrefix("attachment") == true
    // A PDF shown in the window comes with a button that opens it in the helper's own Preview: it is a download instead.
    let pdf = response.response.mimeType?.lowercased() == "application/pdf"
    return attached || pdf || !response.canShowMIMEType ? .download : .allow
  }

  func webView(_ view: WKWebView, respondTo challenge: URLAuthenticationChallenge) async -> (URLSession.AuthChallengeDisposition, URLCredential?) {
    Self.answer(challenge)
  }

  /// The server's own certificate is checked as always. Everything else that asks for something of the Mac's gets nothing.
  /// A certificate can name an address to fetch its issuer from, and the Mac's own trust service would go there with all of
  /// the Mac's network, near addresses too. So it is checked here, with fetching off: a site that needs it isn't trusted.
  private static func answer(_ challenge: URLAuthenticationChallenge) -> (URLSession.AuthChallengeDisposition, URLCredential?) {
    guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust, let trust = challenge.protectionSpace.serverTrust else { return (.cancelAuthenticationChallenge, nil) }
    SecTrustSetPolicies(trust, SecPolicyCreateSSL(true, challenge.protectionSpace.host as CFString))
    SecTrustSetNetworkFetchAllowed(trust, false)
    return SecTrustEvaluateWithError(trust, nil) ? (.useCredential, URLCredential(trust: trust)) : (.cancelAuthenticationChallenge, nil)
  }

  /// The page's process answers: what was asked for is on its way.
  func webView(_ view: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) { (due, ended) = (nil, false) }

  func webView(_ view: WKWebView, didFinish navigation: WKNavigation!) { say(["loaded": view.url?.absoluteString ?? ""]) }

  func webView(_ view: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
    say(["failed": ((error as NSError).userInfo[NSURLErrorFailingURLStringErrorKey] as? String) ?? ""])
  }

  func webViewWebContentProcessDidTerminate(_ view: WKWebView) {
    if ended { return ended = false }
    say(["failed": view.url?.absoluteString ?? ""])
  }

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
    // What a page made itself (blob:, data:) came from that page. A data: address is the file itself.
    let made = ["blob", "data"].contains(response.url?.scheme?.lowercased() ?? "")
    let from = String(((made ? view.url : response.url)?.absoluteString ?? "").prefix(mostSigns))
    if response.expectedContentLength > mostBytes - held() || saved.files + coming.count >= mostFiles {
      say(["tooBig": from])
      return nil
    }
    // Cut first: a dot that the cut brought to the front would hide the file.
    var name = String((suggestedFilename as NSString).lastPathComponent.unicodeScalars.filter { !CharacterSet.controlCharacters.contains($0) }.map(Character.init))
    name = String(String(name.suffix(120)).drop { $0 == "." || $0 == " " })
    if name.isEmpty || name.contains("/") { name = "file" }
    let path = "\(folder)/\(unfinished)\(UUID().uuidString)"
    began += 1
    coming[ObjectIdentifier(download)] = Coming(download: download, path: path, name: name, from: from, order: began)
    watching()
    return URL(fileURLWithPath: path)
  }

  private static func size(_ path: String) -> Int64 { ((try? FileManager.default.attributesOfItem(atPath: path))?[.size] as? Int64) ?? 0 }

  /// The bytes of what is saved and of everything that is coming, together.
  private func held() -> Int64 { coming.values.reduce(saved.bytes) { $0 + $1.size } }

  private func drop(_ key: ObjectIdentifier, as word: String) {
    guard let one = coming.removeValue(forKey: key) else { return }
    one.download.cancel { _ in MainActor.assumeIsolated { try? FileManager.default.removeItem(atPath: one.path) } }
    say([word: one.from])
  }

  /// A file that didn't say how big it is, or said less, is stopped on the way: the newest first, when all together are
  /// over. So is one that has stopped growing.
  private func watching() {
    guard watch == nil else { return }
    watch = Timer.scheduledTimer(withTimeInterval: 0.05, repeats: true) { _ in
      MainActor.assumeIsolated {
        let now = ProcessInfo.processInfo.systemUptime
        for (key, one) in self.coming {
          let size = max(Self.size(one.path), one.download.progress.completedUnitCount)
          if size > one.size {
            self.coming[key]?.size = size
            self.coming[key]?.grew = now
          }
        }
        for (key, one) in self.coming where now - one.grew > stalled { self.drop(key, as: "failed") }
        for one in self.coming.values.sorted(by: { $0.order > $1.order }) where self.held() > mostBytes { self.drop(ObjectIdentifier(one.download), as: "tooBig") }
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
    guard held() + size <= mostBytes else {
      try? FileManager.default.removeItem(atPath: one.path)
      return say(["tooBig": one.from])
    }
    // Only now under its own name, beside what is already there.
    var path = "\(folder)/\(one.name)", n = 1
    while FileManager.default.fileExists(atPath: path) {
      n += 1
      path = "\(folder)/\(n) \(one.name)"
    }
    guard (try? FileManager.default.moveItem(atPath: one.path, toPath: path)) != nil else {
      try? FileManager.default.removeItem(atPath: one.path)
      return say(["failed": one.from])
    }
    saved = (saved.bytes + size, saved.files + 1)
    try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: path)
    var url = URL(fileURLWithPath: path), values = URLResourceValues()
    values.quarantineProperties = [
      kLSQuarantineAgentNameKey as String: "Pact",
      kLSQuarantineTypeKey as String: kLSQuarantineTypeWebDownload as String,
      kLSQuarantineDataURLKey as String: one.from,
    ]
    guard (try? url.setResourceValues(values)) != nil else { return _ = try? FileManager.default.removeItem(atPath: path) }
    say(["downloaded": path, "from": one.from])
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
keepIn()
let clean = Clean(folder: folder)
clean.start(door: door, address: given["--url"], windowless: windowless)

listen(clean)
app.run()
