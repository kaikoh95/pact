# Contributing

Issues are the best way to help. Say what you did, what you expected and what happened, with your Pact and macOS versions. Leave out
anything private, and check screenshots before you add them. For a security problem, see [SECURITY.md](SECURITY.md).

Please open an issue before you write code. A pull request that comes without one may not be taken.

## Find your way

Start with [How Pact works](architecture/README.md). It explains the folders, and the names that differ between the screen and the
code. [AGENTS.md](AGENTS.md) has the rules for changes, for people and coding agents alike.

## Set up and check

[Build and start it on a Mac](README.md#build-and-start-it-on-a-mac) has what you need. Before you send a change:

```sh
pnpm check
pnpm build
swift build --build-tests --package-path mac   # if you changed mac/
```

When you change how something works, change its page in `architecture/` too.
