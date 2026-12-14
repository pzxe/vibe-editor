"""Vibe Editor speech worker: turns one audio file into text with a time for every word.

Started by the bridge, one process per job. It reads nothing but the WAV file it is given
(16 kHz, mono, 16-bit, prepared by the bridge with FFmpeg) and
talks only through standard output, one JSON object per line:

    {"event": "start", "model": "small", "device": "cuda"}
    {"event": "segment", "start": 0.0, "end": 2.4, "text": "...", "words": [{"start": 0.0, "end": 0.3, "word": "This"}]}
    {"event": "progress", "seconds": 2.4}
    {"event": "done", "language": "en", "languageProbability": 0.99, "duration": 11.2}
    {"event": "error", "message": "..."}

With --voice it only finds where somebody speaks, without working out the words, and answers with

    {"event": "voice", "start": 0.4, "end": 2.1}
    {"event": "done", "duration": 11.2}

Times are seconds from the start of the file. Speech recognition is done on this computer by
faster-whisper; nothing is uploaded. The first use of a model downloads it from Hugging Face.
"""
import argparse
import json
import sys


def emit(**event):
    sys.stdout.write(json.dumps(event, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def expose_gpu_libraries():
    """On Windows the NVIDIA libraries installed with pip (nvidia-cublas-cu12, nvidia-cudnn-cu12)
    sit in site-packages where the system does not look. Point it at them. Harmless when absent."""
    import os
    import site

    if os.name != "nt":
        return
    roots = list(site.getsitepackages()) + [site.getusersitepackages()]
    for root in roots:
        base = os.path.join(root, "nvidia")
        if not os.path.isdir(base):
            continue
        for package in os.listdir(base):
            folder = os.path.join(base, package, "bin")
            if os.path.isdir(folder):
                os.add_dll_directory(folder)
                os.environ["PATH"] = folder + os.pathsep + os.environ.get("PATH", "")


def load(name, device):
    expose_gpu_libraries()
    from faster_whisper import WhisperModel

    attempts = [("cuda", "float16"), ("cpu", "int8")] if device == "auto" else [(device, "float16" if device == "cuda" else "int8")]
    last = None
    for kind, compute in attempts:
        try:
            return WhisperModel(name, device=kind, compute_type=compute), kind
        except Exception as error:  # no GPU, or its libraries are missing: fall back to the processor
            last = error
    raise last


def read_wav(path):
    """The bridge hands over plain 16 kHz mono 16-bit WAV (made with FFmpeg), so no media library is needed here."""
    import wave

    import numpy as np

    with wave.open(path, "rb") as wav:
        if wav.getframerate() != 16000 or wav.getnchannels() != 1 or wav.getsampwidth() != 2:
            raise ValueError("expected 16 kHz mono 16-bit WAV")
        return np.frombuffer(wav.readframes(wav.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0


def transcribe(model, args):
    segments, info = model.transcribe(
        read_wav(args.input),
        language=None if args.language == "auto" else args.language,
        word_timestamps=True,
        vad_filter=True,
        beam_size=5,
        condition_on_previous_text=False,
    )
    count = 0
    for segment in segments:
        words = [{"start": round(w.start, 3), "end": round(w.end, 3), "word": w.word.strip()} for w in (segment.words or []) if w.word.strip()]
        emit(event="segment", start=round(segment.start, 3), end=round(segment.end, 3), text=segment.text.strip(), words=words)
        emit(event="progress", seconds=round(segment.end, 3))
        count += 1
    return info, count


def find_voice(args):
    """Speech, as opposed to silence, music or noise. Uses the small Silero model that comes with faster-whisper."""
    from faster_whisper.vad import VadOptions, get_speech_timestamps

    sound = read_wav(args.input)
    for stretch in get_speech_timestamps(sound, VadOptions(min_silence_duration_ms=200, speech_pad_ms=50)):
        emit(event="voice", start=round(stretch["start"] / 16000, 3), end=round(stretch["end"] / 16000, 3))
    emit(event="done", duration=round(len(sound) / 16000, 3))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True)
    parser.add_argument("--model", default="small")
    parser.add_argument("--language", default="auto")
    parser.add_argument("--device", default="auto", choices=["auto", "cuda", "cpu"])
    parser.add_argument("--check", action="store_true", help="only report whether speech recognition can run")
    parser.add_argument("--voice", action="store_true", help="only find where somebody speaks")
    args = parser.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")

    try:
        import faster_whisper
    except Exception:
        emit(event="error", message="faster-whisper is not installed for this Python.")
        return 2
    if args.check:
        emit(event="ready", version=faster_whisper.__version__)
        return 0

    try:
        if args.voice:
            find_voice(args)
            return 0
        model, device = load(args.model, args.device)
        emit(event="start", model=args.model, device=device)
        try:
            info, _ = transcribe(model, args)
        except Exception as gpu_error:
            # A GPU that loads the model can still fail on the first real work (missing cuDNN, for one).
            if device != "cuda" or args.device == "cuda":
                raise
            model, device = load(args.model, "cpu")
            emit(event="start", model=args.model, device=device, retried=True, reason=f"{type(gpu_error).__name__}: {gpu_error}"[:300])
            info, _ = transcribe(model, args)
        emit(event="done", language=info.language, languageProbability=round(float(info.language_probability), 3), duration=round(float(info.duration), 3))
        return 0
    except Exception as error:
        emit(event="error", message=f"{type(error).__name__}: {error}"[:500])
        return 1


if __name__ == "__main__":
    sys.exit(main())
