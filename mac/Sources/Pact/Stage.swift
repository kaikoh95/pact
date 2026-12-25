// The layer over the window that Pact is using: where it lies, when it shows, and whose a click is.
import AppKit
import Hand

@MainActor final class Stage {
  private let panel: Panel
  private let desk: Desk
  private let quiet: Bool // never take the keyboard: the app is being tried
  private let say: (FromApp) -> Void

  private var target: Seen?
  private var frame = CGRect.zero
  private var areas = Areas(frames: [])
  private var pointing = Pointing()
  private var unfollow: (() -> Void)?
  private var unlisten: (() -> Void)? // set only while the layer shows
  private var again: Task<Void, Never>?
  private(set) var page: Page? // held for as long as the layer is

  init(panel: Panel, desk: Desk, quiet: Bool, say: @escaping (FromApp) -> Void) {
    (self.panel, self.desk, self.quiet, self.say) = (panel, desk, quiet, say)
    panel.keyboardChanged = { [weak self] in self?.tellHands() }
  }

  func over(_ window: Seen?) {
    if window?.id != target?.id {
      hide()
      unfollow?()
      target = window
      unfollow = window.map { desk.follow($0) { [weak self] in self?.saw($0) } }
    }
    look(order: false)
  }

  /// The parts of the layer that take clicks, as the page says.
  func take(_ frames: [Frame]) {
    areas = Areas(frames: frames)
    tellHands()
    pointer(desk.pointer())
  }

  func typing(_ on: Bool) {
    panel.takesKeys = on
    guard !quiet, let target, unlisten != nil else { return }
    if on {
      panel.makeKey() // Pact stays in the background
    } else if panel.hasKeyboard {
      desk.remove(panel) // which hands the keyboard back
      desk.order(panel, target.id)
    }
  }

  /// `at` is where the pointer is, as AppKit counts.
  func pointer(_ at: NSPoint?) {
    guard unlisten != nil, let at else { return }
    let own = inside(at)
    // While a button is down, what began with one window stays with it.
    if !desk.buttonDown() { panel.ignoresMouseEvents = !(own.map(areas.takes) ?? false) }
    tell(own)
  }

  func clicked(_ at: NSPoint) {
    guard unlisten != nil else { return }
    let own = inside(at)
    if let what = areas.clicked(own ?? .zero, inWindow: own != nil) { say(.clicked(what)) }
  }

  /// The point as the window's own, if it is over the window and nothing lies over that place.
  private func inside(_ at: NSPoint) -> CGPoint? {
    guard let target, let own = Screen.inside(at, of: frame, tall: desk.tall()) else { return nil }
    let top = desk.top(at)
    return top == Int(target.id) || top == panel.windowNumber ? own : nil
  }

  private func tell(_ point: CGPoint?) {
    again?.cancel()
    switch pointing.saw(point, at: desk.now()) {
    case .nothing: break
    case .tell(let point): say(.pointer(point))
    case .later(let wait):
      again = Task { [weak self] in
        try? await Task.sleep(for: wait)
        if !Task.isCancelled, let self { self.pointer(self.desk.pointer()) }
      }
    }
  }

  private func saw(_ what: Seeing) {
    switch what {
    case .moved: look(order: false)
    case .changed: look(order: true)
    case .pointer:
      if desk.buttonDown() { look(order: false) } // a window may be being dragged
      pointer(desk.pointer())
    case .clicked(let at): clicked(at)
    }
  }

  /// Puts the layer where its window is now, or takes it away if the window isn't on the screen.
  private func look(order: Bool) {
    guard let target else { return }
    guard let place = desk.place(target.id) else { return hide() }
    let shifted = place != frame
    frame = place
    let new = Screen.cocoa(place, tall: desk.tall())
    let moved = new != panel.frame
    if moved { panel.setFrame(new, display: false) }
    let appeared = unlisten == nil
    if appeared { unlisten = desk.listen { [weak self] in self?.saw($0) } }
    if appeared || order { desk.order(panel, target.id) }
    if appeared || shifted { tellHands() }
    if appeared || moved || order { pointer(desk.pointer()) }
  }

  private func hide() {
    guard unlisten != nil else { return }
    tell(nil)
    unlisten?()
    unlisten = nil
    panel.takesKeys = false
    panel.ignoresMouseEvents = true
    desk.remove(panel)
    tellHands()
  }

  /// The hands watch for the person. A click on one of the layer's areas, and typing in it, is no touch of the window.
  private func tellHands() {
    let showing = unlisten != nil
    desk.layer(showing ? areas.frames.map { CGRect(x: frame.minX + $0.x, y: frame.minY + $0.y, width: $0.w, height: $0.h) } : [],
               showing && panel.hasKeyboard)
  }
}

extension Stage {
  /// The layer's page in its panel, loaded once and then only hidden. The stage keeps the page: nothing else does.
  static func of(_ page: Page, panel: Panel, desk: Desk, quiet: Bool, go: @escaping (String) -> Void,
                 waits: [Duration] = [.seconds(1), .seconds(2), .seconds(5)],
                 trouble: @escaping (String, @escaping () -> Void) -> Void = { _, _ in }) -> Stage {
    panel.acceptsMouseMovedEvents = true
    page.view.frame = NSRect(origin: .zero, size: panel.frame.size)
    page.view.autoresizingMask = [.width, .height]
    panel.contentView = page.view
    let stage = Stage(panel: panel, desk: desk, quiet: quiet) { page.say($0) }
    stage.page = page
    page.heard = { [weak stage] message in
      switch message {
      case .areas(let frames): stage?.take(frames)
      case .typing(let on): stage?.typing(on)
      case .go(let address): go(address)
      case .at, .drag, .folder: break
      }
    }
    // With its page gone, nothing of the layer takes clicks or has the keyboard.
    page.lost = { [weak stage] in
      stage?.take([])
      stage?.typing(false)
    }
    var tried = 0
    let loaded = page.loaded
    page.loaded = { tried = 0; loaded() }
    page.failed = { [weak page] in
      page?.lost()
      guard tried < waits.count else {
        return trouble("What Pact shows over other windows couldn't load.") { tried = 0; page?.load() }
      }
      let wait = waits[tried]
      tried += 1
      Task { [weak page] in
        try? await Task.sleep(for: wait)
        page?.load()
      }
    }
    page.gaveUp = { [weak page] in trouble("What Pact shows over other windows keeps stopping.") { page?.load() } }
    page.load()
    return stage
  }
}
