// The three switches in System Settings. Looking never asks for anything. The checks follow Luma's Permissions.
import AVFoundation
import AppKit
import ApplicationServices

struct SwitchState: Codable, Equatable, Sendable {
  var see, click, mic: Bool
}

actor Switches {
  struct Access: Sendable {
    var check: @Sendable () -> SwitchState
    /// Has macOS ask once, so that Pact is in the list.
    var ask: @Sendable (Ask.OpenSwitch.Which) -> Void
    var show: @Sendable (URL) -> Void

    static let system = Access(
      check: {
        SwitchState(see: CGPreflightScreenCaptureAccess(), click: AXIsProcessTrusted() && CGPreflightPostEventAccess(),
                    mic: AVCaptureDevice.authorizationStatus(for: .audio) == .authorized)
      },
      ask: { which in
        switch which {
        case .see: _ = CGRequestScreenCaptureAccess()
        case .click: _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary)
        case .mic:
          // Without the words for the question macOS ends the app that asks. pact-hand has none.
          guard Bundle.main.object(forInfoDictionaryKey: "NSMicrophoneUsageDescription") != nil else { return }
          AVCaptureDevice.requestAccess(for: .audio) { _ in }
        }
      },
      show: { NSWorkspace.shared.open($0) })
  }

  private let access: Access
  private let say: @Sendable (Told) -> Void
  private var known: SwitchState
  private var asked: Set<Ask.OpenSwitch.Which> = []

  init(access: Access = .system, say: @escaping @Sendable (Told) -> Void) {
    self.access = access
    self.say = say
    self.known = access.check()
  }

  func state() -> SwitchState {
    known = access.check()
    return known
  }

  /// Tells if one changed since last looked at.
  func look() {
    let now = access.check()
    guard now != known else { return }
    known = now
    say(.switches(see: now.see, click: now.click, mic: now.mic))
  }

  func open(_ which: Ask.OpenSwitch.Which) {
    let pane = switch which { case .see: "ScreenCapture"; case .click: "Accessibility"; case .mic: "Microphone" }
    access.show(URL(string: "x-apple.systempreferences:com.apple.preference.security?Privacy_\(pane)")!)
    let on = switch which { case .see: state().see; case .click: state().click; case .mic: state().mic }
    if !on, asked.insert(which).inserted { access.ask(which) }
  }
}
