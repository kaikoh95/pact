// What the window shows until the page is there: Pact's mark on the page's background, and if Pact can't start,
// a plain sentence with a button.
import AppKit

final class Cover: NSView {
  /// --page of pages/src/look/look.css.
  static let paper = NSColor(name: nil) { look in
    look.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
      ? NSColor(srgbRed: 0x14 / 255, green: 0x10 / 255, blue: 0x16 / 255, alpha: 1)
      : NSColor(srgbRed: 0xfd / 255, green: 0xf6 / 255, blue: 0xf3 / 255, alpha: 1)
  }

  let picture = NSImageView(), words = NSTextField(wrappingLabelWithString: ""), button = NSButton()
  private let again: () -> Void

  init(mark: NSImage, again: @escaping () -> Void) {
    self.again = again
    super.init(frame: .zero)
    picture.image = mark
    picture.imageScaling = .scaleProportionallyUpOrDown
    picture.setAccessibilityLabel("Pact")
    words.font = .preferredFont(forTextStyle: .title3)
    words.alignment = .center
    words.isSelectable = false
    button.bezelStyle = .rounded
    button.controlSize = .large
    button.keyEquivalent = "\r"
    button.target = self
    button.action = #selector(pressed)
    let stack = NSStackView(views: [picture, words, button])
    stack.orientation = .vertical
    stack.spacing = 16
    stack.translatesAutoresizingMaskIntoConstraints = false
    addSubview(stack)
    NSLayoutConstraint.activate([
      picture.widthAnchor.constraint(equalToConstant: 96), picture.heightAnchor.constraint(equalToConstant: 96),
      stack.centerXAnchor.constraint(equalTo: centerXAnchor), stack.centerYAnchor.constraint(equalTo: centerYAnchor),
      words.widthAnchor.constraint(lessThanOrEqualToConstant: 320), words.widthAnchor.constraint(lessThanOrEqualTo: widthAnchor, constant: -48),
    ])
    show(nil)
  }
  required init?(coder: NSCoder) { nil }

  func show(_ sorry: (words: String, button: String)?) {
    words.stringValue = sorry?.words ?? ""
    button.title = sorry?.button ?? ""
    words.isHidden = sorry == nil
    button.isHidden = sorry == nil
    if let sorry { NSAccessibility.post(element: self, notification: .announcementRequested, userInfo: [.announcement: sorry.words]) }
  }

  @objc private func pressed() { again() }

  override var wantsUpdateLayer: Bool { true }
  override func updateLayer() { layer?.backgroundColor = Self.paper.cgColor }
}
