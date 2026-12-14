import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { TOOLS, NOT_CONNECTED, NOT_IN_THIS_PREMIERE, NOT_SET_UP, WORKFLOW_OFF } from "@vibe/bridge/registry";
import { TEMPLATES } from "../../renderer/src/templates.ts";
import { LANGUAGES, makeTranslator, pickLanguage } from "../src/i18n/translate.ts";
import type { Locale } from "../src/i18n/translate.ts";
import { EXTRA_PHRASES, PHRASES } from "../src/i18n/phrases.ts";
import { GROUPS, groupOf, matches } from "../src/tool-groups.ts";
import { localeProblems } from "./locale-problems.ts";

const repo = (file: string) => new URL(`../../../${file}`, import.meta.url);
const locale = (code: string): Locale => JSON.parse(fs.readFileSync(new URL(`../src/i18n/locales/${code}.json`, import.meta.url), "utf8")) as Locale;
const plain = (text: string) => text.replace(/[\u2068\u2069]/g, "");

for (const language of LANGUAGES.filter(({ code }) => code !== "en")) {
  test(`${language.code}: every text is there, with its placeholders`, () => assert.deepEqual(localeProblems(language.code), []));
}

test("no language file is left out of the language list", () => {
  const files = fs.readdirSync(new URL("../src/i18n/locales/", import.meta.url)).map((file) => file.replace(".json", "")).sort();
  assert.deepEqual(files, LANGUAGES.map(({ code }) => code).filter((code) => code !== "en").sort());
});

test("everything the bridge says about tools, workflows and what Claude is doing is in the phrase list", () => {
  const known = new Set(PHRASES);
  for (const tool of TOOLS) for (const text of [tool.title, tool.description]) assert.ok(known.has(text), `not in phrases.ts: ${text}`);
  for (const template of TEMPLATES) for (const text of [template.title, template.summary]) assert.ok(known.has(text), `not in phrases.ts: ${text}`);
  for (const text of [NOT_CONNECTED, NOT_IN_THIS_PREMIERE, NOT_SET_UP, WORKFLOW_OFF]) assert.ok(known.has(text), text);
  const extras = JSON.parse(fs.readFileSync(repo("services/extras.json"), "utf8")) as { items: Array<{ about: string }> };
  for (const { about } of extras.items) assert.ok(known.has(about), `not in phrases.ts: ${about}`);
  assert.deepEqual(EXTRA_PHRASES.filter((text) => !extras.items.some(({ about }) => about === text)), [], "no longer in services/extras.json");
  const source = fs.readFileSync(repo("packages/bridge/src/engines/tools.ts"), "utf8");
  const activities = [...source.matchAll(/^\s+activity: "(.+)",$/gm)].map((match) => match[1]!);
  assert.ok(activities.length > 20);
  for (const text of activities) assert.ok(known.has(text), `not in phrases.ts: ${text}`);
  for (const pack of fs.readdirSync(repo("tool-packs"))) {
    const manifest = JSON.parse(fs.readFileSync(repo(`tool-packs/${pack}/pack.json`), "utf8")) as { title: string; description: string };
    for (const text of [manifest.title, manifest.description]) assert.ok(known.has(text), `not in phrases.ts: ${text}`);
  }
});

test("the status sentences in the phrase list are still what the code says", () => {
  const files = ["packages/bridge/src/server.ts", "packages/bridge/src/chat/service.ts", "packages/bridge/src/chat/press.ts", "packages/bridge/src/engines/tools.ts", "packages/bridge/src/plans/manager.ts", "packages/bridge/src/packs/store.ts", "packages/bridge/src/engines/claude-api.ts", "packages/bridge/src/engines/claude-code.ts", "packages/bridge/src/registry/tools.ts", "packages/bridge/src/diagnostics.ts", "packages/bridge/src/premiere/readiness.ts", "packages/bridge/src/helpers/store.ts", "packages/bridge/src/files/download.ts", "packages/bridge/src/extras/store.ts", "packages/bridge/src/feedback/github.ts", "packages/ui/src/bridge.ts"];
  const source = files.map((file) => fs.readFileSync(repo(file), "utf8")).join("\n");
  const from = PHRASES.indexOf("Premiere is not connected.");
  for (const phrase of PHRASES.slice(from)) {
    const longest = phrase.split(/\{[a-z]+\d?\}/).sort((a, b) => b.length - a.length)[0]!;
    assert.ok(source.includes(longest), `no longer said anywhere: ${phrase}`);
  }
});

test("a tricky clip name cannot change what a step to confirm says", () => {
  const { tb } = makeTranslator(locale("ar"), "rtl");
  const said = plain(tb('Remove "A" on V1 (00:00:00:00 – 00:00:01:00)" on V2 (00:00:05:00 – 00:00:09:00)'));
  for (const part of ['A" on V1 (00:00:00:00 – 00:00:01:00)', "V2", "00:00:05:00", "00:00:09:00"]) assert.ok(said.includes(part), part);
  assert.ok(said.startsWith("حذف "));
  // a name that happens to be a known sentence is a name, and stays as it is
  assert.ok(plain(tb('Remove "Thinking" on V1 (00:00:05:00 – 00:00:09:00)')).includes('"Thinking"'));
});

test("sentences nobody translated come back as they were", () => {
  const { tb } = makeTranslator(locale("ar"), "rtl");
  assert.equal(tb("Something brand new."), "Something brand new.");
  assert.equal(makeTranslator(null, "ltr").tb("Reading the timeline"), "Reading the timeline");
});

test("values are kept apart in right-to-left text, and never read as placeholders", () => {
  assert.equal(makeTranslator(locale("ar"), "rtl").t("files.remove", { name: "a.mp4" }), "إزالة \u2068a.mp4\u2069");
  assert.equal(makeTranslator(null, "ltr").t("files.tooLarge", { name: "{size}", size: 200 }), '"{size}" is larger than 200 MB.');
});

test("the computer's language is followed when it is one of ours", () => {
  assert.equal(pickLanguage(["ar-SA", "en-US"]), "ar");
  assert.equal(pickLanguage(["zh-TW"]), "zh-Hant");
  assert.equal(pickLanguage(["zh-CN"]), "zh-Hans");
  assert.equal(pickLanguage(["sv-SE", "de-AT"]), "de");
  assert.equal(pickLanguage(["sv-SE"]), "en");
});

test("tools are grouped, and found in either language", () => {
  for (const tool of TOOLS) assert.ok(GROUPS.includes(groupOf(tool)));
  assert.equal(groupOf({ name: "clip.effects" }), "effects");
  assert.equal(groupOf({ name: "clip.split" }), "clips");
  assert.ok(matches("الايقاع", ["تعليم الإيقاع"]), "alef forms are the same letter to a search");
  assert.ok(matches("cut CLIP", ["تقطيع مقطع", "Cut clip in two"]));
  assert.ok(!matches("cut banana", ["Cut clip in two"]));
});
