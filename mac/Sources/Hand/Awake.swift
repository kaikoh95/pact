// Whether the Mac is awake and whether it is locked, told when either changes.
struct Awake {
  enum Event { case screenOff, screenOn, sleeping, woke, locked, unlocked }
  private var screen = true, system = true
  private(set) var locked: Bool
  var awake: Bool { screen && system }
  init(locked: Bool = false) { self.locked = locked }

  mutating func heard(_ event: Event) -> Told? {
    let before = (awake, locked)
    switch event {
    case .screenOff: screen = false
    case .screenOn: (screen, system) = (true, true) // a display that is on means a Mac that is awake
    case .sleeping: system = false
    case .woke: system = true
    case .locked: locked = true
    case .unlocked: locked = false
    }
    return (awake, locked) == before ? nil : .awake(awake: awake, locked: locked)
  }
}
