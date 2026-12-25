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
    case .screenOn: (screen, system) = (true, true)
    case .sleeping: system = false
    case .woke: system = true
    case .locked: locked = true
    case .unlocked: locked = false
    }
    return (awake, locked) == before ? nil : .awake(awake: awake, locked: locked)
  }
}
