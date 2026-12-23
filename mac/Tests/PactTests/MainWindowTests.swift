import AppKit
import Testing
@testable import Pact

@MainActor struct MainWindowTests {
  func window() -> MainWindow { MainWindow(quiet: true, mark: NSImage(size: NSSize(width: 8, height: 8))) {} }

  @Test func closingItOnlyHidesItAndItHasNoTitleOfAPage() {
    let main = window()
    #expect(!main.window.isReleasedWhenClosed && main.window.title == "Pact" && main.window.titleVisibility == .hidden)
    #expect(main.window.styleMask.contains([.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView]))
    #expect(!main.window.isVisible)
  }

  @Test func saysWhenItComesForwardAndWhenItGoes() {
    let main = window()
    var came = 0, shows: [Bool] = []
    main.cameForward = { came += 1 }
    main.showsChanged = { shows.append($0) }
    let note = Notification(name: NSWindow.didBecomeKeyNotification, object: main.window)
    main.window.delegate?.windowDidBecomeKey?(note)
    main.window.delegate?.windowWillClose?(note)
    #expect(came == 1 && shows == [false])
  }
}
