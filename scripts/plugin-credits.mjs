// Writes docs/PLUGIN_CREDITS.md from services/extras.json, so that no maker is left out.
//   node scripts/plugin-credits.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** The makers, in the order of the list: name, GitHub account and what is theirs. */
export function makers() {
  const { items } = JSON.parse(fs.readFileSync(path.join(root, "services", "extras.json"), "utf8"));
  const found = new Map();
  for (const item of items) {
    const account = /github\.com\/([^/]+)/.exec(item.page)?.[1] ?? /github\.com\/([^/]+)/.exec(item.url ?? "")?.[1] ?? null;
    const maker = found.get(item.publisher) ?? { name: item.publisher, account: null, items: [] };
    maker.account ??= account;
    maker.items.push(item);
    found.set(item.publisher, maker);
  }
  return [...found.values()];
}

export function credits() {
  const rows = makers().map(({ name, account, items }) => {
    const pages = new Set(items.map((item) => item.page));
    const work = pages.size === 1 && items.length > 1 ? `[${items.length} packs](${items[0].page}): ${items.map((item) => item.name).join(", ")}` : items.map((item) => `[${item.name}](${item.page})`).join(", ");
    return `| ${name} | ${account ? `[@${account}](https://github.com/${account})` : ""} | ${work} | ${[...new Set(items.map((item) => item.licence))].join(", ")} |`;
  });
  return `# Plugins: who made them

Thank you to everyone below. The *Plugins* page of Vibe Editor only points to their work: each file is downloaded from its maker's own release page, unchanged, when a person presses **Install**. None of it is in this repository or in our installer, and each keeps its own licence.

The makers have not endorsed Vibe Editor and are not connected with it. If you like a plugin, give its project a star. If one of these is yours and you want the entry changed or removed, [open an issue](https://github.com/pzxe/vibe-editor/issues) and it will be done.

| Maker | GitHub | Plugins and packs | Licence |
|---|---|---|---|
${rows.join("\n")}

This page is written by \`scripts/plugin-credits.mjs\` from \`services/extras.json\`.
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) fs.writeFileSync(path.join(root, "docs", "PLUGIN_CREDITS.md"), credits());
