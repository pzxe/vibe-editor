// Pure time helpers shared by the bridge and the interface.
import type { Clip } from "./snapshot.ts";

const EPSILON = 1e-6;

/** Source-media time shown at a timeline time, or null when the clip does not cover that time. */
export function timelineToSource(clip: Pick<Clip, "start" | "end" | "sourceIn" | "sourceOut" | "speed" | "reversed">, timelineSeconds: number): number | null {
  if (timelineSeconds < clip.start - EPSILON || timelineSeconds > clip.end + EPSILON) return null;
  const offset = (timelineSeconds - clip.start) * clip.speed;
  return clip.reversed ? clip.sourceOut - offset : clip.sourceIn + offset;
}

/** Timeline time at which a source-media time is shown, or null when it was trimmed away. */
export function sourceToTimeline(clip: Pick<Clip, "start" | "end" | "sourceIn" | "sourceOut" | "speed" | "reversed">, sourceSeconds: number): number | null {
  if (sourceSeconds < clip.sourceIn - EPSILON || sourceSeconds > clip.sourceOut + EPSILON) return null;
  const offset = clip.reversed ? clip.sourceOut - sourceSeconds : sourceSeconds - clip.sourceIn;
  const timeline = clip.start + offset / clip.speed;
  return timeline > clip.end + EPSILON ? null : timeline;
}

/** Non-drop-frame timecode HH:MM:SS:FF. Fractional frame rates are rounded for the frame field. */
export function formatTimecode(totalSeconds: number, frameRate: number): string {
  const fps = Math.max(1, Math.round(frameRate));
  const totalFrames = Math.max(0, Math.round(totalSeconds * frameRate));
  const frames = totalFrames % fps;
  const wholeSeconds = Math.floor(totalFrames / fps);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(wholeSeconds / 3600))}:${pad(Math.floor((wholeSeconds % 3600) / 60))}:${pad(wholeSeconds % 60)}:${pad(frames)}`;
}

/** Snaps a time to the nearest frame boundary. */
export function snapToFrame(totalSeconds: number, frameRate: number): number {
  return Math.round(totalSeconds * frameRate) / frameRate;
}
