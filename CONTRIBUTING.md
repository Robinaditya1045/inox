# Contributing

## Setup

You need Go 1.25+, Node.js 24+ and Docker with the Compose plugin. Then:

```bash
cp .env.example .env
make install    # Go modules and every npm dependency, from the lockfiles
make up         # Postgres, Redis, MinIO, pgAdmin
make migrate    # apply the schema
make dev        # backend on :8080, viewer on :5173, admin portal on :3000
```

The [README](README.md) covers configuration and architecture.

## Before you push

```bash
make check
```

That runs what CI gates a deploy on: gofmt and Prettier, `go vet` and ESLint, both
TypeScript typechecks, the backend tests under the race detector, and both
clients' Vitest suites. `make format` fixes the formatting half.

Pushing to `main` deploys to production, so changes go through a branch and a
pull request; pull requests run the full check but never deploy.

## Tests

- **Backend:** the standard library `testing` package with hand-written
  in-memory fakes; there is no mocking framework or assertion library. A fake
  that embeds the interface it stands in for only has to implement the methods
  a test reaches (see `internal/api/router_media_test.go`).
- **Clients:** Vitest, with tests next to the code as `*.test.ts(x)`. They run
  in Node; a file that needs a DOM opts in with `// @vitest-environment jsdom`.

A bug fix comes with the test that would have caught it.

## Database migrations

Numbered SQL files in `backend/migrations/`, applied in order by
`go run ./cmd/migrate --command=up`. They only go forward: never edit one that
has been merged, and undo a change with a new migration.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/) with a scope where
one fits: `feat(player): ...`, `fix(auth): ...`, `test(live): ...`, `ci: ...`,
`docs: ...`. The subject says what changed; the body says why.
