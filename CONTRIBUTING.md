# Contributing to Vibe Editor

Thank you for helping. The project is at an early stage, so the most valuable contributions right now are test results from real Premiere Pro versions, bug reports, and review of the design documents in `docs/`.

## Getting set up

Follow [docs/SETUP.md](docs/SETUP.md). You can build and test almost everything without Premiere:

```powershell
pnpm install
pnpm typecheck
pnpm test
pnpm dev
```

## Ground rules

These come from the project's design and are not negotiable in a pull request:

1. **No project change without user approval.** Anything that modifies a Premiere project goes through the plan-and-approval pipeline. Do not add tools that mutate directly.
2. **Documented APIs only.** No undocumented Premiere interfaces, no QE DOM, no patching of Adobe software, and nothing that circumvents licensing or DRM.
3. **Be honest about capability.** If the Premiere API cannot do something, the tool must say so. Never report success for an operation that did not happen.
4. **No secrets in the repository.** No API keys, tokens, account details or personal file paths, in code, tests, fixtures, logs or documentation.
5. **The bridge stays local.** It binds to `127.0.0.1` only.
6. **Version-specific Premiere code lives in the executor**, behind a capability check. Other packages must not assume a Premiere version.

## Making a change

1. Open an issue first for anything larger than a small fix, so the approach can be agreed.
2. Create a branch from `main`.
3. Keep the change focused. Add or update tests for behaviour you change.
4. Run `pnpm typecheck` and `pnpm test`.
5. Update documentation that the change makes inaccurate, and add a line under *Unreleased* in `CHANGELOG.md`.
6. Open a pull request describing what changed, why, and how you tested it. Say plainly what you could not test.

## Code style

- TypeScript throughout; Python only in the analysis service.
- Code must run under Node's built-in type stripping: no `enum`, no parameter properties, no namespaces; use `import type` for types and include the `.ts` extension in relative imports.
- Validate every message and tool input with a zod schema from `packages/protocol`.
- Tests use the built-in `node:test` runner.
- Comments explain *why*, not *what*.

## Reporting Premiere compatibility results

Results from versions the maintainers cannot test are especially welcome.

1. Follow section 4 of [docs/SETUP.md](docs/SETUP.md) on a **new empty project**.
2. Run `pnpm test:premiere` and the checks in [the checklist](docs/REAL_PREMIERE_CHECKLIST.md).
3. Open a pull request or issue attaching the newest file in `test-results/` and stating your exact Premiere version and Windows version.

Check the file before attaching it: it can contain local file paths. Replace anything you consider private.

## Security issues

Do not open a public issue for a vulnerability. See [SECURITY.md](SECURITY.md).

## Licence

By contributing you agree that your contribution is licensed under the [Apache License 2.0](LICENSE), the licence of this project.
