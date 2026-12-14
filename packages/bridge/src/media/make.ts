// Works out the FFmpeg command that makes a new picture, video or sound from an existing file.
//
// Every value here is a checked number or one of a fixed list of words, so nothing the model
// writes can become an FFmpeg option or filter of its own. Only filters found in the LGPL build
// that comes with Vibe Editor are used (no "eq", no "rubberband", no x264).
import { z } from "zod";

const part = z.number().min(0).max(1);

export const RegionSchema = z.object({
  x: part.describe("left edge, 0 to 1 of the picture's width"),
  y: part.describe("top edge, 0 to 1 of the picture's height"),
  width: part,
  height: part,
  shape: z.enum(["rectangle", "ellipse"]).optional().describe("Default rectangle."),
  outside: z.boolean().optional().describe("true: change everything except this area."),
  effect: z.enum(["blur", "pixelate", "negative", "gray", "darken", "brighten", "glass", "cover"]).describe("glass bends and softens the picture like thick glass; cover paints it black."),
  amount: part.optional().describe("How strong, 0 to 1. Default 0.5."),
  softEdge: part.optional().describe("How soft the edge of the area is, 0 to 1. Default 0."),
  from: z.number().nonnegative().optional().describe("Only from this second of the new file"),
  to: z.number().nonnegative().optional().describe("until this one."),
});

export const makeShape = {
  format: z.enum(["mp4", "mov", "webm", "gif", "png", "jpg", "mp3", "wav", "m4a", "flac", "ogg"]).describe("mov is ProRes: large, best for further editing, and keeps transparency. mp4 for sharing. gif, png and jpg have no sound."),
  from: z.number().nonnegative().optional().describe("Start of the part to use, in seconds from the beginning of the source. For a timeline clip, 0 is where the clip begins."),
  to: z.number().positive().optional().describe("End of the part to use, the same way."),
  speed: z.number().min(0.05).max(50).optional().describe("2 is twice as fast, 0.5 half as fast. The sound keeps its pitch."),
  reverse: z.boolean().optional().describe("Plays backwards. Only for a short part."),
  width: z.number().int().min(16).max(7680).optional(),
  height: z.number().int().min(16).max(7680).optional(),
  fit: z.enum(["cover", "contain", "stretch"]).optional().describe("When width and height are given: cover fills and crops (default), contain leaves bars."),
  frameRate: z.number().min(1).max(120).optional(),
  crop: z.object({ x: part, y: part, width: part, height: part }).optional().describe("The part of the picture to keep, as fractions of it."),
  rotate: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
  flip: z.enum(["horizontal", "vertical"]).optional(),
  brightness: z.number().min(-1).max(1).optional(),
  contrast: z.number().min(-1).max(1).optional(),
  saturation: z.number().min(0).max(3).optional().describe("1 is unchanged, 0 is grey."),
  gamma: z.number().min(0.2).max(5).optional().describe("Above 1 lifts the mid-tones."),
  temperature: z.number().min(2000).max(12000).optional().describe("Kelvin: 6500 is unchanged, lower is warmer, higher is cooler."),
  hue: z.number().min(-180).max(180).optional(),
  negative: z.boolean().optional().describe("A true negative of the picture."),
  lookRef: z.string().max(260).optional().describe("A .cube colour look (LUT): an attachment or a file made with file_create."),
  blur: part.optional(),
  sharpen: part.optional(),
  grain: part.optional(),
  vignette: part.optional(),
  steady: z.boolean().optional().describe("Calms a shaky picture. The edges may smear a little."),
  denoise: part.optional().describe("Less picture noise."),
  removeColour: z.object({ colour: z.string().regex(/^#[0-9a-fA-F]{6}$/), tolerance: part.optional(), softness: part.optional() }).optional().describe("Green screen: makes this colour transparent. Needs mov, webm, gif or png."),
  areas: z.array(RegionSchema).max(12).optional().describe("Masks: change only an area of the picture (or everything outside it). Areas stay where they are; they do not follow movement."),
  fadeIn: z.number().min(0).max(60).optional().describe("Seconds, picture and sound."),
  fadeOut: z.number().min(0).max(60).optional(),
  stillSeconds: z.number().min(0.1).max(600).optional().describe("Turns a still picture into a video this long."),
  sound: z
    .object({
      mute: z.boolean().optional(),
      volumeDb: z.number().min(-60).max(30).optional(),
      bassDb: z.number().min(-24).max(24).optional(),
      midDb: z.number().min(-24).max(24).optional(),
      trebleDb: z.number().min(-24).max(24).optional(),
      pitch: z.number().min(-24).max(24).optional().describe("Semitones."),
      room: part.optional().describe("Reverb."),
      echo: part.optional(),
      compress: part.optional().describe("Evens out loud and quiet."),
      reduceNoise: part.optional(),
      keepAboveHz: z.number().min(20).max(20000).optional(),
      keepBelowHz: z.number().min(20).max(20000).optional().describe("3400 with keepAboveHz 300 sounds like a telephone."),
      level: z.boolean().optional().describe("Brings the loudness to the usual level for online video (-14 LUFS)."),
    })
    .optional(),
  addSound: z.object({ ref: z.string().max(260), volumeDb: z.number().min(-60).max(30).optional(), replace: z.boolean().optional().describe("true: instead of the sound that is there.") }).optional().describe("Another sound laid under the result."),
};
export const MakeSchema = z.object(makeShape);
export type MakeSpec = z.infer<typeof MakeSchema>;

export const STILL = new Set(["png", "jpg"]);
export const SOUND_ONLY = new Set(["mp3", "wav", "m4a", "flac", "ogg"]);
const TRANSPARENT = new Set(["mov", "webm", "gif", "png"]);

export interface SourceInfo {
  seconds: number | null;
  width: number | null;
  height: number | null;
  frameRate: number | null;
  hasAudio: boolean;
}

export interface MakeFiles {
  input: string;
  output: string;
  look?: string;
  sound?: string;
}

/** Something about the request that cannot be done, in plain words. */
export class MakeProblem extends Error {}

const n = (value: number) => String(Math.round(value * 1e5) / 1e5);
/** A path inside a filter, where backslash, colon and quote mean something. */
const inFilter = (file: string) => `'${file.replaceAll("\\", "/").replaceAll(":", "\\:").replaceAll("'", "'\\\\\\''")}'`;

/** FFmpeg changes tempo by at most 100 at once, and sounds better in small steps. */
function tempo(speed: number): string[] {
  const steps: string[] = [];
  let rest = speed;
  while (rest > 2) steps.push("atempo=2"), (rest /= 2);
  while (rest < 0.5) steps.push("atempo=0.5"), (rest *= 2);
  return Math.abs(rest - 1) < 1e-6 ? steps : [...steps, `atempo=${n(rest)}`];
}

/** How long reversing may take: every frame of the part is held in memory. */
const REVERSE_BYTES = 2.5e9;

export function makeCommand(spec: MakeSpec, info: SourceInfo, files: MakeFiles): { args: string[]; seconds: number | null } {
  const still = STILL.has(spec.format);
  const soundOnly = SOUND_ONLY.has(spec.format);
  const hasPicture = info.width !== null && info.height !== null;
  const isStill = hasPicture && (info.seconds === null || info.seconds < 0.1);
  if (!soundOnly && !hasPicture) throw new MakeProblem("The source has no picture, so only a sound file can be made from it.");
  if (soundOnly && !info.hasAudio) throw new MakeProblem("The source has no sound.");
  if (isStill && !still && spec.format !== "gif" && !spec.stillSeconds) throw new MakeProblem("The source is a still picture. Give stillSeconds to make a video from it.");
  if (spec.removeColour && !TRANSPARENT.has(spec.format)) throw new MakeProblem("That format cannot hold transparency. Use mov, webm, gif or png.");

  const from = spec.from ?? 0;
  const end = isStill ? (spec.stillSeconds ?? null) : Math.min(spec.to ?? Infinity, info.seconds ?? Infinity);
  if (end !== null && end <= from && !isStill) throw new MakeProblem("The part to use is empty: its end is not after its start, or it lies past the end of the source.");
  const speed = spec.speed ?? 1;
  const length = end === null || !Number.isFinite(end) ? null : isStill ? end : (end - from) / speed;

  // ---- the picture ----
  const v: string[] = [];
  let width = info.width ?? 0;
  let height = info.height ?? 0;
  if (!soundOnly) {
    if (spec.crop) {
      const c = spec.crop;
      if (c.width * width < 2 || c.height * height < 2 || c.x + c.width > 1.0001 || c.y + c.height > 1.0001) throw new MakeProblem("The crop does not lie inside the picture.");
      width = Math.max(2, Math.round(c.width * width));
      height = Math.max(2, Math.round(c.height * height));
      v.push(`crop=${width}:${height}:${Math.round(c.x * info.width!)}:${Math.round(c.y * info.height!)}`);
    }
    if (spec.rotate === 90) v.push("transpose=1");
    if (spec.rotate === 270) v.push("transpose=2");
    if (spec.rotate === 180) v.push("hflip", "vflip");
    if (spec.rotate === 90 || spec.rotate === 270) [width, height] = [height, width];
    if (spec.flip) v.push(spec.flip === "horizontal" ? "hflip" : "vflip");
    const even = (value: number) => (still || spec.format === "gif" ? Math.max(1, Math.round(value)) : Math.max(2, Math.round(value / 2) * 2));
    const w = even(spec.width ?? (spec.height ? (width * spec.height) / height : width));
    const h = even(spec.height ?? (spec.width ? (height * spec.width) / width : height));
    if (w !== width || h !== height) {
      const fit = spec.width && spec.height ? (spec.fit ?? "cover") : "stretch";
      if (fit === "stretch") v.push(`scale=${w}:${h}`);
      else if (fit === "cover") v.push(`scale=${w}:${h}:force_original_aspect_ratio=increase`, `crop=${w}:${h}`);
      else v.push(`scale=${w}:${h}:force_original_aspect_ratio=decrease`, `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2`);
      [width, height] = [w, h];
    }
    v.push("setsar=1");
    if (spec.steady) v.push("deshake=rx=32:ry=32:edge=mirror");
    if (spec.denoise) {
      const a = n(0.02 + spec.denoise * 0.1);
      const b = n(0.04 + spec.denoise * 0.2);
      v.push(`atadenoise=0a=${a}:0b=${b}:1a=${a}:1b=${b}:2a=${a}:2b=${b}`);
    }
    if (spec.reverse && !isStill && !still) {
      const seconds = end! - from;
      const limit = REVERSE_BYTES / (width * height * 1.5 * (info.frameRate ?? 30));
      if (!Number.isFinite(seconds) || seconds > limit) throw new MakeProblem(`Playing backwards needs every frame in memory, and at this size that allows about ${Math.floor(limit)} seconds. Use a shorter part, a smaller picture, or clip.setSpeed on the timeline.`);
      v.push("reverse");
    }
    if (speed !== 1 || spec.reverse) v.push(`setpts=(PTS-STARTPTS)/${n(speed)}`);
    if (spec.frameRate && !still) v.push(`fps=${n(spec.frameRate)}`);
    else if (speed !== 1 && info.frameRate && !still) v.push(`fps=${n(info.frameRate)}`);

    if (spec.removeColour) v.push(`chromakey=0x${spec.removeColour.colour.slice(1)}:${n(0.01 + (spec.removeColour.tolerance ?? 0.3) * 0.45)}:${n((spec.removeColour.softness ?? 0.1) * 0.5)}`);
    if (spec.temperature !== undefined) v.push(`colortemperature=temperature=${n(spec.temperature)}`);
    if (spec.brightness !== undefined || spec.contrast !== undefined || spec.gamma !== undefined) {
      const slope = 1 + (spec.contrast ?? 0) * ((spec.contrast ?? 0) > 0 ? 2 : 0.9);
      const line = `clip(255*pow(clip((val/255-0.5)*${n(slope)}+0.5+${n((spec.brightness ?? 0) * 0.5)},0,1),${n(1 / (spec.gamma ?? 1))}),0,255)`;
      v.push(`lutrgb=r='${line}':g='${line}':b='${line}'`);
    }
    if (spec.saturation !== undefined || spec.hue !== undefined) v.push(`hue=h=${n(spec.hue ?? 0)}:s=${n(spec.saturation ?? 1)}`);
    if (files.look) v.push(`lut3d=file=${inFilter(files.look)}`);
    if (spec.negative) v.push("negate");
    if (spec.blur) v.push(`gblur=sigma=${n((spec.blur * Math.min(width, height)) / 25)}`);
    if (spec.sharpen) v.push(`unsharp=5:5:${n(spec.sharpen * 2)}`);
    if (spec.grain) v.push(`noise=alls=${Math.round(spec.grain * 50)}:allf=t`);
    if (spec.vignette) v.push(`vignette=angle=${n((spec.vignette * Math.PI) / 3.2)}`);
  }

  const graph: string[] = [];
  let picture = "";
  if (!soundOnly) {
    graph.push(`[0:v:0]${v.join(",")}[v0]`);
    picture = "v0";
    (spec.areas ?? []).forEach((area, i) => {
      const x = Math.round(Math.min(area.x, 0.999) * width);
      const y = Math.round(Math.min(area.y, 0.999) * height);
      const w = Math.max(2, Math.min(width - x, Math.round(area.width * width)));
      const h = Math.max(2, Math.min(height - y, Math.round(area.height * height)));
      const amount = area.amount ?? 0.5;
      const small = Math.min(width, height);
      const how = {
        blur: `gblur=sigma=${n((small * amount) / 12 + 0.5)}`,
        pixelate: `pixelize=w=${Math.max(2, Math.round((small * amount) / 14))}:h=${Math.max(2, Math.round((small * amount) / 14))}`,
        negative: "negate",
        gray: `hue=s=${n(1 - amount)}`,
        darken: `lutrgb=r=val*${n(1 - amount)}:g=val*${n(1 - amount)}:b=val*${n(1 - amount)}`,
        brighten: `lutrgb=r='clip(val*${n(1 + amount)},0,255)':g='clip(val*${n(1 + amount)},0,255)':b='clip(val*${n(1 + amount)},0,255)'`,
        // Thick glass: a little softer, a little brighter, and the picture under it bent outwards.
        glass: `lenscorrection=k1=${n(-0.35 * amount)}:k2=${n(-0.2 * amount)}:i=bilinear,gblur=sigma=${n((small * amount) / 120 + 0.3)},lutrgb=r='clip(val*1.06+8,0,255)':g='clip(val*1.06+8,0,255)':b='clip(val*1.06+8,0,255)'`,
        cover: "lutrgb=r=0:g=0:b=0",
      }[area.effect];
      // The mask is one drawn picture: white where the change applies.
      const inside = area.shape === "ellipse" ? `lte(pow((X-${x + w / 2})/${n(w / 2)},2)+pow((Y-${y + h / 2})/${n(h / 2)},2),1)` : `between(X,${x},${x + w - 1})*between(Y,${y},${y + h - 1})`;
      const white = area.outside ? `255*(1-${inside})` : `255*${inside}`;
      const soft = area.softEdge ? `,gblur=sigma=${n((Math.min(w, h) * area.softEdge) / 6)}` : "";
      graph.push(`[${picture}]split[k${i}][c${i}]`, `[c${i}]${how}[e${i}]`);
      graph.push(`color=black:s=${width}x${height}:r=1:d=1,format=gray,geq=lum='${white}'${soft},loop=loop=-1:size=1[m${i}]`);
      graph.push(`[e${i}]format=yuva444p[ea${i}]`, `[ea${i}][m${i}]alphamerge=shortest=1[p${i}]`);
      const when = area.from !== undefined || area.to !== undefined ? `:enable='between(t,${n(area.from ?? 0)},${n(area.to ?? 1e6)})'` : "";
      graph.push(`[k${i}][p${i}]overlay=0:0:format=auto${when}[v${i + 1}]`);
      picture = `v${i + 1}`;
    });
    const last: string[] = [];
    if (!still && spec.fadeIn) last.push(`fade=t=in:st=0:d=${n(spec.fadeIn)}`);
    if (!still && spec.fadeOut && length !== null) last.push(`fade=t=out:st=${n(Math.max(0, length - spec.fadeOut))}:d=${n(spec.fadeOut)}`);
    if (spec.format === "gif") last.push(`fps=${n(Math.min(spec.frameRate ?? 15, 30))}`, "split[g1][g2];[g1]palettegen[pal];[g2][pal]paletteuse");
    else if (spec.format === "mp4") last.push("format=yuv420p");
    if (last.length > 0) {
      graph.push(`[${picture}]${last.join(",")}[vout]`);
      picture = "vout";
    }
  }

  // ---- the sound ----
  const s = spec.sound ?? {};
  let sound = "";
  if (!still && spec.format !== "gif") {
    const keep = info.hasAudio && !s.mute && !spec.addSound?.replace && !isStill;
    if (keep) {
      const a: string[] = ["aresample=48000"];
      if (spec.reverse) a.push("areverse");
      a.push(...tempo(speed));
      if (s.pitch) a.push(`asetrate=${Math.round(48000 * 2 ** (s.pitch / 12))}`, "aresample=48000", ...tempo(2 ** (-s.pitch / 12)));
      if (s.keepAboveHz) a.push(`highpass=f=${n(s.keepAboveHz)}`);
      if (s.keepBelowHz) a.push(`lowpass=f=${n(s.keepBelowHz)}`);
      if (s.reduceNoise) a.push(`afftdn=nr=${n(5 + s.reduceNoise * 25)}:nf=-40`);
      if (s.bassDb) a.push(`bass=g=${n(s.bassDb)}`);
      if (s.midDb) a.push(`equalizer=f=1200:t=o:w=2:g=${n(s.midDb)}`);
      if (s.trebleDb) a.push(`treble=g=${n(s.trebleDb)}`);
      if (s.compress) a.push(`acompressor=threshold=${n(10 ** (-(10 + 25 * s.compress) / 20))}:ratio=${n(2 + 6 * s.compress)}:attack=10:release=200:makeup=${n(1 + 2 * s.compress)}`);
      if (s.echo) a.push(`aecho=0.8:0.85:${n(250 + 250 * s.echo)}:${n(0.15 + 0.5 * s.echo)}`);
      if (s.room) a.push(`aecho=0.8:0.9:${[29, 37, 53, 71, 97, 131].join("|")}:${[0.5, 0.44, 0.38, 0.3, 0.24, 0.18].map((level) => n(level * (0.3 + s.room!))).join("|")}`);
      if (s.volumeDb) a.push(`volume=${n(s.volumeDb)}dB`);
      graph.push(`[0:a:0]${a.join(",")}[a0]`);
      sound = "a0";
    }
    if (files.sound) {
      graph.push(`[1:a:0]aresample=48000,volume=${n(spec.addSound?.volumeDb ?? 0)}dB${length !== null ? `,apad,atrim=duration=${n(length)}` : ""}[b0]`);
      if (sound) {
        graph.push(`[a0][b0]amix=inputs=2:duration=first:normalize=0[a1]`);
        sound = "a1";
      } else sound = "b0";
    }
    if (sound) {
      const last: string[] = [];
      if (s.level) last.push("loudnorm=I=-14:TP=-1.5:LRA=11", "aresample=48000");
      if (spec.fadeIn) last.push(`afade=t=in:st=0:d=${n(spec.fadeIn)}`);
      if (spec.fadeOut && length !== null) last.push(`afade=t=out:st=${n(Math.max(0, length - spec.fadeOut))}:d=${n(spec.fadeOut)}`);
      last.push("alimiter=limit=0.95:level=disabled");
      graph.push(`[${sound}]${last.join(",")}[aout]`);
      sound = "aout";
    }
  }

  const codec: Record<MakeSpec["format"], string[]> = {
    mp4: ["-c:v", "libopenh264", "-b:v", `${Math.max(2, Math.round((width * height * Math.min(60, spec.frameRate ?? info.frameRate ?? 30) * 0.16) / 1e6))}M`, "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart"],
    mov: ["-c:v", "prores_ks", "-profile:v", spec.removeColour ? "4444" : "hq", "-pix_fmt", spec.removeColour ? "yuva444p10le" : "yuv422p10le", "-c:a", "pcm_s16le"],
    webm: ["-c:v", "libvpx-vp9", "-crf", "30", "-b:v", "0", "-row-mt", "1", "-cpu-used", "4", ...(spec.removeColour ? ["-pix_fmt", "yuva420p", "-auto-alt-ref", "0"] : ["-pix_fmt", "yuv420p"]), "-c:a", "libopus", "-b:a", "160k"],
    gif: ["-loop", "0"],
    png: ["-frames:v", "1", "-c:v", "png", "-update", "1"],
    jpg: ["-frames:v", "1", "-c:v", "mjpeg", "-q:v", "2", "-pix_fmt", "yuvj420p", "-update", "1"],
    mp3: ["-c:a", "libmp3lame", "-q:a", "2"],
    wav: ["-c:a", "pcm_s16le"],
    m4a: ["-c:a", "aac", "-b:a", "192k"],
    flac: ["-c:a", "flac"],
    ogg: ["-c:a", "libvorbis", "-q:a", "6"],
  };
  const container: Record<MakeSpec["format"], string> = { mp4: "mp4", mov: "mov", webm: "webm", gif: "gif", png: "image2", jpg: "image2", mp3: "mp3", wav: "wav", m4a: "ipod", flac: "flac", ogg: "ogg" };
  const window = isStill ? (spec.stillSeconds && !still ? ["-loop", "1", "-framerate", n(spec.frameRate ?? 30), "-t", n(spec.stillSeconds)] : []) : [...(from > 0 ? ["-ss", n(from)] : []), ...(end !== null && Number.isFinite(end) ? ["-t", n(end - from)] : [])];
  return {
    seconds: still ? null : length,
    args: [
      ...window,
      "-i", files.input,
      ...(files.sound ? ["-protocol_whitelist", "file", "-i", files.sound] : []),
      "-filter_complex", graph.join(";"),
      ...(picture ? ["-map", `[${picture}]`] : []),
      ...(sound ? ["-map", `[${sound}]`] : []),
      ...codec[spec.format],
      ...(length !== null && !still ? ["-t", n(length)] : []),
      "-map_metadata", "-1",
      "-f", container[spec.format],
      files.output,
    ],
  };
}
