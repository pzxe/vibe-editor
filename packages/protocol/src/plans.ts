// Plans, execution reports, activity history and the tool list, as sent over the wire.
import { z } from "zod";
import { OperationSchema } from "./operations.ts";
import { SequenceSnapshotSchema } from "./snapshot.ts";

const id = z.string().min(1).max(64);
const text = z.string().max(2000);

export const PlanOperationSchema = z.object({
  id,
  operation: OperationSchema,
  dependsOn: z.array(id).max(200),
  description: text,
  /** cannot be undone by an inverse operation; a checkpoint is taken first */
  destructive: z.boolean(),
  /** why this operation cannot run against the current timeline, or null */
  issue: text.nullable(),
});
export type PlanOperation = z.infer<typeof PlanOperationSchema>;

export const PlanSchema = z.object({
  id,
  /** Increases whenever the plan or the timeline under it changes. A decision must name the revision it saw. */
  revision: z.number().int().nonnegative(),
  title: z.string().max(200),
  /** the request that led to this plan, in the person's words, when there was one */
  request: text.nullable(),
  source: z.enum(["manual", "engine"]),
  createdAt: z.string(),
  sequenceId: z.string().max(128),
  baseVersion: z.number().int().nonnegative(),
  operations: z.array(PlanOperationSchema).min(1).max(200),
  /** predicted sequence if every valid operation runs; drives the before/after preview */
  preview: SequenceSnapshotSchema.nullable(),
  status: z.enum(["proposed", "executing"]),
});
export type Plan = z.infer<typeof PlanSchema>;

export const OperationResultSchema = z.object({
  operationId: id,
  status: z.enum(["done", "failed", "skipped"]),
  error: text.nullable(),
  /** null when the operation did not run */
  verified: z.boolean().nullable(),
  mismatches: z.array(text).max(20),
  inverse: OperationSchema.nullable(),
});
export type OperationResult = z.infer<typeof OperationResultSchema>;

export const CheckpointSchema = z.object({ id, name: z.string().max(200) });
export type Checkpoint = z.infer<typeof CheckpointSchema>;

/** What the executor reports after running an approved plan. */
export const ExecutionReportSchema = z.object({
  checkpoint: CheckpointSchema.nullable(),
  results: z.array(OperationResultSchema).max(200),
});
export type ExecutionReport = z.infer<typeof ExecutionReportSchema>;

export const HistoryOperationSchema = z.object({
  id,
  operation: OperationSchema,
  description: text,
  destructive: z.boolean(),
  approved: z.boolean(),
  /** unknown: Premiere or the bridge stopped before saying what happened to this step */
  result: z.enum(["done", "failed", "skipped", "not_run", "unknown"]),
  error: text.nullable(),
  verified: z.boolean().nullable(),
  mismatches: z.array(text).max(20),
  affected: z.array(z.string().max(600)).max(20),
});
export type HistoryOperation = z.infer<typeof HistoryOperationSchema>;

export const HistoryRecordSchema = z.object({
  /** operation ID shown to the person */
  id,
  createdAt: z.string(),
  finishedAt: z.string(),
  kind: z.enum(["plan", "undo", "rollback"]),
  title: z.string().max(200),
  request: text.nullable(),
  source: z.enum(["manual", "engine", "user"]),
  /** failed: nothing changed. unknown: the change was sent to Premiere and no answer came back, so some or all of it may have been applied. */
  status: z.enum(["executed", "partial", "failed", "rejected", "unknown"]),
  sequence: z.object({ id: z.string().max(128), name: z.string().max(512) }).nullable(),
  operations: z.array(HistoryOperationSchema).max(200),
  checkpoint: CheckpointSchema.nullable(),
  /** inverse operations in the order they must run; null when undo is not possible */
  inverse: z.array(OperationSchema).max(200).nullable(),
  /** the record this one undid or rolled back */
  target: id.nullable(),
  undoneBy: id.nullable(),
  rolledBackBy: id.nullable(),
  note: text.nullable(),
  /** person: they pressed approve or confirm. policy: applied by Claude under the "ordinary edits run without asking" rule. */
  approvedBy: z.enum(["person", "policy"]).default("person"),
  /** the plan this record came from, when there was one */
  planId: id.nullable().default(null),
});
export type HistoryRecord = z.infer<typeof HistoryRecordSchema>;

/**
 * read / analyze / generate: change nothing in the project.
 * edit: hands a list of operations to the execution pipeline, which checks, checkpoints, verifies
 *       and records them, and asks the person first when its rules say so.
 * mutate / destructive: one raw operation. Never callable directly; they run only inside the pipeline.
 */
export const ToolClassSchema = z.enum(["read", "analyze", "generate", "propose", "edit", "mutate", "destructive"]);
export type ToolClass = z.infer<typeof ToolClassSchema>;

export const ToolInfoSchema = z.object({
  name: z.string().max(64),
  title: z.string().max(100),
  description: text,
  class: ToolClassSchema,
  /** true when an AI engine may call it. Single editing operations never are; engines edit only through timeline.edit, which checks, checkpoints, verifies and asks first when something would be removed. */
  engineCallable: z.boolean(),
  reversible: z.boolean(),
  requires: z.array(z.string().max(64)).max(20),
  available: z.boolean(),
  missing: z.array(z.string().max(64)).max(20),
  /** why it cannot be used right now, in words, or null when it can */
  reason: z.string().max(400).nullable().default(null),
});
export type ToolInfo = z.infer<typeof ToolInfoSchema>;
