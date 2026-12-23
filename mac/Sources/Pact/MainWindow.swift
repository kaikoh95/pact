// Pact's window: the page at /, under the cover until it is there. Closing it stops nothing.
import AppKit
import Hand

@MainActor final class MainWindow {
  let window: NSWindow
  private let quiet: Bool
  private let container = NSView()
  private var cover: Cover!
  private(set) var page: Page?
  private var loaded = false
  private var waiting: String? // an address for a page that isn't there yet
  var shown: () -> Void = {} // the page is there
  private var again: () -> Void = {}

  /// `quiet`: the app is being tried. The window opens behind everything and nothing is activated.
  init(quiet: Bool, mark: NSImage, again: @escaping () -> Void) {
    self.quiet = quiet
    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1100, height: 760), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                      backing: .buffered, defer: false)
    window.title = "Pact" // never the page's
    window.titleVisibility = .hidden
    window.titlebarAppearsTransparent = true
    window.isReleasedWhenClosed = false
    window.backgroundColor = Cover.paper
    window.contentMinSize = NSSize(width: 375, height: 480)
    window.contentView = container
    window.center()
    if !quiet { window.setFrameAutosaveName("Pact") }
    self.again = again
    cover = Cover(mark: mark) { [unowned self] in self.again() }
    cover.frame = container.bounds
    cover.autoresizingMask = [.width, .height]
    container.addSubview(cover)
  }

  func show() {
    if quiet { window.orderBack(nil) } else { window.makeKeyAndOrderFront(nil) }
  }

  /// From the Dock, the menu bar or the layer.
  func bringForward() {
    if window.isMiniaturized { window.deminiaturize(nil) }
    if !quiet { NSApp.activate() }
    show()
  }

  /// The service is up: load the page under the cover.
  func up(_ page: Page) {
    self.page = page
    loaded = false
    page.heard = { [weak self] in self?.heard($0) }
    page.loaded = { [weak self] in self?.arrived() }
    page.failed = { [weak self, weak page] in
      guard let self else { return }
      loaded = false
      again = { [weak self] in self?.cover.show(nil); page?.load() }
      cover.isHidden = false
      cover.show((words: "Pact's window couldn't load.", button: "Try again"))
    }
    page.view.frame = container.bounds
    page.view.autoresizingMask = [.width, .height]
    container.addSubview(page.view, positioned: .below, relativeTo: cover)
    page.load()
  }

  /// No service: the mark, or a sentence with a button.
  func down(_ sorry: (words: String, button: String)?, again: @escaping () -> Void) {
    page?.view.removeFromSuperview()
    page = nil
    loaded = false
    self.again = again
    cover.isHidden = false
    cover.show(sorry)
  }

  func go(_ address: String) {
    if loaded { page?.say(.go(address)) } else { waiting = address }
  }

  private func arrived() {
    loaded = true
    cover.isHidden = true
    window.makeFirstResponder(page?.view)
    if let waiting { page?.say(.go(waiting)) }
    waiting = nil
    shown()
  }

  private func heard(_ message: ToApp) {
    // Pressed on an empty part of its top edge, and still held.
    if case .drag = message, NSEvent.pressedMouseButtons & 1 == 1, let press = page?.view.pressed { window.performDrag(with: press) }
  }
}
