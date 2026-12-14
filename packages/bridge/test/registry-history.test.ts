import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { OperationSchema } from "@vibe/protocol";
import type { HistoryRecord } from "@vibe/protocol";
import { HistoryStore } from "../src/history/store.ts";
import { TOOLS, isEngineCallable, listTools, unavailableReason } from "../src/registry/tools.ts";

const all = (features: string[]) => ({ simulated: true, features: Object.fromEntries(features.map((f) => [f, true])) });

test("no raw editing operation is callable by an AI engine; editing goes through one pipeline tool", () => {
  const changing = TOOLS.filter((t) => t.class === "mutate" || t.class === "destructive");
  assert.ok(changing.length >= 6);
  for (const tool of changing) assert.equal(isEngineCallable(tool), false, tool.name);
  for (const info of listTools(null)) if (info.class === "mutate" || info.class === "destructive") assert.equal(info.engineCallable, false, info.name);
  const edit = listTools(null).filter((t) => t.class === "edit");
  assert.deepEqual(edit.map((t) => t.name).sort(), ["timeline.edit", "timeline.export", "timeline.undo"], "the only engine tools that can lead to a change");
  assert.ok(edit.every((t) => t.engineCallable && t.requires.includes("plan.execute")));
});

test("every operation type has a tool, and destructive ones are marked irreversible", () => {
  const types = OperationSchema.options.map((option) => option.shape.type.value);
  for (const type of types) assert.ok(TOOLS.some((t) => t.name === type), `missing tool for ${type}`);
  const remove = TOOLS.find((t) => t.name === "clip.remove")!;
  assert.equal(remove.class, "destructive");
  assert.equal(remove.reversible, false);
});

test("tools are unavailable when Premiere lacks a feature they need", () => {
  const none = listTools(null);
  assert.deepEqual(none.filter((t) => t.available).map((t) => t.name).sort(), ["asset.add", "assets.search", "attachment.view", "captions.export", "extras.list", "file.create", "graphic.create", "graphics.templates", "history.read", "link.open", "media.listen", "media.make", "media.motion", "media.overview", "media.scenes", "media.silence", "media.sounds", "media.transcribe", "person.ask", "sound.make", "speech.search", "transcript.fix", "transcript.open", "workflow.open"], "with no Premiere connected, only what does not need Premiere is available");
  assert.equal(none.find((t) => t.name === "timeline.edit")?.available, false);

  const noEditing = listTools(all(["sequence.read", "clip.move", "clip.trim", "markers"]));
  assert.equal(noEditing.find((t) => t.name === "sequence.read")?.available, true);
  assert.deepEqual(noEditing.find((t) => t.name === "clip.move")?.missing, ["plan.execute"]);

  const editing = all(["plan.execute", "clip.move"]);
  assert.equal(unavailableReason("clip.move", editing), null);
  assert.match(unavailableReason("clip.trim", editing)!, /not available in this version/);
  assert.match(unavailableReason("clip.move", null)!, /not connected/);
});

const record = (id: string, createdAt: string): HistoryRecord => ({
  id,
  createdAt,
  finishedAt: createdAt,
  kind: "plan",
  title: `Record ${id}`,
  request: null,
  source: "manual",
  status: "executed",
  sequence: { id: "s", name: "Seq" },
  operations: [],
  checkpoint: null,
  inverse: [{ type: "marker.remove", name: "m", start: 1 }],
  target: null,
  undoneBy: null,
  rolledBackBy: null,
  note: null,
  approvedBy: "person",
  planId: null,
});

test("history survives a restart, lists newest first, and links reversals", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "vibe-history-"));
  try {
    let store = new HistoryStore(dir);
    store.add(record("a", "2026-01-01T00:00:00.000Z"));
    store.add(record("b", "2026-01-02T00:00:00.000Z"));
    store.add(record("c", "2026-01-02T00:00:00.000Z"));
    store.update("a", { undoneBy: "b" });
    store.close();

    store = new HistoryStore(dir);
    assert.deepEqual(store.recent().map((r) => r.id), ["c", "b", "a"]);
    assert.deepEqual(store.recent(1).map((r) => r.id), ["c"]);
    assert.equal(store.get("a")?.undoneBy, "b");
    assert.deepEqual(store.get("a")?.inverse, [{ type: "marker.remove", name: "m", start: 1 }]);
    assert.equal(store.get("missing"), null);
    assert.throws(() => store.add(record("a", "2026-01-03T00:00:00.000Z")), "ids are unique");
    store.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
