// Activity history, kept in a local SQLite file (Node's built-in driver; no native dependency).
// Records are append-mostly: the only later change is linking a record to the undo or
// rollback that reversed it.
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { HistoryRecordSchema } from "@vibe/protocol";
import type { HistoryRecord } from "@vibe/protocol";

export class HistoryStore {
  private readonly db: DatabaseSync;

  /** Pass ":memory:" for tests. */
  constructor(dataDirOrMemory: string) {
    this.db = new DatabaseSync(dataDirOrMemory === ":memory:" ? ":memory:" : path.join(dataDirOrMemory, "history.db"));
    this.db.exec("CREATE TABLE IF NOT EXISTS records (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, body TEXT NOT NULL)");
    this.db.exec("CREATE INDEX IF NOT EXISTS records_created ON records (created_at)");
    // A change is written here before it is sent to Premiere and taken out when its record is
    // written. Anything still here at start-up was cut short by the bridge stopping.
    this.db.exec("CREATE TABLE IF NOT EXISTS running (id TEXT PRIMARY KEY, body TEXT NOT NULL)");
  }

  add(record: HistoryRecord): void {
    this.db.prepare("INSERT INTO records (id, created_at, body) VALUES (?, ?, ?)").run(record.id, record.createdAt, JSON.stringify(record));
  }

  /** Notes that a change is about to be sent to Premiere. `record` is what to keep if no answer is ever seen. */
  begin(record: HistoryRecord): void {
    this.db.prepare("INSERT OR REPLACE INTO running (id, body) VALUES (?, ?)").run(record.id, JSON.stringify(record));
  }

  /** The change has an outcome on record; forget the journal entry. */
  end(id: string): void {
    this.db.prepare("DELETE FROM running WHERE id = ?").run(id);
  }

  /**
   * Call once at start-up. Changes that were running when the bridge last stopped become
   * records with an unknown outcome, and are returned so the person can be told.
   */
  recoverInterrupted(): HistoryRecord[] {
    const rows = this.db.prepare("SELECT id, body FROM running").all() as Array<{ id: string; body: string }>;
    const recovered: HistoryRecord[] = [];
    for (const row of rows) {
      const record = this.parse(row.body);
      if (record && !this.get(record.id)) {
        this.add(record);
        recovered.push(record);
      }
      this.end(row.id);
    }
    return recovered;
  }

  get(id: string): HistoryRecord | null {
    const row = this.db.prepare("SELECT body FROM records WHERE id = ?").get(id) as { body: string } | undefined;
    return row ? this.parse(row.body) : null;
  }

  update(id: string, change: Partial<Pick<HistoryRecord, "undoneBy" | "rolledBackBy">>): void {
    const record = this.get(id);
    if (!record) return;
    this.db.prepare("UPDATE records SET body = ? WHERE id = ?").run(JSON.stringify({ ...record, ...change }), id);
  }

  /** Newest first. */
  recent(limit = 100): HistoryRecord[] {
    const rows = this.db.prepare("SELECT body FROM records ORDER BY created_at DESC, rowid DESC LIMIT ?").all(limit) as Array<{ body: string }>;
    return rows.flatMap((row) => {
      const record = this.parse(row.body);
      return record ? [record] : [];
    });
  }

  close(): void {
    this.db.close();
  }

  private parse(body: string): HistoryRecord | null {
    try {
      const parsed = HistoryRecordSchema.safeParse(JSON.parse(body));
      return parsed.success ? parsed.data : null; // a record from an incompatible version is skipped, not fatal
    } catch {
      return null;
    }
  }
}
