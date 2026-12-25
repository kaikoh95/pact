// Starting, the menu bar and quitting. The app starts the service, shows its two pages and runs the hands.
// It decides nothing about what is allowed.
import AppKit
import Hand

@main struct Pact {
  @MainActor static func main() {
    let app = NSApplication.shared
    let delegate = App(Trial.current)
    app.delegate = delegate
    app.setActivationPolicy(delegate.quiet ? .accessory : .regular)
    app.run()
    withExtendedLifetime(delegate) {}
  }
}

@MainActor final class App: NSObject, NSApplicationDelegate {
  let quiet: Bool // tried: never activates, never takes the keyboard, opens nothing outside
  private let trial: Trial?
  private var keeper: Keeper!
  private(set) var main: MainWindow!
  private(set) var stage: Stage?
  private var panel: Panel?
  private var status: NSStatusItem?
  private let hands: Hands
  private let news: AsyncStream<Told>
  private var link: (line: Line, task: Task<Void, Never>)?
  private lazy var quitting: Quitting = makeQuitting()
  private func makeQuitting() -> Quitting { Quitting(
    jobRuns: { [weak self] in
      // Tried, Pact quits when told: it has nobody to ask.
      guard let self, !quiet, case .up(let address, let secret) = keeper.state else { return false }
      return await OwnLine(address: address, secret: secret, life: keeper.life).jobRuns() != false
    },
    ask: { [weak self] in self?.reallyQuit($0) },
    stop: { [weak self] in
      guard let self else { return }
      await atMost(.seconds(5)) { [hands] in await hands.end() } // the recordings end first
      link?.task.cancel()
      await keeper.end()
    },
    reply: { NSApp.reply(toApplicationShouldTerminate: $0) },
    // From the run loop, as a menu's Quit comes. From inside the main queue, the quitting would wait on itself.
    again: { NSApp.perform(#selector(NSApplication.terminate(_:)), with: nil, afterDelay: 0) }) }
  private var switching: Switching!
  private var steps: Task<Void, Never>?
  private var calls: Task<Void, Never>?
  private var visits: Task<Void, Never>?
  private var closings: Task<Void, Never>?
  private var newsOf: Task<Void, Never>?
  private var notices: Notices!
  private var updates: Task<Void, Never>?
  // The question before Pact closes under a job: the answer macOS waits for, the sheet that asks at the Mac, and
  // whether the service has it, so that the person's own browsers ask too.
  private var pending: Quitting.Answer?
  private var sheet: NSAlert?
  private var askedAway = false
  private var muted: Bool?
  private var guests: [OwnLine.Guest] = []
  private var own: OwnLine?
  private var awake: (any NSObjectProtocol)?
  private var unseen: Unseen!

  init(_ trial: Trial?) {
    self.trial = trial
    quiet = trial != nil
    let (news, say) = AsyncStream<Told>.makeStream()
    self.news = news
    hands = Hands(say: { say.yield($0) })
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    let resources = trial?.resources ?? Bundle.main.resourceURL!
    let node = Bundle.main.url(forAuxiliaryExecutable: "node") ?? resources.appending(path: "node")
    keeper = Keeper(service: Service(node: node, folder: resources, home: trial?.home))

    NSApp.mainMenu = Menus.main()
    let status = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    let mark = NSApp.applicationIconImage.copy() as! NSImage
    mark.size = NSSize(width: 18, height: 18)
    mark.accessibilityDescription = "Pact"
    status.button?.image = mark
    status.menu = Menus.bar(target: self, open: #selector(openPact), stop: #selector(stopEverything))
    self.status = status

    main = MainWindow(quiet: quiet, mark: NSApp.applicationIconImage) { [weak self] in self?.keeper.start() }
    main.shown = { [weak self] in self?.trial?.say(["shown": true]) }
    switching = Switching { [hands] in await hands.lookAtSwitches() }
    main.cameForward = { [weak self] in self?.switching.cameForward() }
    main.showsChanged = { [weak self] in self?.switching.windowShows = $0 }
    main.show()
    unseen = Unseen { [weak self] in self?.hidePages($0) }
    notices = Notices(quiet: quiet, inFrontAt: { [weak self] in self?.main.inFrontAt }) { [weak self] address in
      self?.main.bringForward()
      self?.main.go(address)
    }
    // An update that waits while the service isn't up: no job can run then, so Pact closes for it without asking.
    if !quiet {
      updates = Task { [weak self] in
        while !Task.isCancelled {
          try? await Task.sleep(for: .seconds(2))
          guard let self else { return }
          if case .up = keeper.state { continue }
          if Update.waits(in: Update.home) { return quitting.agreed() }
        }
      }
    }

    keeper.changed = { [weak self] in self?.show($0) }
    // Read beside opening the window. Nothing of Pact's runs before it is known.
    let bundle = Bundle.main.bundleURL, began = ContinuousClock.now
    let whole = Task.detached(priority: .userInitiated) { await bundle.pathExtension == "app" ? Whole.holds(bundle) : true }
    Task {
      await hands.onStage { [weak self] window in await self?.keep(over: window) }
      let holds = await whole.value
      trial?.say(["checked": Int((ContinuousClock.now - began) / .milliseconds(1))])
      guard holds else {
        main.down((Whole.changed, "Quit Pact")) { NSApp.perform(#selector(NSApplication.terminate(_:)), with: nil, afterDelay: 0) }
        trial?.say(["sorry": Whole.changed])
        return
      }
      keeper.start()
    }
    Task { for await one in news { await link?.line.tell(one) } }
    trial?.begin(self)
  }

  private func show(_ state: Keeper.State) {
    link?.task.cancel()
    link = nil
    steps?.cancel()
    calls?.cancel()
    visits?.cancel()
    closings?.cancel()
    newsOf?.cancel()
    own = nil
    guests = []
    onCall(nil)
    switching.step = nil
    if let awake { ProcessInfo.processInfo.endActivity(awake) }
    awake = nil
    stage?.over(nil)
    stage = nil
    panel = nil
    let again = { [weak self] in _ = self?.keeper.start() }
    switch state {
    case .starting: main.down(nil, again: again)
    case .sorry(let words, let button):
      main.down((words, button), again: again)
      trial?.say(["sorry": words])
    case .up(let address, let secret):
      let open: (URL) -> Void = { [quiet] in if !quiet { NSWorkspace.shared.open($0) } }
      main.up(Page(.window, address: address, secret: secret, open: open))
      layer(Page(.stage, address: address, secret: secret, open: open))
      hidePages(unseen.now)
      let life = keeper.life ?? Life()
      let line = Line(to: address, secret: secret, hands: hands) { !life.isOver }
      let task = Task.detached { await line.run() }
      // Not by way of the main thread, which a window that asks could be holding.
      life.whenOver { task.cancel() }
      link = (line, task)
      steps = Task { [switching] in
        for await step in OwnLine(address: address, secret: secret, life: life).steps() { switching?.step = step }
      }
      calls = Task { [weak self] in
        for await muted in OwnLine(address: address, secret: secret, life: life).calls() { self?.onCall(muted) }
      }
      own = OwnLine(address: address, secret: secret, life: life)
      visits = Task { [weak self] in
        for await guests in OwnLine(address: address, secret: secret, life: life).guests() { self?.onGuests(guests) }
      }
      closings = Task { [weak self] in
        for await go in OwnLine(address: address, secret: secret, life: life).closings() { self?.onClosing(go) }
      }
      newsOf = Task { [weak self] in
        for await list in OwnLine(address: address, secret: secret, life: life).news() { self?.notices.came(list) }
      }
      // Pact works on windows while its own is hidden or closed, so App Nap mustn't slow it. The Mac may still sleep.
      awake = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Pact's hands are ready")
    }
  }

  private func layer(_ page: Page) {
    let panel = Panel.make()
    let stage = Stage.of(page, panel: panel, desk: .mac, quiet: quiet, go: { [weak self] address in
      self?.main.bringForward()
      self?.main.go(address)
    }, trouble: { [weak self] words, again in self?.main.trouble(words, again: again) })
    (self.stage, self.panel) = (stage, panel)
  }

  private func keep(over window: Seen?) { stage?.over(window) }

  /// A hidden web view's page stops asking for frames.
  func hidePages(_ hidden: Bool) {
    main.page?.view.away(hidden)
    stage?.page?.view.away(hidden)
  }

  @objc func openPact() { main.bringForward() }

  /// The menu bar says "On a call", with Mute and End. The call is the window's page's, so that is who is asked.
  private func onCall(_ muted: Bool?) {
    self.muted = muted
    showMenu()
  }

  /// The menu bar also says who was let into a job, "Ben is watching" or "Ben is in control", with End.
  private func onGuests(_ guests: [OwnLine.Guest]) {
    guard guests != self.guests else { return }
    self.guests = guests
    showMenu()
  }

  private func showMenu() {
    status?.menu = Menus.bar(target: self, open: #selector(openPact), stop: #selector(stopEverything),
                             call: muted.map { ($0, #selector(muteCall), #selector(endCall)) },
                             guests: (guests.map { ($0.id, $0.line) }, #selector(endVisit(_:))))
    let says = [muted == nil ? nil : "on a call"] + guests.map { Optional($0.line) }
    status?.button?.setAccessibilityLabel((["Pact"] + says.compactMap { $0 }).joined(separator: ", "))
  }
  @objc func endVisit(_ sender: NSMenuItem) {
    guard let id = sender.representedObject as? String, let own else { return }
    Task { _ = await own.ask("browser", ["id": id, "end": true]) }
  }
  @objc func muteCall() { main.page?.say(.call(.mute)) }
  @objc func endCall() { main.page?.say(.call(.end)) }

  @objc func stopEverything() {
    Task { await keeper.stopEverything() }
  }

  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
    main.bringForward()
    return false
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }

  func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
    quitting.should()
  }

  /// Asked at the Mac and, through the service, in the person's own paired browsers: whichever answers first counts,
  /// so a quit that comes from outside never waits on a sheet that nobody can see.
  private func reallyQuit(_ answer: @escaping Quitting.Answer) {
    pending = answer
    askedAway = false
    Task {
      let update = await own?.askToClose() ?? false
      guard pending != nil else { return } // answered while that was asked
      let ask = NSAlert()
      ask.messageText = update ? "A job is running. Stop it and update?" : "A job is running. Stop it and quit Pact?"
      ask.addButton(withTitle: "Later")
      ask.addButton(withTitle: update ? "Stop and update" : "Stop and quit")
      sheet = ask
      main.bringForward()
      ask.beginSheetModal(for: main.window) { [weak self] pressed in
        guard let self, sheet === ask else { return } // answered away from the Mac
        sheet = nil
        let yes = pressed == .alertSecondButtonReturn
        Task {
          // Before Pact closes: the service stops the job as the person's own Stop, and the record says so.
          _ = await self.own?.ask("closing", ["yes": yes])
          self.settle(yes)
        }
      }
    }
  }

  private func settle(_ yes: Bool) {
    guard let answer = pending else { return }
    pending = nil
    if let sheet {
      self.sheet = nil
      main.window.endSheet(sheet.window)
    }
    answer(yes)
  }

  /// What the service says of the question: nil for none, false while it waits, true once the person said yes.
  private func onClosing(_ go: Bool?) {
    switch go {
    case true?:
      if pending != nil { settle(true) } else {
        // Nobody at this Mac was asked: they said yes in a browser of theirs, or an update waits and no job runs.
        // A moment first, so that every window of theirs has heard why Pact goes: "Updating Pact…".
        Task {
          try? await Task.sleep(for: .seconds(1))
          quitting.agreed()
        }
      }
    case false?: askedAway = true
    case nil:
      if askedAway, sheet != nil { settle(false) } // "Later" in a browser of theirs
      askedAway = false
    }
  }
}
