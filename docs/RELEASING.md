# Releases and versioning

## Version numbers

Vibe Editor uses [Semantic Versioning](https://semver.org). One version number covers the whole repository; the bridge, interface and plugin are released together.

- **0.x** — pre-release. Anything may change between minor versions.
- **MAJOR** — a change that breaks existing setups: a new minimum Premiere version, an incompatible wire-protocol change, or a data-folder format that cannot be migrated.
- **MINOR** — new features, new tools, support for a new Premiere version.
- **PATCH** — fixes only.

Two other numbers are tracked separately:

- **Protocol version** (`PROTOCOL_VERSION` in `packages/protocol`). Increased only when the bridge and a client can no longer understand each other. The bridge refuses clients with a different protocol version, with a clear message.
- **Minimum Premiere version** (`host.minVersion` in the plugin manifest). Raising it is a MAJOR change.

## What a release contains

1. Source code, tagged `vMAJOR.MINOR.PATCH`.
2. `VibeEditor-<version>-setup.exe` and `VibeEditor-<version>-portable.zip`, both built with `pnpm package`.
3. The UXP plugin package is built (`pnpm build:panel`) but not shipped. The CEP panel is shipped, described as early, with what has and has not been tried in Premiere.
4. Release notes taken from `CHANGELOG.md`.
5. A compatibility statement: which Premiere versions the live checklist was run on for this release.

Both contain Node.js and FFmpeg, pinned with their SHA-256 in `scripts/package/components.mjs` (D103). The first build downloads them into `.cache`. The setup program needs [Inno Setup 6](https://jrsoftware.org/isinfo.php) on the building computer; without it only the zip is made.

To move to a newer Node.js or FFmpeg, change the version, address and SHA-256 there. To change what the app downloads on request, edit `services/helpers.json`, then run the download once for real. `pnpm package --to <folder>` builds somewhere else than `release/`, for example while a built copy is running.

The plugins on the Plugins page are in `services/extras.json`. `node scripts/check-extras.mjs` says which files have disappeared or been replaced and which have a newer release. To add one: its licence or its maker's words must allow free use, its address must be a fixed release (not a "nightly" that is replaced), a panel must be signed, and its `about` text goes into `EXTRA_PHRASES` in `packages/ui/src/i18n/phrases.ts` and every language file. Name every file that is placed; nothing else in the archive is.

`pnpm package --with-panel` makes the build with the CEP panel; its names contain `with-panel` (D120). Until the live checklist has passed in a real Premiere, the release notes must say that it is an early version and list what has and has not been tried. It is published as an ordinary GitHub release, because GitHub does not show pre-releases on the project's front page.

### Signing the panel

The test build contains the CEP panel, and Premiere loads only signed panels. `scripts/package/sign-cep.mjs` signs it with Adobe's own command, `ZXPSignCmd.exe`. Get it from Adobe's [CEP-Resources](https://github.com/Adobe-CEP/CEP-Resources/tree/master/ZXPSignCMD) repository and put it in `.cache/components/zxpsign/`, or point `VIBE_ZXPSIGN` at it. Used on 2026-12-13: `4.1.3/x64`, SHA-256 `ffc2223167225ce61d024eb463fc5ad1a1be16133f99ef334a646f7311916c98`. It is Adobe's, is not part of this repository, and never goes into a release. Without it the test build stops and packages nothing.

Without a key of your own, a self-signed one is made in `.cache/signing/` the first time. Keep that folder: never commit or share it. `VIBE_CEP_KEY` and `VIBE_CEP_KEY_PASSWORD` name another key. The signature has no time stamp, so it ends with its key, after ten years.

Keep the FFmpeg download and source links in `THIRD-PARTY-NOTICES.txt` working for as long as a release is offered: the LGPL requires the source to be available. If the upstream project deletes a build, attach its source to our release.

## Release checklist

0. **Blocks any public release:** the questions in [ANTHROPIC_TERMS.md](ANTHROPIC_TERMS.md) are answered in writing by Anthropic. Without a clear yes, build without the in-chat Claude Code engine, which is what `pnpm package` does unless `--own-claude-code` is given. **Not answered yet.**
1. `pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test` all pass on a clean clone.
2. The plugin compiles against every `@adobe/premierepro` tag listed as supported.
3. The live checklist and `pnpm test:premiere --claude` (against the **real** Premiere; a simulated run does not count) have been run on each Premiere version the release claims to support; `docs/COMPATIBILITY.md` is updated with builds and dates.
4. `CHANGELOG.md` has an entry for the version, moved out of *Unreleased*.
5. Version numbers updated in the root `package.json`, the packages, `BRIDGE_VERSION`, and the plugin manifest.
6. No secrets or personal paths in the repository:
   ```powershell
   git grep -n -I -E "sk-ant-|BEGIN [A-Z ]*PRIVATE KEY|C:\\Users\\"
   ```
7. Dependency licences reviewed for anything new (see `NOTICE`). `pnpm package` refuses unreviewed licences; read `THIRD-PARTY-NOTICES.txt` in its output.
8. `pnpm package`, then run the setup program on a computer (or Windows account) that has never had the project and has no Node.js, FFmpeg or Python. Click through it, try "Try without Premiere", the download, and the uninstaller with both answers about your data. Record where this was done. **This has not been done for any version yet.**
9. Tag, publish the release, attach artifacts.

## Branches

- `main` is always releasable: tests pass, documentation matches behaviour.
- Work happens on short-lived branches merged by pull request.

## Supported versions

Before 1.0, only the latest release receives fixes. Security fixes are described in [SECURITY.md](../SECURITY.md).

## Trying the installer where Vibe Editor is already installed

Do not. Even with another folder and `/NOICONS`, it replaces the real copy's Start menu shortcuts and uninstall entry, and uninstalling the trial removes them. Use a separate Windows account, or test the folder in `release/` directly.
