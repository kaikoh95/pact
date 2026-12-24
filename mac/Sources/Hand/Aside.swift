// Waiting for macOS without holding up everything else.
import Foundation

/// Does `work`, which waits for macOS, on a thread of its own.
///
/// Swift has one thread for each of the Mac's cores. While all of them wait, macOS starts no more shared work, and that
/// is often just what they wait for: with as many signatures, encoders or pictures to read at once as there are cores,
/// nothing went on ever again.
public func aside<T: Sendable, Failure: Error>(_ work: @escaping @Sendable () throws(Failure) -> T) async throws(Failure) -> T {
  let result: Result<T, Failure> = await withCheckedContinuation { done in
    let thread = Thread { done.resume(returning: Result(catching: work)) }
    thread.qualityOfService = .userInitiated
    thread.start()
  }
  return try result.get()
}
