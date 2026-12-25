import ApplicationServices
import Foundation

final class Loop: @unchecked Sendable {
  private let loop: CFRunLoop

  init() {
    final class Box: @unchecked Sendable { var loop: CFRunLoop! }
    let box = Box(), ready = DispatchSemaphore(value: 0)
    let thread = Thread {
      box.loop = CFRunLoopGetCurrent()
      // A run loop with nothing to wait for would return at once.
      let keep = CFRunLoopTimerCreateWithHandler(nil, .greatestFiniteMagnitude, 0, 0, 0) { _ in }
      CFRunLoopAddTimer(box.loop, keep, .commonModes)
      ready.signal()
      CFRunLoopRun()
    }
    thread.name = "pact.notices"
    thread.start()
    ready.wait()
    loop = box.loop
  }

  func perform(_ work: @escaping @Sendable () -> Void) {
    CFRunLoopPerformBlock(loop, CFRunLoopMode.commonModes.rawValue, work)
    CFRunLoopWakeUp(loop)
  }

  func stop() { perform { CFRunLoopStop(CFRunLoopGetCurrent()) } }
}

final class Notices: @unchecked Sendable {
  typealias Heard = @Sendable (_ name: String, _ window: CGWindowID?) -> Void
  private final class About {
    let window: CGWindowID?, heard: Heard
    init(_ window: CGWindowID?, _ heard: @escaping Heard) { (self.window, self.heard) = (window, heard) }
  }

  private let loop: Loop
  private let heard: Heard
  // Only on the loop's thread.
  private var observer: AXObserver?
  private var about: [About] = []

  init(pid: pid_t, loop: Loop, heard: @escaping Heard) {
    self.loop = loop
    self.heard = heard
    loop.perform { [self] in
      var made: AXObserver?
      let callback: AXObserverCallback = { _, _, name, info in
        guard let info else { return }
        let about = Unmanaged<About>.fromOpaque(info).takeUnretainedValue()
        about.heard(name as String, about.window)
      }
      guard AXObserverCreate(pid, callback, &made) == .success, let made else { return }
      observer = made
      CFRunLoopAddSource(CFRunLoopGetCurrent(), AXObserverGetRunLoopSource(made), .commonModes)
    }
  }

  func listen(_ names: [String], to element: Element, window: CGWindowID? = nil) {
    loop.perform { [self] in
      guard let observer else { return }
      let one = About(window, heard)
      about.append(one)
      for name in names { AXObserverAddNotification(observer, element.ref, name as CFString, Unmanaged.passUnretained(one).toOpaque()) }
    }
  }

  func stop() {
    loop.perform { [self] in
      guard let observer else { return }
      CFRunLoopRemoveSource(CFRunLoopGetCurrent(), AXObserverGetRunLoopSource(observer), .commonModes)
      self.observer = nil
      about = []
    }
  }
}
