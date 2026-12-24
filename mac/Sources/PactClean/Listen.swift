// The input. In a file of its own: what is written in main.swift belongs to the main thread.
import Foundation

// A thread of its own reads: when the input ends, whoever started it is gone, or is done with the part.
private struct Line: Decodable { let open: String }
func listen(_ clean: Clean) {
  Thread.detachNewThread {
    while let line = readLine() {
      guard let asked = try? JSONDecoder().decode(Line.self, from: Data(line.utf8)) else { continue }
      Task { @MainActor in clean.open(asked.open) }
    }
    Task { @MainActor in
      clean.end()
      exit(0)
    }
    // Whatever the main thread is stuck in, the program is gone within the second.
    Thread.sleep(forTimeInterval: 0.6)
    _exit(0)
  }
}
