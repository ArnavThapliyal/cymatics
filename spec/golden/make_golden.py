"""Write deterministic 22050 Hz mono 16-bit WAV fixtures (stdlib only).

Run: python3 spec/golden/make_golden.py   (expected.json is produced afterwards by the CLI:
     cd cli && uv run python -m cymatics.golden)
"""
import math, struct, wave, pathlib

SR = 22050
HERE = pathlib.Path(__file__).parent


def write(name, samples):
    with wave.open(str(HERE / name), "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s)) * 32000)) for s in samples))


def tone(freqs, secs, amp=0.8):
    n = int(SR * secs)
    return [amp * sum(math.sin(2 * math.pi * f * i / SR) for f in freqs) / len(freqs) for i in range(n)]


# 1. low sine, 2. high sine
write("sine_110.wav", tone([110], 2.0))
write("sine_880.wav", tone([880], 2.0))
# 3. sections: bass / chord / treble / bass (repeat) -> dedup must drop the repeat
write("sections.wav", tone([80, 160], 1.5) + tone([330, 440, 660], 1.5) + tone([3000, 5000], 1.5) + tone([80, 160], 1.5))
# 4. clicks: decaying 1 kHz bursts every 0.5 s over a quiet 200 Hz bed
clicks = []
for i in range(int(SR * 4)):
    t = i / SR; ph = t % 0.5
    clicks.append(0.1 * math.sin(2 * math.pi * 200 * t) + 0.8 * math.exp(-ph * 30) * math.sin(2 * math.pi * (1000 + 500 * int(t / 0.5) % 4 * 250) * t))
write("clicks.wav", clicks)
print("wrote", sorted(p.name for p in HERE.glob("*.wav")))
