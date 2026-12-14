# Claude subscription mode and Anthropic's terms

Read on 2026-12-12 and 2026-12-13 from Anthropic's public pages. This is a developer's reading, not legal advice. **Vibe Editor must not be released to other people with this mode until the open questions below are answered by Anthropic.** So the published version does not have it (0.3.0): `repository.json` carries `inChatClaudeCode`, and `pnpm package` writes `false` unless `--own-claude-code` is given, which names the result `personal-do-not-share`.

## How the mode works

- It starts the official Claude Code program that the person installed, unmodified, through its documented command line (`claude --print`), connected to Vibe Editor's own MCP server.
- The person signs in to Claude Code themselves, in Claude Code's own window, on Anthropic's own page. Vibe Editor's *Sign in to Claude* button only opens `claude auth login`.
- To show which account type is active it runs `claude auth status` and keeps the kind of sign-in and the plan's name. It does not read Claude Code's files, and never sees, stores, copies or passes on a token. The e-mail address and organisation in that answer are dropped.
- If Claude Code would use an API key, a token or a cloud provider instead of the plan, Vibe Editor does not start it and says why. It never moves to the Claude API engine by itself, and never the other way.
- Claude Code is not bundled, changed, renamed or restyled, and Vibe Editor does not present itself as Claude Code.

## What Anthropic's pages say

| Source | What it says, in short |
|---|---|
| [Claude Code: legal and compliance](https://code.claude.com/docs/en/legal-and-compliance) | Developers of products and services, the Agent SDK included, should use API-key authentication. Third parties may not offer Claude.ai login or route requests through Free, Pro or Max credentials on behalf of their users. |
| Same page | Products may run the unmodified Claude Code program under the Commercial Terms when each end user authenticates with their own credentials. Its built-in sign-in methods may not be removed, disabled or restricted. An end user may sign in to the unmodified program with their own subscription. |
| Same page | Claude Code's name may not be used as a product's own branding. |
| [Help Center article 15036540](https://support.claude.com/en/articles/15036540) (30 October 2026) | Use of `claude -p`, the Agent SDK and third-party apps counts against the subscription's limits. |

## What follows

| Use | Reading |
|---|---|
| You, on your own computer, with your own Claude Code and plan | Fits the description of an end user signed in to the unmodified program. This is what is built and tested. |
| Your own Claude Code session using Vibe Editor's MCP server | The ordinary use of MCP. No open question known. |
| Claude API engine with the person's own API key | The documented way for products. Always available, always the person's choice. |
| **Giving Vibe Editor to others with the in-chat subscription mode on** | **Unresolved. Do not assume that working personally means it may be redistributed.** |

## Questions for Anthropic

1. May an open-source desktop application, distributed to others, start the end user's own unmodified Claude Code with `claude --print` for its chat, when that user has signed in to it with a Pro or Max plan?
2. Does a button that runs `claude auth login` in Claude Code's own window count as "offering Claude.ai login"?
3. Vibe Editor refuses to start Claude Code when an API key would be used, so that nobody is billed by surprise. Does that count as "restricting" a built-in sign-in method, although Claude Code itself is left as it is?
4. Is passing `--system-prompt-file`, `--tools ""` and `--strict-mcp-config`, all documented options, still "unmodified"?
5. Is "Claude Code" acceptable as the label of the engine in Settings?

## Before a public release

- Ask these questions in writing and file the answers here, with their date.
- Without a clear yes to question 1, the release must come with the Claude API engine as the default and the in-chat Claude Code engine left out. People can still connect their own Claude Code to the MCP server.
- Read the pages above again: they change. `docs/RELEASING.md` has this as a step that blocks a release.
