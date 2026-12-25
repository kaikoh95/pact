// Pact's window: the page at /, under the cover until it is there. Closing it stops nothing.
import AppKit
import Hand

@MainActor final class MainWindow: NSObject, NSWindowDelegate {
  let window: NSWindow
  private let quiet: Bool
  private let container = NSView()
  private var cover: Cover!
  private(set) var page: Page?
  private var loaded = false
  private var waiting: String? // an address for a page that isn't there yet
  private var at: String? // the address the page shows now, as it last said
  private var choosing = false // the window for choosing a folder is open
  var shown: () -> Void = {} // the page is there
  private var again: () -> Void = {}
  var cameForward: () -> Void = {}
  var showsChanged: (Bool) -> Void = { _ in }
  var titleDoubleClicked: () -> Void = {}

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

  /// One plain line over the window, with a button that tries again.
  func trouble(_ words: String, again retry: @escaping () -> Void) {
    again = { [weak self] in
      self?.cover.show(nil)
      self?.cover.isHidden = self?.loaded == true
      retry()
    }
    cover.isHidden = false
    cover.show((words: words, button: "Try again"))
  }

  /// No service: the mark, or a sentence with a button.
  func down(_ sorry: (words: String, button: String)?, again: @escaping () -> Void) {
    page?.view.removeFromSuperview()
    page = nil
    loaded = false
    at = nil
    self.again = again
    cover.isHidden = false
    cover.show(sorry)
  }

  /// The address the page shows, while this window is the one in front and can be seen. Nil: nobody is looking at it.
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
    case .areas, .go, .typing: break
    }
  }

  /// The Mac's own window for choosing, on this window and starting in Documents. The page is told the folder, or
  /// that none was chosen. One at a time: a second ask while it is open is answered by the first.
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

  /// An empty part of its top edge was pressed. The page lies under the title bar, so moving the window and the
  /// double click are the app's to do.
  func topPressed(_ press: NSEvent, held: Bool) {
    if press.clickCount == 2 { titleDoubleClicked() } else if held { window.performDrag(with: press) }
  }
}

/// What a double click on a title bar does, as System Settings has it.
enum TitleBar {
  case zoom, miniaturize, nothing
  init(_ setting: String?) {
    self = setting == "Minimize" ? .miniaturize : setting == "None" ? .nothing : .zoom
  }
}
