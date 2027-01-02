import AppKit
import Hand

@MainActor final class Stage {
  private let panel: Panel
  private let desk: Desk
  private let quiet: Bool
  private let say: (FromApp) -> Void

  private var shown = false
  private var working = false
  private var summoned = false
  private var open = false
  private var on: Bool { shown || summoned }
  private var pacts = false
  private var frame = CGRect.zero
  private var areas = Areas(frames: [])
  private var pointing = Pointing()
  private var unfollow: (() -> Void)?
  private var unlisten: (() -> Void)?
  private var again: Task<Void, Never>?
  private(set) var page: Page?

  init(panel: Panel, desk: Desk, quiet: Bool, say: @escaping (FromApp) -> Void) {
    (self.panel, self.desk, self.quiet, self.say) = (panel, desk, quiet, say)
    panel.keyboardChanged = { [weak self] in self?.tellHands() }
  }

  /// A job has the display.
  func works(_ working: Bool) {
    self.working = working
    change()
  }

  /// Whether they want the floating Pact.
  func shows(_ shown: Bool) {
    self.shown = shown
    change()
  }

  /// Their shortcut. It works in Pact's own window too, and while the floating Pact is hidden, until what it opened is closed.
  func summon() {
    if open { return say(.summon(false)) }
    summoned = true
    change()
    guard unlisten != nil else { summoned = false; return }
    panel.takesKeys = true
    if !quiet {
      panel.makeKey()
      if let view = page?.view { panel.makeFirstResponder(view) }
    }
    say(.summon(true))
  }

  func opened(_ open: Bool) {
    self.open = open
    guard !open, summoned else { return }
    summoned = false
    change()
  }

  func end() {
    (shown, working, summoned, open) = (false, false, false, false)
    change()
  }

  private func change() {
    let full = working || summoned, changed = full != panel.overFull
    if changed { panel.overFull = full }
    if !on {
      hide()
      unfollow?()
      unfollow = nil
    } else if unfollow == nil {
      unfollow = desk.follow { [weak self] in self?.saw($0) }
    }
    look(order: changed)
  }

  func take(_ frames: [Frame]) {
    areas = Areas(frames: frames)
    tellHands()
    pointer(desk.pointer())
  }

  func typing(_ on: Bool) {
    panel.takesKeys = on
    guard !quiet, unlisten != nil else { return }
    if on {
      panel.makeKey()
    } else if panel.hasKeyboard {
      desk.remove(panel)
      desk.order(panel)
    }
  }

  func pointer(_ at: NSPoint?) {
    guard unlisten != nil, let at else { return }
    let own = inside(at)
    // Only the person's pointer is ever the layer's. What Pact presses lies under it, so the layer lets Pact's through.
    if pacts { panel.ignoresMouseEvents = true }
    else if !desk.buttonDown() { panel.ignoresMouseEvents = !(own.map(areas.takes) ?? false) }
    tell(own)
  }

  func clicked(_ at: NSPoint) {
    guard unlisten != nil else { return }
    let own = inside(at)
    if let what = areas.clicked(own ?? .zero, inWindow: own != nil && !desk.ours(at)) { say(.clicked(what)) }
  }

  private func inside(_ at: NSPoint) -> CGPoint? {
    on ? Screen.inside(at, of: frame, tall: desk.tall()) : nil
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
    case .pointer(let pacts):
      self.pacts = pacts
      pointer(desk.pointer())
    case .clicked(let at): clicked(at)
    }
  }

  private func look(order: Bool) {
    guard on else { return }
    guard summoned || !desk.inside(), let place = desk.place() else { return hide() }
    let shifted = place != frame
    frame = place
    let new = Screen.cocoa(place, tall: desk.tall())
    let moved = new != panel.frame
    if moved { panel.setFrame(new, display: false) }
    let appeared = unlisten == nil
    if appeared { unlisten = desk.listen { [weak self] in self?.saw($0) } }
    if appeared || order { desk.order(panel) }
    if appeared || shifted { tellHands() }
    if appeared || moved || order { pointer(desk.pointer()) }
  }

  private func hide() {
    guard unlisten != nil else { return }
    pacts = false
    tell(nil)
    unlisten?()
    unlisten = nil
    panel.takesKeys = false
    panel.ignoresMouseEvents = true
    desk.remove(panel)
    tellHands()
  }

  private func tellHands() {
    let showing = unlisten != nil
    desk.layer(showing ? areas.frames.map { CGRect(x: frame.minX + $0.x, y: frame.minY + $0.y, width: $0.w, height: $0.h) } : [],
               showing && panel.hasKeyboard)
  }
}

extension Stage {
  static func of(_ page: Page, panel: Panel, desk: Desk, quiet: Bool, go: @escaping (String) -> Void, call: @escaping (String?) -> Void = { _ in },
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
      case .open(let on): stage?.opened(on)
      case .call(let job): call(job)
      case .at, .drag, .folder: break
      }
    }
    page.lost = { [weak stage] in
      stage?.take([])
      stage?.opened(false)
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
