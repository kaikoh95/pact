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

  func press(clicks: Int) -> NSEvent {
    NSEvent.mouseEvent(with: .leftMouseDown, location: .zero, modifierFlags: [], timestamp: 0, windowNumber: 0, context: nil,
                       eventNumber: 0, clickCount: clicks, pressure: 1)!
  }

  // The page is under the title bar and gets its presses, so the title bar's double click is ours to do.
  @Test func theSecondPressOnItsTopEdgeIsATitleBarsDoubleClick() {
    let main = window()
    var doubled = 0
    main.titleDoubleClicked = { doubled += 1 }
    main.topPressed(press(clicks: 1), held: false)
    #expect(doubled == 0)
    main.topPressed(press(clicks: 2), held: false) // a quick click is often up again before the page's word arrives
    #expect(doubled == 1)
  }

  @Test func aDoubleClickDoesWhatTheMacIsSetToDo() {
    #expect(TitleBar(nil) == .zoom && TitleBar("Maximize") == .zoom && TitleBar("Fill") == .zoom)
    #expect(TitleBar("Minimize") == .miniaturize && TitleBar("None") == .nothing)
  }
}
