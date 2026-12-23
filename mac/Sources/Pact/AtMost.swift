// Waits for work, but no longer than told: quitting must not hang on a recording that won't end.
func atMost(_ time: Duration, _ work: @escaping @Sendable () async -> Void) async {
  let (done, say) = AsyncStream<Void>.makeStream()
  Task { await work(); say.finish() }
  Task { try? await Task.sleep(for: time); say.finish() }
  for await _ in done {}
}
