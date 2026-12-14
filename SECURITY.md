# Security policy

Vibe Editor runs a local service that can change video projects and, later, holds an API key. Security reports are taken seriously.

## Reporting a vulnerability

Please report privately, not in a public issue:

- Use **GitHub › Security › Report a vulnerability** (private vulnerability reporting) on this repository.

Include what you found, how to reproduce it, and what an attacker could do with it. You should receive an acknowledgement within 7 days. Please allow reasonable time for a fix before disclosing publicly.

## Supported versions

Before version 1.0, only the latest release receives security fixes.

## What counts as a vulnerability

Examples of in-scope issues:

- A web page, or a program without a token, reaching the bridge or reading data from it.
- Any way to change a Premiere project without an approved plan.
- Reading or writing files outside the allowed folders.
- Secrets (API keys, tokens, the connection key) appearing in logs, the interface bundle, the plugin, or the history database.
- Content from the web, transcripts or media causing actions to run without approval.
- Code execution through a tool pack, template or downloaded asset.

Out of scope: attacks that require an attacker who already controls your Windows user account, and issues in Premiere Pro, Claude Code or the Claude API themselves (report those to Adobe or Anthropic).

## Security design

The threat model and the rules the code follows are in [docs/VIBE_SECURITY.md](docs/VIBE_SECURITY.md). In short:

- The bridge listens on `127.0.0.1` only and checks the `Host` and `Origin` of every request.
- Clients must pair with a one-time code and then present a token; only token hashes are stored.
- Project changes are possible only through an approved plan.
- No secrets belong in this repository. If you find one, report it as a vulnerability.
