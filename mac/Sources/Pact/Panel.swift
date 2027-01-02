import AppKit

final class Panel: NSPanel {
  var takesKeys = false
  private(set) var hasKeyboard = false
  var keyboardChanged: () -> Void = {}
  override func becomeKey() { super.becomeKey(); hasKeyboard = true; keyboardChanged() }
  override func resignKey() { super.resignKey(); hasKeyboard = false; keyboardChanged() }
  override var canBecomeKey: Bool { takesKeys }
  override var canBecomeMain: Bool { false }
  override func constrainFrameRect(_ frame: NSRect, to screen: NSScreen?) -> NSRect { frame }

  /// Over an app that fills the screen only while Pact works there or was asked for, never over their film.
  var overFull = false { didSet { if overFull { collectionBehavior.insert(.fullScreenAuxiliary) } else { collectionBehavior.remove(.fullScreenAuxiliary) } } }

  static func make() -> Panel {
    let panel = Panel(contentRect: NSRect(x: 0, y: 0, width: 400, height: 300), styleMask: [.borderless, .nonactivatingPanel], backing: .buffered, defer: false)
    panel.title = "Pact layer"
    panel.isOpaque = false
    panel.backgroundColor = .clear
    panel.hasShadow = false
    panel.hidesOnDeactivate = false
    panel.canHide = false
    panel.isReleasedWhenClosed = false
    panel.animationBehavior = .none
    panel.ignoresMouseEvents = true
    panel.collectionBehavior = [.ignoresCycle]
    return panel
  }
}
