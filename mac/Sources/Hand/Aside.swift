import Foundation

/// Swift has one thread for each of the Mac's cores. While all of them wait, macOS starts no more shared work, and that
/// is often just what they wait for.
public func aside<T: Sendable, Failure: Error>(_ work: @escaping @Sendable () throws(Failure) -> T) async throws(Failure) -> T {
  let result: Result<T, Failure> = await withCheckedContinuation { done in
    let thread = Thread { done.resume(returning: Result(catching: work)) }
    thread.qualityOfService = .userInitiated
    thread.start()
  }
  return try result.get()
}
