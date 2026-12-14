// Looks whether every plugin in services/extras.json can still be downloaded as listed, and
// whether its maker has a newer release. Run it before a release:  node scripts/check-extras.mjs
// Without GITHUB_TOKEN, GitHub answers only about one run an hour.
import fs from "node:fs";

const { items } = JSON.parse(fs.readFileSync(new URL("../services/extras.json", import.meta.url), "utf8"));
const asked = new Map();
const api = (path) => {
  if (!asked.has(path)) {
    asked.set(path, fetch(`https://api.github.com/repos/${path}`, { headers: { Accept: "application/vnd.github+json", "User-Agent": "check-extras", ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}) } }).then((response) => (response.ok ? response.json() : { problem: `GitHub answered ${response.status}` })));
  }
  return asked.get(path);
};

let wrong = 0;
for (const item of items) {
  if (!item.url) continue;
  const [, repo, tag, file] = /github\.com\/([^/]+\/[^/]+)\/releases\/download\/([^/]+)\/(.+)$/.exec(item.url);
  const release = await api(`${repo}/releases/tags/${tag}`);
  const asset = release.assets?.find((one) => one.name === decodeURIComponent(file));
  const changed = asset && (asset.size !== item.bytes || (asset.digest && asset.digest !== `sha256:${item.sha256}`));
  if (release.problem?.endsWith("403")) {
    console.log("GitHub answers no more questions for now. Try again in an hour, or set GITHUB_TOKEN.");
    process.exit(2);
  }
  const problem = release.problem ?? (!asset ? "the file is gone" : changed ? "the file was replaced" : null);
  if (problem) {
    wrong++;
    console.log(`WRONG  ${item.id}: ${problem}`);
    continue;
  }
  const latest = await api(`${repo}/releases/latest`);
  // the same file under a newer number; a maker may release other things in the same place
  const letters = (name) => name.replace(/[^a-z]/gi, "");
  const same = latest.assets?.some((one) => letters(one.name) === letters(asset.name));
  if (same && latest.published_at > release.published_at) console.log(`newer  ${item.id}: ${latest.tag_name} (listed: ${tag})`);
}
console.log(`${items.length} listed, ${wrong} wrong`);
process.exit(wrong > 0 ? 1 : 0);
