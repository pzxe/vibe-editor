# Suggestions and problem reports on GitHub

The **About** page in the panel posts suggestions and problem reports as issues in the project's repository. This page is for whoever owns that repository, or a fork of it.

## How it works

- `repository.json` says which repository this copy belongs to: `owner`, `name`, and `appClientId`.
- A report is posted as the person who wrote it, with their own GitHub account. They sign in once on github.com by typing a short code ("device flow"). Their token is stored encrypted for their Windows account.
- GitHub's token lasts eight hours; Vibe Editor renews it by itself, which needs no secret after a device-flow sign-in.
- Labels are only kept for people who may write to the repository, so every title starts with `[Suggestion]` or `[Problem]`.
- There is no key of the project's in the program. Anyone could take it out and post in the project's name.
- The log is cleaned of paths, names, e-mail addresses and keys, then shown to the person, who can change it. Issues are public.
- A long log continues in comments. At most the last 200,000 characters are sent.

| `name` | `appClientId` | What people see |
|---|---|---|
| `null` | any | No buttons for sending; a line says why |
| set | `null` | GitHub's own form opens in the browser with the text filled in. Only the end of the log fits |
| set | set | Everything is sent from the panel |

## Setting it up once

1. Create the public repository and put its name in `repository.json`.
2. On GitHub: **Settings > Developer settings > GitHub Apps > New GitHub App**.
   - Name and homepage: anything; the homepage can be the repository.
   - Under **Webhook**, untick **Active**.
   - Tick **Enable Device Flow**.
   - **Repository permissions > Issues: Read and write**. Nothing else.
   - **Where can this GitHub App be installed?** Only on this account.
3. After creating it, choose **Install App** and install it on this one repository.
4. Copy the **Client ID** (starts with `Iv`) into `appClientId`. It is public, not a secret. Do **not** create or share a client secret or private key.
5. Build again with `pnpm package --with-panel`.

**Not yet tried against the real GitHub:** the tests use a stand-in. Send one report yourself before releasing.
