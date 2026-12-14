// Simple sounds made by arithmetic: no samples, no licence, nothing fetched.
// What comes out is plain and synthetic. It suits interface ticks, whooshes and placeholder
// music, not a realistic door, voice or instrument.

export const SOUND_KINDS = ["beep", "click", "pop", "whoosh", "riser", "impact", "heartbeat", "noise", "rain", "notes"] as const;
export type SoundKind = (typeof SOUND_KINDS)[number];

export interface Note {
  /** MIDI number: 60 is middle C, 69 is A at 440 Hz */
  pitch: number;
  at: number;
  seconds: number;
  /** 0 to 1 */
  loudness?: number;
}

export interface SoundSpec {
  kind: SoundKind;
  seconds: number;
  /** Hz; moves the whole sound up or down */
  pitch?: number;
  instrument?: "soft" | "bright" | "pluck" | "bass" | "bell";
  notes?: Note[];
}

const RATE = 48_000;
const TAU = Math.PI * 2;

/** Always the same numbers for the same seed, so the same request gives the same file. */
function randomiser(seed: number): () => number {
  let state = seed >>> 0 || 1;
  return () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 2 ** 31 - 1;
  };
}

/** A filter that keeps what lies around a pitch; the pitch may move while it runs. */
function bandpass(): (input: number, hz: number, width: number) => number {
  let low = 0;
  let band = 0;
  return (input, hz, width) => {
    const f = 2 * Math.sin((Math.PI * Math.min(hz, RATE / 7)) / RATE);
    low += f * band;
    const high = input - low - width * band;
    band += f * high;
    return band;
  };
}

function tone(instrument: NonNullable<SoundSpec["instrument"]>, phase: number, t: number): number {
  const wave = (harmonics: number[]) => harmonics.reduce((sum, level, i) => sum + level * Math.sin(phase * (i + 1)), 0);
  switch (instrument) {
    case "soft":
      return wave([1, 0.25, 0.08]);
    case "bright":
      return wave([0.8, 0.4, 0.27, 0.2, 0.16, 0.13]);
    case "pluck":
      return wave([1, 0.5, 0.33, 0.25]) * Math.exp(-5 * t);
    case "bass":
      return Math.tanh(1.8 * wave([1, 0.4, 0.15]));
    case "bell":
      return (Math.sin(phase) + 0.6 * Math.sin(phase * 2.76) * Math.exp(-3 * t) + 0.4 * Math.sin(phase * 5.4) * Math.exp(-6 * t)) * Math.exp(-2 * t);
  }
}

export function synthesise(spec: SoundSpec): Buffer {
  const total = Math.round(spec.seconds * RATE);
  const out = new Float64Array(total);
  const random = randomiser(total * 31 + spec.kind.length * 977 + Math.round(spec.pitch ?? 0));
  const base = spec.pitch;
  const filter = bandpass();
  let phase = 0;
  let smooth = 0;

  if (spec.kind === "notes") {
    for (const note of spec.notes ?? []) {
      const hz = 440 * 2 ** ((note.pitch - 69) / 12);
      const start = Math.round(note.at * RATE);
      const length = Math.round(note.seconds * RATE);
      const release = Math.round(0.08 * RATE);
      for (let i = 0; i < length + release && start + i < total; i++) {
        const t = i / RATE;
        const envelope = Math.min(1, t / 0.008) * (i < length ? 1 : 1 - (i - length) / release);
        out[start + i]! += tone(spec.instrument ?? "soft", TAU * hz * t, t) * envelope * (note.loudness ?? 0.7);
      }
    }
  } else {
    for (let i = 0; i < total; i++) {
      const t = i / RATE;
      const at = i / total; // 0 at the start, 1 at the end
      let value = 0;
      switch (spec.kind) {
        case "beep":
          phase += (TAU * (base ?? 1000)) / RATE;
          value = tone(spec.instrument ?? "soft", phase, t);
          break;
        case "click":
          value = (random() * 0.5 + Math.sin(TAU * (base ?? 2200) * t)) * Math.exp(-t * 220);
          break;
        case "pop":
          phase += (TAU * (base ?? 420) * (1 + 1.6 * Math.exp(-t * 60))) / RATE;
          value = Math.sin(phase) * Math.exp(-t * 32);
          break;
        case "whoosh": {
          const swell = Math.sin(Math.PI * at ** 0.8) ** 2;
          value = filter(random(), (base ?? 900) * (0.4 + 2.2 * swell), 0.5) * swell * 1.6;
          break;
        }
        case "riser":
          phase += (TAU * (base ?? 160) * 2 ** (3 * at)) / RATE;
          value = (0.45 * tone("bright", phase, 0) + filter(random(), 400 + 6000 * at * at, 0.4)) * at ** 1.6;
          break;
        case "impact":
          phase += (TAU * (base ?? 48) * (1 + 3 * Math.exp(-t * 28))) / RATE;
          smooth += 0.2 * (random() - smooth);
          value = Math.tanh(2.2 * Math.sin(phase) * Math.exp(-t * 3.2)) + smooth * 1.4 * Math.exp(-t * 14);
          break;
        case "heartbeat": {
          const within = t % 0.95;
          const thump = (from: number, level: number) => (within >= from ? Math.sin(TAU * (base ?? 52) * (within - from)) * Math.exp(-(within - from) * 17) * level : 0);
          value = thump(0, 1) + thump(0.26, 0.7);
          break;
        }
        case "noise":
          value = random() * 0.5;
          break;
        case "rain":
          smooth += 0.35 * (random() - smooth);
          value = smooth * 0.5 + (random() > 0.9992 ? random() : 0) * 0.5;
          break;
      }
      // A few milliseconds at both ends, so a sound never starts or stops with a tick of its own.
      out[i] = value * Math.min(1, (total - i) / (RATE * 0.01), spec.kind === "click" || spec.kind === "pop" || spec.kind === "impact" ? 1 : i / (RATE * 0.005));
    }
  }

  let peak = 0;
  for (const value of out) peak = Math.max(peak, Math.abs(value));
  const gain = peak > 0 ? 0.7 / peak : 0; // about -3 dB
  const wav = Buffer.alloc(44 + total * 2);
  wav.write("RIFF", 0, "latin1");
  wav.writeUInt32LE(36 + total * 2, 4);
  wav.write("WAVEfmt ", 8, "latin1");
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(RATE, 24);
  wav.writeUInt32LE(RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write("data", 36, "latin1");
  wav.writeUInt32LE(total * 2, 40);
  for (let i = 0; i < total; i++) wav.writeInt16LE(Math.round(out[i]! * gain * 32767), 44 + i * 2);
  return wav;
}
