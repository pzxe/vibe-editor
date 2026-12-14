// One press in the Tools view: every job and hint belongs to a tool that exists, and subtitle files are read as written.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { readSubtitles, subtitles } from "../src/analysis/subtitles.ts";
import { HINTS, RECIPES, orderFor } from "../src/chat/press.ts";
import { TOOLS } from "../src/registry/tools.ts";

test("no job or hint is written for a tool that does not exist", () => {
  const workflows = fs.readdirSync(path.resolve(import.meta.dirname, "../../../tool-packs")).map((id) => `workflow:${id}`);
  const known = new Set([...TOOLS.map((tool) => tool.name), ...workflows]);
  assert.deepEqual([...Object.keys(RECIPES), ...Object.keys(HINTS)].filter((id) => !known.has(id)), []);
  // and each is done one way only
  assert.deepEqual(Object.keys(HINTS).filter((id) => id in RECIPES), []);
});

test("an order names the tool, its job and the language of the reply", () => {
  const order = orderFor({ id: "workflow:chapters", title: "YouTube chapters", description: "Writes the chapter list." }, "Arabic");
  assert.match(order, /"YouTube chapters"/);
  assert.match(order, /workflow_open/);
  assert.match(order, /Arabic/);
  assert.match(orderFor({ id: "graphic.template.neon-sign", title: "Neon sign", description: "Words." }, "Arabic"), /Use the template "neon-sign"/);
});

test("a subtitle file is read back as it was written, and odd ones are read too", () => {
  const lines = [{ text: "Tom & <Jerry>", from: 1, to: 2.5 }, { text: "مرحبا", from: 3600, to: 3602 }];
  assert.deepEqual(readSubtitles(subtitles(lines, "srt")), [{ text: "Tom & ", from: 1, to: 2.5 }, lines[1]].map((l) => ({ ...l!, text: l!.text.trim() })));
  assert.deepEqual(readSubtitles(subtitles(lines, "vtt")), lines);
  assert.deepEqual(readSubtitles("\uFEFF1\n00:01,500 --> 00:02,000\n{\\an8}<b>Hi</b>\nthere\n\nnot a subtitle\n"), [{ text: "Hi there", from: 1.5, to: 2 }]);
  assert.deepEqual(readSubtitles("no times here"), []);
});
