# Contributing to AwesumGram

Thanks for your interest in contributing! 🎉

## Development setup

```bash
bun install
cp apps/web/.env.example apps/web/.env   # fill in required values
bun dev
```

The repo is a Bun + Turborepo monorepo. See the [README](./README.md#repository-layout) for the package layout. Each feature package owns its domain and exposes an [Effect](https://effect.website) service as its public API.

## Before you open a PR

Make sure these pass — they're the same checks CI runs:

```bash
bun run lint
bun run typecheck
bun run build
```

## Changesets

If your change affects a published `@awesumgram/*` package, add a changeset so it gets a version bump and changelog entry:

```bash
bun changeset
```

Pick the affected packages and a semver bump (patch / minor / major), write a short summary, and commit the generated `.changeset/*.md` file with your PR. Changes to `apps/web` (the app, not a published package) don't need one.

## Conventions

- Conventional-commit-style messages (`fix:`, `feat:`, `chore:`…) are appreciated.
- Keep changes scoped; prefer editing existing files over adding new abstractions.
- By contributing, you agree your contributions are licensed under [GPL-2.0-or-later](./LICENSE).
