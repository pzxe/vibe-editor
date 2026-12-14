import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { describeOperation } from "@vibe/protocol";
import type { Operation, SequenceSnapshot } from "@vibe/protocol";
import { makeTranslator } from "../src/i18n/translate.ts";
import type { Locale } from "../src/i18n/translate.ts";

// Only what describeOperation reads.
const clip = {
  id: "c1", name: 'It\'s "fine".mp4', start: 2, end: 5,
  effects: [{ name: "Motion", params: [{ index: 1, name: "Scale", value: 100 }] }],
  transitionIn: { name: "Cross Dissolve" }, transitionOut: { name: "Cross Dissolve" },
};
const sequence = { frameRate: 25, videoTracks: [{ index: 0, name: "V1", clips: [clip] }, { index: 1, name: "V2", clips: [] }], audioTracks: [{ index: 0, name: "A1", clips: [] }] } as unknown as SequenceSnapshot;
const c = { clipId: "c1" };
const operations = [
  { type: "marker.add", name: "Hit", start: 1 },
  { type: "marker.remove", name: "Hit", start: 1 },
  { type: "track.setMuted", trackKind: "audio", trackIndex: 0, muted: true },
  { type: "track.setMuted", trackKind: "audio", trackIndex: 0, muted: false },
  { type: "graphic.place", graphicId: "g", name: "Title", trackIndex: 1, start: 1, duration: 2.5 },
  { type: "graphic.place", graphicId: "g", name: "Title", trackIndex: 1, start: 1 },
  { type: "asset.place", assetId: "a", name: "Boom", mediaKind: "audio", trackIndex: 0, start: 1, duration: 2 },
  { type: "asset.place", assetId: "a", name: "Boom", mediaKind: "audio", trackIndex: 0, start: 1 },
  { type: "clip.move", ...c, start: 7 },
  { type: "clip.move", ...c, start: 7, trackIndex: 1 },
  { type: "clip.move", clipId: "gone", start: 7 },
  { type: "clip.trim", ...c, start: 3, end: 4 },
  { type: "clip.trim", clipId: "gone", start: 3, end: 4 },
  { type: "clip.remove", ...c },
  { type: "clip.remove", clipId: "gone" },
  { type: "graphic.remove", ...c },
  { type: "clip.setDisabled", ...c, disabled: true },
  { type: "clip.setDisabled", ...c, disabled: false },
  { type: "clip.split", ...c, at: 3 },
  { type: "clip.rename", ...c, name: "New" },
  { type: "effect.add", ...c, matchName: "AE.ADBE Gaussian Blur 2" },
  { type: "effect.remove", ...c, effectIndex: 0 },
  { type: "effect.remove", ...c, effectIndex: 9 },
  { type: "effect.setParam", ...c, effectIndex: 0, paramIndex: 1, value: 120 },
  { type: "effect.setParam", ...c, effectIndex: 9, paramIndex: 1, value: [0.5, 0.5] },
  { type: "effect.setKeyframes", ...c, effectIndex: 0, paramIndex: 1, keyframes: [] },
  { type: "effect.setKeyframes", ...c, effectIndex: 0, paramIndex: 1, keyframes: [{ time: 2, value: 1 }] },
  { type: "effect.setKeyframes", ...c, effectIndex: 0, paramIndex: 1, keyframes: [{ time: 2, value: 100 }, { time: 3, value: 120 }] },
  { type: "effect.setKeyframes", ...c, effectIndex: 0, paramIndex: 1, keyframes: [{ time: 2, value: 100 }, { time: 2.5, value: 110 }, { time: 3, value: 120 }] },
  { type: "transition.add", ...c, matchName: "x", edge: "start", duration: 1 },
  { type: "transition.add", ...c, matchName: "x", edge: "end", duration: 1 },
  { type: "transition.remove", ...c, edge: "start" },
  { type: "transition.remove", ...c, edge: "end" },
  { type: "transition.remove", clipId: "gone", edge: "start" },
  { type: "transition.remove", clipId: "gone", edge: "end" },
] as unknown as Operation[];

for (const code of ["ar", "de", "ja"]) {
  test(`${code}: every kind of step is translated, with its names, times and numbers`, () => {
    const locale = JSON.parse(fs.readFileSync(new URL(`../src/i18n/locales/${code}.json`, import.meta.url), "utf8")) as Locale;
    const { tb } = makeTranslator(locale, code === "ar" ? "rtl" : "ltr");
    for (const operation of operations) {
      const english = describeOperation(operation, sequence);
      const said = tb(english);
      assert.notEqual(said, english, `not translated: ${english}`);
      assert.doesNotMatch(said, /\{[a-z]+\d?\}| on V1| of "| the (start|end) /, said);
      for (const value of english.match(/\d\d:\d\d:\d\d:\d\d|It's "fine"\.mp4/g) ?? []) assert.ok(said.includes(value), `${value} is missing from: ${said}`);
    }
  });
}
