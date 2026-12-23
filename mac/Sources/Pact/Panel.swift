// The see-through panel the layer lives in. It is at the normal level, never activates Pact, and has the keyboard
// only while the person is typing in it.
import AppKit

final class Panel: NSPanel {
  var takesKeys = false
  private(set) var hasKeyboard = false
  var keyboardChanged: () -> Void = {}
  override func becomeKey() { super.becomeKey(); hasKeyboard = true; keyboardChanged() }
  override func resignKey() { super.resignKey(); hasKeyboard = false; keyboardChanged() }
  override var canBecomeKey: Bool { takesKeys }
  override var canBecomeMain: Bool { false }
  /// Where the window is, the layer is, also partly off the screen.
  override func constrainFrameRect(_ frame: NSRect, to screen: NSScreen?) -> NSRect { frame }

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
    panel.collectionBehavior = [.fullScreenAuxiliary, .ignoresCycle]
    return panel
  }
}
