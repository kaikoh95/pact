// Everything in `Told` about windows: changed, gone, opened, in front, covered. Each comes from something that happens;
// nothing is asked again and again.
import AppKit
import ApplicationServices
import os

actor Watch {
  private let say: @Sendable (Told) -> Void
  private let recordings: Recordings
  private let deeds = Deeds.shared
  private let make: MakeFrames
  private let loop = Loop()
  private let changes = Changes()
  private let began = ContinuousClock.now
  /// Read by the tap on its own thread.
  private let watched = OSAllocatedUnfairLock(initialState: Set<CGWindowID>())

  private var streams: [CGWindowID: any Frames] = [:]
  private var restarts: [CGWindowID: Int] = [:]
  /// The windows whose pictures come from a recording.
  private var showingRecording: Set<CGWindowID> = []
  private var apps: [pid_t: App] = [:]
  private var front = FrontNews()
  private var covered = CoveredNews()
  private var pace = Pace(gap: .milliseconds(250))
  private var lookingSoon = false
  private var turns: Task<Void, Never>?
  private var awake = Awake(locked: Watch.lockedNow())
  private var system: [(NotificationCenter, any NSObjectProtocol)] = []
  private var person: Person?
  private var ended = false

  private struct App {
    var notices: Notices
    var exit: any DispatchSourceProcess
    var windows: Set<CGWindowID> = [] // those watched or recorded, all gone if the app is
    var listened: Set<CGWindowID> = []
    var known: Set<CGWindowID>
  }

  init(say: @escaping @Sendable (Told) -> Void, recordings: Recordings, frames: @escaping MakeFrames = WindowStream.make) {
    self.say = say
    self.recordings = recordings
    self.make = frames
  }

  /// Joins the recordings, and listens to the Mac. `person`: whether to listen for the person as well.
  func start(person: Bool) async {
    let changes = changes, began = began, say = say
    await recordings.whenSeen { window, sample in Self.look(window, sample, changes, began, say) }
    await recordings.whenChanged { [weak self] in await self?.reconcile() }
    listenToTheMac()
    guard person else { return }
    let watched = watched
    let made = Person(watched: { watched.withLock { $0 } }, tell: say, clicked: { [weak self] in Task { await self?.lookSoon() } })
    made.start(on: loop)
    self.person = made
  }

  /// Takes the place of the last list.
  func watch(_ ids: [Int]) async {
    guard !ended else { return }
    var now: Set<CGWindowID> = []
    for id in Set(ids) {
      if let number = CGWindowID(exactly: id), Windows.there(number) != nil { now.insert(number) } else { say(.gone(window: id)) }
    }
    let watching = now
    watched.withLock { $0 = watching }
    changes.watch(watching)
    person?.start(on: loop) // the switch may have been turned on since
    await reconcile()
    lookAtFront()
  }

  static func settled(now: Duration, newest: Duration, acted: Duration?, quiet: Duration) -> Bool {
    now - max(newest, acted ?? newest) >= quiet
  }

  /// Waits until a watched window showed nothing new for `quiet`, counted from its last change or Pact's last act in
  /// it, or for `most`. False if it has no stream,
  /// so that the caller has to look for itself.
  func settle(_ window: CGWindowID, quiet: Duration = .milliseconds(300), most: Duration) async -> Bool {
    let asked = ContinuousClock.now - began
    guard changes.newest(window) != nil else { return false }
    let acted = deeds.lastAct(window).map { $0 - began }
    while !Task.isCancelled {
      let now = ContinuousClock.now - began
      guard let newest = changes.newest(window), now - asked < most else { break }
      if Self.settled(now: now, newest: newest, acted: acted, quiet: quiet) { break }
      try? await Task.sleep(for: .milliseconds(50))
    }
    return true
  }

  func end() async {
    ended = true
    for (center, token) in system { center.removeObserver(token) }
    system = []
    person?.stop(on: loop)
    for pid in Array(apps.keys) { forget(pid) }
    let all = Array(streams.values)
    streams = [:]
    await within(.seconds(1)) {
      await withTaskGroup(of: Void.self) { group in
        for one in all { group.addTask { await one.stop() } }
      }
    }
    loop.stop()
  }

  // MARK: - Pictures

  static func look(_ window: CGWindowID, _ sample: Sample, _ changes: Changes, _ began: ContinuousClock.Instant,
                   _ say: @escaping @Sendable (Told) -> Void) {
    guard changes.wants(window) else { return }
    var patches: Patches?
    switch sample {
    case .picture(let buffer, _): patches = Stillness.patches(of: buffer)
    case .nothing: break
    case .sound: return
    }
    let at = ContinuousClock.now - began
    if changes.saw(window, patches, at: at) { say(.changed(window: Int(window))) }
    guard patches != nil, changes.newest(window) == at else { return }
    // Look once more when it will have been still for long enough: the stream may have nothing to say by then.
    DispatchQueue.global().asyncAfter(deadline: .now() + 1.01) {
      if changes.saw(window, nil, at: ContinuousClock.now - began) { say(.changed(window: Int(window))) }
    }
  }

  // MARK: - What should be running

  /// One stream for each watched window that isn't recorded, and ears for each app with a watched or recorded one.
  private func reconcile() async {
    let before = turns
    let task = Task {
      await before?.value
      await self.bringUpToDate()
    }
    turns = task
    await task.value
  }

  private func bringUpToDate() async {
    guard !ended else { return }
    let watching = watched.withLock { $0 }, recorded = await recordings.windows()
    for (id, stream) in streams where !watching.contains(id) || recorded.contains(id) {
      streams[id] = nil
      changes.restart(id)
      await within(.seconds(1)) { await stream.stop() }
    }
    // A recording that ended leaves its window to a stream of its own.
    for id in showingRecording.subtracting(recorded) { changes.restart(id) }
    showingRecording = recorded
    for id in watching { if let window = Screen.window(id) { changes.shape(id, window.frame.size) } }
    for id in watching.subtracting(recorded) where streams[id] == nil {
      guard let window = Screen.window(id) else { continue }
      let changes = changes, began = began, say = say
      let stream = make(.watching, { Self.look(id, $0, changes, began, say) }, { [weak self] in Task { await self?.stopped(id) } })
      streams[id] = stream
      let started = await within(.seconds(2)) { do { try await stream.start(window); return true } catch { return false } }
      if started != true { streams[id] = nil }
    }
    listen(to: watching.union(recorded))
  }

  private func stopped(_ id: CGWindowID) async {
    streams[id] = nil
    restarts[id, default: 0] += 1
    if restarts[id]! <= 3 { await reconcile() }
  }

  // MARK: - Apps

  private func listen(to windows: Set<CGWindowID>) {
    var byApp: [pid_t: [Seen]] = [:]
    for id in windows { if let window = Screen.window(id) { byApp[window.pid, default: []].append(window) } }
    for pid in Array(apps.keys) where byApp[pid] == nil { forget(pid) }
    for (pid, windows) in byApp {
      var app = apps[pid] ?? meet(pid)
      app.windows = Set(windows.map(\.id))
      app.listened.formIntersection(app.windows)
      for window in windows where !app.listened.contains(window.id) {
        guard let element = Windows.element(window) else { continue } // on another Space: next time
        app.listened.insert(window.id)
        app.notices.listen([kAXUIElementDestroyedNotification, kAXWindowMovedNotification, kAXWindowResizedNotification],
                           to: Element(element), window: window.id)
      }
      apps[pid] = app
    }
  }

  private func meet(_ pid: pid_t) -> App {
    let notices = Notices(pid: pid, loop: loop) { [weak self] name, window in
      Task { await self?.heard(name, of: window, pid: pid) }
    }
    notices.listen([kAXWindowCreatedNotification, kAXFocusedWindowChangedNotification], to: Element.app(pid))
    let exit = DispatchSource.makeProcessSource(identifier: pid, eventMask: .exit)
    exit.setEventHandler { @Sendable [weak self] in Task { await self?.ended(pid) } }
    exit.resume()
    return App(notices: notices, exit: exit, known: Screen.windows(of: pid))
  }

  private func forget(_ pid: pid_t) {
    apps[pid]?.notices.stop()
    apps[pid]?.exit.cancel()
    apps[pid] = nil
  }

  private func heard(_ name: String, of window: CGWindowID?, pid: pid_t) async {
    switch name {
    case kAXWindowCreatedNotification: await opened(pid)
    case kAXFocusedWindowChangedNotification: lookSoon()
    case kAXUIElementDestroyedNotification: if let window { await gone(window) }
    case kAXWindowMovedNotification, kAXWindowResizedNotification:
      if let window { follow(window) }
      lookSoon() // it may have come out from under another, or gone under one
    default: break
    }
  }

  private func ended(_ pid: pid_t) async {
    let windows = apps[pid]?.windows ?? []
    forget(pid)
    for one in windows { await gone(one) }
    lookSoon()
  }

  private func gone(_ window: CGWindowID) async {
    let was = watched.withLock { $0.remove(window) != nil }
    for pid in Array(apps.keys) {
      apps[pid]?.windows.remove(window)
      apps[pid]?.listened.remove(window)
    }
    if was {
      changes.watch(watched.withLock { $0 })
      say(.gone(window: Int(window)))
    }
    await recordings.gone(window)
    await reconcile()
    lookSoon()
  }

  /// Whether a new window is news: it follows from an act of Pact's, and where the app is in front the person has
  /// touched no key and no button since. In a browser only a real window is one, not a bubble of its own.
  static func tells(sinceAct: Double?, front: Bool, sinceTheirs: Double, browser: Bool, subrole: String?) -> Bool {
    guard let sinceAct, sinceAct <= 5, !front || sinceTheirs >= sinceAct else { return false }
    return !browser || subrole == kAXStandardWindowSubrole
  }

  /// Seconds since the person's last key or click. What Pact posts to a process isn't counted.
  private static func sinceTheirs() -> Double {
    [CGEventSourceStateID.hidSystemState, .combinedSessionState].flatMap { table in
      [CGEventType.keyDown, .leftMouseDown, .rightMouseDown].map { CGEventSource.secondsSinceLastEventType(table, eventType: $0) }
    }.min() ?? 0
  }

  /// A new window may take a moment to reach its size.
  private func opened(_ pid: pid_t) async {
    for wait in [100, 400, 1000] {
      try? await Task.sleep(for: .milliseconds(wait))
      guard let app = apps[pid] else { return }
      let new = Screen.windows(of: pid).subtracting(app.known)
      var told = false
      let browser = Windows.isBrowser(pid)
      for id in new {
        if deeds.isOpening(pid) || deeds.wasMade(id) { continue }
        guard let window = try? Windows.describe(Int(id)) else { continue } // not on the screen yet
        let subrole = Screen.window(id).flatMap(Windows.element).map(Element.init)?.get(kAXSubroleAttribute, as: String.self)
        if browser, subrole == nil { continue } // not in the app's list yet
        // Another notification may have told it while we waited.
        guard apps[pid]?.known.insert(id).inserted == true else { continue }
        guard Self.tells(sinceAct: deeds.since(pid), front: Borrow.isActive(pid), sinceTheirs: Self.sinceTheirs(),
                         browser: browser, subrole: subrole) else { continue }
        told = true
        say(.opened(window: window))
      }
      if told { return }
    }
    // What appeared while Pact was making a window stays no news.
    if deeds.isOpening(pid) { apps[pid]?.known.formUnion(Screen.windows(of: pid)) }
  }

  private func follow(_ window: CGWindowID) {
    guard let wait = pace.ask(window, at: ContinuousClock.now - began) else { return }
    Task {
      try? await Task.sleep(for: wait)
      await self.followNow(window)
    }
  }

  private func followNow(_ id: CGWindowID) async {
    pace.began(id, at: ContinuousClock.now - began)
    guard let window = Screen.window(id) else { return }
    changes.shape(id, window.frame.size)
    if let stream = streams[id] { await within(.seconds(1)) { try? await stream.aim(window) } }
    await recordings.follow(window)
  }

  // MARK: - In front

  /// The window server puts windows in their new order a moment after what said so.
  private func lookSoon() {
    guard !lookingSoon, !ended else { return }
    lookingSoon = true
    Task {
      try? await Task.sleep(for: .milliseconds(150))
      self.lookingSoon = false
      self.lookAtFront()
    }
  }

  private func lookAtFront() {
    let top = Windows.order().first.map(Int.init), watched = watched.withLock { $0 }, numbers = Set(watched.map(Int.init))
    covered.saw(covered: Set(Windows.covered(among: watched).map(Int.init)), watched: numbers).forEach(say)
    guard let news = front.saw(top: top, watched: numbers) else { return }
    say(news)
    // The pointer goes into the picture of the window in front, and out of the others'.
    for id in watched { follow(id) }
  }

  // MARK: - The Mac

  private static func lockedNow() -> Bool {
    (CGSessionCopyCurrentDictionary() as? [String: Any])?["CGSSessionScreenIsLocked"] as? Bool ?? false
  }

  private func listenToTheMac() {
    let workspace = NSWorkspace.shared.notificationCenter, distributed = DistributedNotificationCenter.default()
    func on(_ center: NotificationCenter, _ name: NSNotification.Name, _ work: @escaping @Sendable (Watch) async -> Void) {
      let token = center.addObserver(forName: name, object: nil, queue: nil) { [weak self] _ in
        Task { if let self { await work(self) } }
      }
      system.append((center, token))
    }
    on(workspace, NSWorkspace.didActivateApplicationNotification) { await $0.lookSoon() }
    on(workspace, NSWorkspace.activeSpaceDidChangeNotification) { await $0.lookSoon() }
    on(workspace, NSWorkspace.screensDidSleepNotification) { await $0.mac(.screenOff) }
    on(workspace, NSWorkspace.screensDidWakeNotification) { await $0.mac(.screenOn) }
    on(workspace, NSWorkspace.willSleepNotification) { await $0.mac(.sleeping) }
    on(workspace, NSWorkspace.didWakeNotification) { await $0.mac(.woke) }
    on(distributed, .init("com.apple.screenIsLocked")) { await $0.mac(.locked) }
    on(distributed, .init("com.apple.screenIsUnlocked")) { await $0.mac(.unlocked) }
  }

  /// The service takes a Mac for unlocked until it hears otherwise, and nothing changes on one that was locked all along.
  func tellIfLocked() {
    if awake.locked { say(.awake(awake: awake.awake, locked: true)) }
  }

  private func mac(_ event: Awake.Event) async {
    let was = awake.awake
    if let news = awake.heard(event) { say(news) }
    guard was != awake.awake else { return }
    if awake.awake {
      restarts = [:]
      await recordings.resume()
      await reconcile()
    } else {
      await recordings.pause()
    }
  }
}
