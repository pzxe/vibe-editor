// Corrections the person (or Claude, when asked) made to a transcript.
//
// The recogniser's own result is never changed. A correction says "between these two moments of
// the recording, this is what is said", and is laid over the result every time it is read, so
// captions, subtitle files and searches all see the corrected words. Kept per media file in
// `<dataDir>/transcripts`; a file that changes on disk starts afresh.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { Segment, Transcript, Word } from "./speech.ts";

const CorrectionSchema = z.object({ from: z.number(), to: z.number(), text: z.string().max(5000) });
/** Times are seconds of the media file. An empty text means nothing is said there. */
export type Correction = z.infer<typeof CorrectionSchema>;

const MAX_CORRECTIONS = 5000;
const EDGE = 0.002;

// Scripts written without spaces between words.
const UNSPACED = /[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Thai}]/u;
const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });

/** Text as separate words, also for languages that do not put spaces between them. */
export function splitWords(text: string): string[] {
  return text
    .split(/\s+/)
    .filter(Boolean)
    .flatMap((part) => {
      if (!UNSPACED.test(part)) return [part];
      const out: string[] = [];
      for (const { segment, isWordLike } of segmenter.segment(part)) {
        if (!isWordLike && out.length > 0) out[out.length - 1] += segment;
        else out.push(segment);
      }
      return out;
    });
}

/** Words as running text: no space between two words of a script that has none. */
export function joinWords(words: string[]): string {
  let text = "";
  for (const word of words) {
    const tight = text !== "" && UNSPACED.test([...text].at(-1)!) && UNSPACED.test([...word][0] ?? "");
    text += text === "" || tight ? word : ` ${word}`;
  }
  return text;
}

/** Gives new words the old words' times: unchanged ones keep theirs, the rest share what lies between. */
function retime(old: Word[], words: string[], correction: Correction): Word[] {
  let head = 0;
  while (head < old.length && head < words.length && old[head]!.word === words[head]) head++;
  let tail = 0;
  while (tail < old.length - head && tail < words.length - head && old[old.length - 1 - tail]!.word === words[words.length - 1 - tail]) tail++;
  const before = old.slice(0, head);
  const after = old.slice(old.length - tail);
  const replaced = old.slice(head, old.length - tail);
  const fresh = words.slice(head, words.length - tail);
  let middle: Word[];
  if (fresh.length === replaced.length) middle = fresh.map((word, i) => ({ ...replaced[i]!, word }));
  else {
    const start = replaced[0]?.start ?? before.at(-1)?.end ?? correction.from;
    const end = Math.max(start, replaced.at(-1)?.end ?? after[0]?.start ?? correction.to);
    const total = fresh.reduce((sum, word) => sum + word.length, 0);
    let at = start;
    middle = fresh.map((word) => {
      const from = at;
      at += ((end - start) * word.length) / Math.max(1, total);
      return { start: from, end: at, word };
    });
  }
  return [...before, ...middle, ...after];
}

export function applyCorrections(transcript: Transcript, corrections: Correction[]): Transcript {
  let segments: Segment[] = transcript.segments;
  for (const correction of corrections) {
    const inside = (from: number, to: number) => {
      const middle = (from + to) / 2;
      return middle >= correction.from - EDGE && middle <= correction.to + EDGE;
    };
    const old = segments.flatMap((segment) => segment.words.filter((word) => inside(word.start, word.end)));
    let placed = false;
    segments = segments.flatMap((segment): Segment[] => {
      if (segment.words.length === 0) {
        if (old.length > 0 || !inside(segment.start, segment.end)) return [segment];
        const text = placed ? "" : correction.text;
        placed = true;
        return text === "" ? [] : [{ ...segment, text }];
      }
      const first = segment.words.findIndex((word) => inside(word.start, word.end));
      if (first < 0) return [segment];
      const kept = segment.words.filter((word) => !inside(word.start, word.end));
      const words = placed ? kept : [...kept.slice(0, first), ...retime(old, splitWords(correction.text), correction), ...kept.slice(first)];
      placed = true;
      return words.length === 0 ? [] : [{ start: words[0]!.start, end: words.at(-1)!.end, text: joinWords(words.map((word) => word.word)), words }];
    });
  }
  return { ...transcript, segments };
}

/** One line of an opened transcript. `at` and `until` are in the times the person sees; `from` and `to` are media seconds. */
export interface TranscriptLine {
  at: number;
  until: number;
  from: number;
  to: number;
  text: string;
}

interface Opened {
  file: string;
  label: string;
  timesAre: string;
  transcript: Transcript;
  report(fileSeconds: number): number | null;
}

export interface Transcripts {
  /** the transcript with the corrections made so far */
  corrected(file: string, transcript: Transcript): Transcript;
  correct(file: string, corrections: Correction[]): void;
  /** Makes a transcript available to the interface for reading and correcting, and returns its name. */
  open(opened: Opened): string;
  read(ref: string): { label: string; timesAre: string; language: string; corrected: boolean; lines: TranscriptLine[] } | null;
  /** Replaces the text of lines, as numbered by the last `read`. False when the transcript is not open or a line does not fit. */
  save(ref: string, lines: Array<{ from: number; to: number; text: string }>): boolean;
  /** Back to what the recogniser heard, for the part this transcript covers. */
  reset(ref: string): boolean;
}

const MAX_OPEN = 50;

export function createTranscripts(dataDir: string): Transcripts {
  const dir = path.join(dataDir, "transcripts");
  const opened = new Map<string, Opened>();

  const store = (file: string): string | null => {
    try {
      const stat = fs.statSync(file);
      const key = crypto.createHash("sha256").update(JSON.stringify([path.resolve(file).toLowerCase(), stat.size, Math.round(stat.mtimeMs)])).digest("hex");
      return path.join(dir, `${key.slice(0, 32)}.json`);
    } catch {
      return null;
    }
  };
  const load = (file: string): Correction[] => {
    const at = store(file);
    if (!at) return [];
    try {
      return z.array(CorrectionSchema).max(MAX_CORRECTIONS).parse(JSON.parse(fs.readFileSync(at, "utf8")));
    } catch {
      return [];
    }
  };
  const write = (file: string, corrections: Correction[]) => {
    const at = store(file);
    if (!at) return;
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(`${at}.tmp`, JSON.stringify(corrections.slice(-MAX_CORRECTIONS)));
    fs.renameSync(`${at}.tmp`, at);
  };

  const corrected = (file: string, transcript: Transcript) => {
    const corrections = load(file);
    return corrections.length === 0 ? transcript : applyCorrections(transcript, corrections);
  };
  const correct = (file: string, corrections: Correction[]) => {
    const all = load(file);
    for (const next of corrections) {
      // one that covers an earlier one replaces it
      const kept = all.filter((earlier) => earlier.from < next.from - EDGE || earlier.to > next.to + EDGE);
      all.splice(0, all.length, ...kept, { from: next.from, to: next.to, text: next.text.replace(/\s+/g, " ").trim() });
    }
    write(file, all);
  };
  const linesOf = (open: Opened): TranscriptLine[] =>
    corrected(open.file, open.transcript).segments.flatMap((segment): TranscriptLine[] => {
      const words = segment.words.length > 0 ? segment.words : [{ start: segment.start, end: segment.end, word: segment.text }];
      const seen = words.flatMap((word) => {
        const a = open.report(word.start);
        const b = open.report(word.end) ?? a;
        return a === null || b === null ? [] : [{ a: Math.min(a, b), b: Math.max(a, b), word }];
      });
      if (seen.length === 0) return [];
      return [{ at: seen[0]!.a, until: seen.at(-1)!.b, from: seen[0]!.word.start, to: seen.at(-1)!.word.end, text: seen.length === words.length ? segment.text : joinWords(seen.map(({ word }) => word.word)) }];
    });

  return {
    corrected,
    correct,
    open(entry) {
      const ref = `tr-${crypto.randomUUID().slice(0, 12).replace("-", "")}`;
      opened.set(ref, entry);
      while (opened.size > MAX_OPEN) opened.delete(opened.keys().next().value!);
      return ref;
    },
    read(ref) {
      const open = opened.get(ref);
      if (!open) return null;
      return { label: open.label, timesAre: open.timesAre, language: open.transcript.language, corrected: load(open.file).length > 0, lines: linesOf(open) };
    },
    save(ref, lines) {
      const open = opened.get(ref);
      if (!open) return false;
      const known = linesOf(open);
      // Only lines that are there can be changed: the text may have been corrected elsewhere meanwhile.
      if (!lines.every((line) => known.some((k) => Math.abs(k.from - line.from) < EDGE && Math.abs(k.to - line.to) < EDGE))) return false;
      correct(open.file, lines);
      return true;
    },
    reset(ref) {
      const open = opened.get(ref);
      if (!open) return false;
      const first = open.transcript.segments[0]?.start ?? 0;
      const last = open.transcript.segments.at(-1)?.end ?? 0;
      write(open.file, load(open.file).filter((correction) => correction.to < first || correction.from > last));
      return true;
    },
  };
}
