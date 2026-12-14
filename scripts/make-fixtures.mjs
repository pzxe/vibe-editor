// Generates small test media for the Phase 0 spikes into tests/fixtures/media (git-ignored).
// Requires ffmpeg on PATH. The speech clip uses the built-in Windows speech synthesiser.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = path.join(root, "tests", "fixtures", "media");
fs.mkdirSync(out, { recursive: true });

const ff = (args) => execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...args], { stdio: "inherit" });
const enc = ["-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "veryfast", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart"];

// A: 20 s, 1080p30, moving test pattern with a visible frame counter, 440 Hz tone
ff(["-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=30:duration=20", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=20", ...enc, path.join(out, "fixture_a.mp4")]);

// B: 10 s, 1080p30, colour bars, 880 Hz tone
ff(["-f", "lavfi", "-i", "smptehdbars=size=1920x1080:rate=30:duration=10", "-f", "lavfi", "-i", "sine=frequency=880:sample_rate=48000:duration=10", ...enc, path.join(out, "fixture_b.mp4")]);

// Speech: synthesised sentence for the transcript spike
const wav = path.join(out, "fixture_speech.wav");
const text = "This is a test recording for Vibe Editor. I need to plant seventy carrots. First I will plant ten, then twenty more, and after that the last forty.";
const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.Rate = -1; $s.SetOutputToWaveFile('${wav.replace(/'/g, "''")}'); $s.Speak('${text}'); $s.Dispose()`;
execFileSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "inherit" });
ff(["-f", "lavfi", "-i", "color=c=0x202830:size=1920x1080:rate=30", "-i", wav, "-shortest", ...enc, "-ar", "48000", path.join(out, "fixture_speech.mp4")]);

for (const f of fs.readdirSync(out)) console.log(f, fs.statSync(path.join(out, f)).size);
