import AppKit
import Hand

@MainActor final class MainWindow: NSObject, NSWindowDelegate {
  let window: NSWindow
  private let quiet: Bool
  private let container = NSView()
  private var cover: Cover!
  private(set) var page: Page?
  private var loaded = false
  private var waiting: String?
  private var at: String?
  private var choosing = false
  var shown: () -> Void = {}
  private var again: () -> Void = {}
  var cameForward: () -> Void = {}
  var showsChanged: (Bool) -> Void = { _ in }
  var titleDoubleClicked: () -> Void = {}

  init(quiet: Bool, mark: NSImage, again: @escaping () -> Void) {
    self.quiet = quiet
    window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1100, height: 760), styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                      backing: .buffered, defer: false)
    window.title = "Pact"
    window.titleVisibility = .hidden
    window.titlebarAppearsTransparent = true
    window.isReleasedWhenClosed = false
    window.backgroundColor = Cover.paper
    window.contentMinSize = NSSize(width: 375, height: 480)
    window.contentView = container
    window.center()
    if !quiet { window.setFrameAutosaveName("Pact") }
    self.again = again
    super.init()
    window.delegate = self
    titleDoubleClicked = { [window] in
      switch TitleBar(UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick")) {
      case .zoom: window.performZoom(nil)
      case .miniaturize: window.performMiniaturize(nil)
      case .nothing: break
      }
    }
    cover = Cover(mark: mark) { [weak self] in self?.again() }
    cover.frame = container.bounds
    cover.autoresizingMask = [.width, .height]
    container.addSubview(cover)
  }

  func windowDidBecomeKey(_ notification: Notification) { cameForward() }
  func windowWillClose(_ notification: Notification) { showsChanged(false) }
  func windowDidMiniaturize(_ notification: Notification) { showsChanged(false) }
  func windowDidDeminiaturize(_ notification: Notification) { showsChanged(true) }
  /// Also how a window that was closed is noticed to be back.
  func windowDidChangeOcclusionState(_ notification: Notification) { showsChanged(window.isVisible && !window.isMiniaturized) }

  func show() {
    if quiet { window.orderBack(nil) } else { window.makeKeyAndOrderFront(nil) }
  }

  func bringForward() {
    if window.isMiniaturized { window.deminiaturize(nil) }
    if !quiet { NSApp.activate() }
    show()
  }

  func up(_ page: Page) {
    self.page = page
    loaded = false
    page.heard = { [weak self] in self?.heard($0) }
    page.loaded = { [weak self] in self?.arrived() }
    page.failed = { [weak self, weak page] in
      self?.loaded = false
      self?.trouble("Pact's window couldn't load.") { page?.load() }
    }
    page.gaveUp = { [weak self, weak page] in
      self?.loaded = false
      self?.trouble("Pact's window keeps stopping.") { page?.load() }
    }
    page.lost = { [weak self] in self?.loaded = false }
    page.view.frame = container.bounds
    page.view.autoresizingMask = [.width, .height]
    container.addSubview(page.view, positioned: .below, relativeTo: cover)
    page.load()
  }

  func trouble(_ words: String, again retry: @escaping () -> Void) {
    again = { [weak self] in
      self?.cover.show(nil)
      self?.cover.isHidden = self?.loaded == true
      retry()
    }
    cover.isHidden = false
    cover.show((words: words, button: "Try again"))
  }

  func down(_ sorry: (words: String, button: String)?, again: @escaping () -> Void) {
    page?.view.removeFromSuperview()
    page = nil
    loaded = false
    at = nil
    self.again = again
    cover.isHidden = false
    cover.show(sorry)
  }

  var inFrontAt: String? {
    loaded && NSApp.isActive && window.isKeyWindow && window.isVisible && !window.isMiniaturized && window.occlusionState.contains(.visible) ? at : nil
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
    switch message {
    case .drag: if let press = page?.view.pressed { topPressed(press, held: NSEvent.pressedMouseButtons & 1 == 1) }
    case .folder: Task { [weak self] in await self?.chooseFolder() }
    case .at(let address): at = address
    case .areas, .go, .typing, .open, .call: break
    }
  }

  private func chooseFolder() async {
    guard !choosing else { return }
    choosing = true
    let panel = NSOpenPanel()
    panel.canChooseFiles = false
    panel.canChooseDirectories = true
    panel.canCreateDirectories = true
    panel.allowsMultipleSelection = false
    panel.directoryURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first
    panel.message = "Choose where to save the copy"
    panel.prompt = "Save Here"
    let answer = await panel.beginSheetModal(for: window)
    choosing = false
    page?.say(.folder(answer == .OK ? panel.url?.path : nil))
  }

  /// The page lies under the title bar, so moving the window and the double click are the app's to do.
  func topPressed(_ press: NSEvent, held: Bool) {
    if press.clickCount == 2 { titleDoubleClicked() } else if held { window.performDrag(with: press) }
  }
}

enum TitleBar {
  case zoom, miniaturize, nothing
  init(_ setting: String?) {
    self = setting == "Minimize" ? .miniaturize : setting == "None" ? .nothing : .zoom
  }
}
