// Shows a page in Safari's engine, off the screen: page <url> <seconds> <width> <height> [picture.png]
import AppKit
import WebKit
let arg = CommandLine.arguments, W = Double(arg[3])!, H = Double(arg[4])!
let app = NSApplication.shared; app.setActivationPolicy(.prohibited)
let corners: @convention(block) (AnyObject) -> AnyObject? = { _ in nil }
if let m = class_getInstanceMethod(WKWebView.self, NSSelectorFromString("_cornerConfiguration")) { method_setImplementation(m, imp_implementationWithBlock(corners)) }
let config = WKWebViewConfiguration(); config.websiteDataStore = .nonPersistent(); config.mediaTypesRequiringUserActionForPlayback = []
class Says: NSObject, WKScriptMessageHandler { func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) { print(m.body); fflush(stdout) } }
config.userContentController.add(Says(), name: "say")
let view = WKWebView(frame: NSRect(x: 0, y: 0, width: W, height: H), configuration: config)
view.setValue(false, forKey: "windowOcclusionDetectionEnabled")
let window = NSWindow(contentRect: NSRect(x: -6000, y: -6000, width: W, height: H), styleMask: [.borderless], backing: .buffered, defer: false)
window.contentView = view; window.orderFrontRegardless()
view.load(URLRequest(url: URL(string: arg[1])!))
Task { @MainActor in
  try? await Task.sleep(for: .seconds(Double(arg[2])!))
  if arg.count > 5, let i = try? await view.takeSnapshot(configuration: nil), let t = i.tiffRepresentation, let p = NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:]) { try? p.write(to: URL(fileURLWithPath: arg[5])) }
  exit(0)
}
app.run()
