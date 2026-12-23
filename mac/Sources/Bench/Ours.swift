// Our own windows: a WKWebView behind everything, or a grey cover in front.
import AppKit
import WebKit

@MainActor enum Ours {
  static func start(url: String?, at place: CGRect, second: Bool = false) {
    let screen = NSScreen.screens[0].frame.height
    let frame = NSRect(x: place.minX, y: screen - place.maxY, width: place.width, height: place.height)
    let window = NSWindow(contentRect: frame, styleMask: url == nil ? [.borderless] : [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    var web: WKWebView?
    if let url {
      window.title = "Pact bench"
      let configuration = WKWebViewConfiguration()
      configuration.websiteDataStore = .nonPersistent()
      configuration.mediaTypesRequiringUserActionForPlayback = []
      let view = WKWebView(frame: NSRect(origin: .zero, size: frame.size), configuration: configuration)
      window.contentView = view
      view.load(URLRequest(url: URL(string: url)!))
      web = view
      window.orderBack(nil)
    } else {
      window.title = "Pact cover"
      window.backgroundColor = .darkGray
      window.isOpaque = true
      window.hasShadow = false
      window.orderFrontRegardless()
    }
    endings.append { window.close() }
    report(second ? ["second": window.windowNumber] : ["pid": Int(getpid()), "window": window.windowNumber])
    if second { return }

    listen { line in
      guard let line else { finish() }
      let parts = line.split(separator: " ", maxSplits: 1).map(String.init)
      let numbers = parts.count > 1 ? parts[1].split(separator: " ").compactMap { Double($0) } : []
      switch parts.first {
      case "move": window.setFrameOrigin(NSPoint(x: numbers[0], y: screen - numbers[1] - window.frame.height))
      case "size":
        var new = window.frame
        new.origin.y += new.height - numbers[1]
        new.size = NSSize(width: numbers[0], height: numbers[1])
        window.setFrame(new, display: true)
      case "js":
        web?.evaluateJavaScript(parts[1]) { value, error in report(["js": "\(value ?? "-")", "failed": error != nil]) }
      // Another window of the same app, behind: second <url> <x> <y>
      case "second":
        let asked = parts[1].split(separator: " ").map(String.init)
        start(url: asked[0], at: CGRect(x: Double(asked[1])!, y: Double(asked[2])!, width: place.width, height: place.height), second: true)
      case "back": window.orderBack(nil)
      case "top": window.orderFrontRegardless()
      default: finish()
      }
    }
  }
}
