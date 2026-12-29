#!/usr/bin/env python3
"""Generate TableTurn receipt sounds (printer whir / tear rip / success ding).

Writes base64 text assets to assets/sounds/*.wav.b64 — the app decodes them
at runtime (lib/sounds.dart). Base64 text keeps the assets pushable through
the UTF-8 snapshot pipeline; raw .wav binaries are not. Run with --wav to
also write plain .wav files for listening/preview.
"""
import base64, math, random, struct, sys
from pathlib import Path

SR = 22050
OUT = Path(__file__).resolve().parent.parent / "assets" / "sounds"
random.seed(444)  # deterministic output

def wav_bytes(samples):
    pcm = b"".join(struct.pack("<h", max(-32767, min(32767, int(s * 32767)))) for s in samples)
    header = struct.pack(
        "<4sI4s4sIHHIIHH4sI", b"RIFF", 36 + len(pcm), b"WAVE", b"fmt ",
        16, 1, 1, SR, SR * 2, 2, 16, b"data", len(pcm))
    return header + pcm

def printer():
    """Thermal printer feeding paper: stepper pulses + motor buzz, ~1.1s."""
    n = int(SR * 1.1); out = []; lp = 0.0
    for i in range(n):
        t = i / SR
        env = min(1.0, t / 0.08) * min(1.0, (1.1 - t) / 0.15)
        pulse = 0.55 + 0.45 * math.sin(2 * math.pi * 9 * t) ** 3  # stepper chug
        noise = random.uniform(-1, 1)
        lp += 0.18 * (noise - lp)  # one-pole lowpass -> muffled whir
        buzz = 0.25 * math.sin(2 * math.pi * 170 * t) + 0.12 * math.sin(2 * math.pi * 340 * t)
        out.append(env * pulse * (0.75 * lp + buzz) * 0.8)
    return out

def tear():
    """Paper tear rip: crackly highpassed noise, fast decay, ~0.45s."""
    n = int(SR * 0.45); out = []; prev = 0.0
    for i in range(n):
        t = i / SR
        env = math.exp(-t * 9) * min(1.0, t / 0.012)
        noise = random.uniform(-1, 1)
        hp = noise - prev; prev = noise  # crude highpass -> papery
        crackle = 1.6 if random.random() < 0.06 else 0.75
        out.append(env * hp * crackle * 0.55)
    return out

def ding():
    """Success ding: two sine partials with exponential decay, ~0.7s."""
    n = int(SR * 0.7); out = []
    for i in range(n):
        t = i / SR
        env = math.exp(-t * 7)
        out.append(env * (0.6 * math.sin(2 * math.pi * 1568 * t)
                          + 0.3 * math.sin(2 * math.pi * 2093 * t)
                          + 0.15 * math.sin(2 * math.pi * 3136 * t)))
    return out

for name, fn in [("printer", printer), ("tear", tear), ("ding", ding)]:
    data = wav_bytes(fn())
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / f"{name}.wav.b64").write_text(base64.encodebytes(data).decode())
    if "--wav" in sys.argv:
        (OUT / f"{name}.wav").write_bytes(data)
    print(name, len(data), "bytes wav ->", len(base64.b64encode(data)), "chars b64")
