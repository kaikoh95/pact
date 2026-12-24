// The input. In a file of its own: what is written in main.swift belongs to the main thread.
import Foundation

private struct Line: Decodable { let open: String }
/// Reads on whatever thread calls it: when the input ends, whoever started it is gone, or is done with the part.
/// Nothing here belongs to the main thread but what is sent to it. A closure that Swift takes for the main thread's
/// (Thread.detachNewThread, Task) stopped the release build at its start, so it is a plain function on a queue.
private nonisolated func read(_ clean: Clean) {
  while let line = readLine() {
    guard let asked = try? JSONDecoder().decode(Line.self, from: Data(line.utf8)) else { continue }
    DispatchQueue.main.async { MainActor.assumeIsolated { clean.open(asked.open) } }
  }
  DispatchQueue.main.async { MainActor.assumeIsolated { clean.end(); exit(0) } }
  // Whatever the main thread is stuck in, the program is gone within the second.
  Thread.sleep(forTimeInterval: 0.6)
  _exit(0)
}
nonisolated func listen(_ clean: Clean) { DispatchQueue(label: "input").async { read(clean) } }
