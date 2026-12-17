"""Makes sound.wav. Every sound is generated here, so there is no music licence to worry about."""
import wave, numpy as np
R, LEN = 48000, 41.5
L = np.zeros((int(R * LEN), 2)); rng = np.random.default_rng(4)
def put(t, s, g=1.0, pan=0.0):
    i = int(t * R); s = s[: len(L) - i]; L[i:i + len(s), 0] += s * g * (1 - max(0, pan)); L[i:i + len(s), 1] += s * g * (1 + min(0, pan))
def T(d): return np.arange(int(R * d)) / R
def kick(): t = T(.32); return np.sin(2 * np.pi * (48 * t + 9 * (1 - np.exp(-t * 28)))) * np.exp(-t * 11)
def noise(d, lo, hi):
    f = np.fft.rfft(rng.standard_normal(int(R * d))); q = np.fft.rfftfreq(int(R * d), 1 / R); f[(q < lo) | (q > hi)] = 0; s = np.fft.irfft(f, int(R * d)); return s / np.abs(s).max()
def clack(): return noise(.05, 900, 5000) * np.exp(-T(.05) * 85)
def clap(): return noise(.18, 700, 7000) * np.exp(-T(.18) * 24)
def hz(n): return 440 * 2 ** ((n - 69) / 12)
def bass(n, d): t = T(d); s = sum(np.sin(2 * np.pi * hz(n) * k * t) / k ** 1.6 for k in range(1, 7)); return s * np.exp(-t * 5) * np.minimum(1, t * 300)
def bell(n, d=1.6): t = T(d); return sum(a * np.sin(2 * np.pi * hz(n) * k * t) * np.exp(-t * r) for k, a, r in [(1, 1, 3), (2.01, .35, 5), (3.02, .15, 8)]) * np.minimum(1, t * 400)
def pluck(n): t = T(.3); return (np.sin(2 * np.pi * hz(n) * t) + .3 * np.sin(4 * np.pi * hz(n) * t)) * np.exp(-t * 14)
def beat(a, b, notes, full=True):
    n = 0
    for t in np.arange(a, b - .01, .25):
        if n % 4 == 0: put(t, kick(), .75)
        if full and n % 4 == 2: put(t, clap(), .2)
        # The two-knock rhythm of wheels over rail joints.
        put(t, clack(), .38, -.3); put(t + .09, clack(), .24, .3)
        if n % 4 != 3: put(t, bass(notes[(n // 8) % len(notes)], .24), .2)
        n += 1
for t, n in [(0, 79), (.25, 76), (.5, 72)]: put(t, bell(n), .22)                     # platform chime
for i in range(12): put(1 + i * .06, pluck(72 + [0, 2, 4, 7, 9][i % 5] + 12 * (i // 5 % 2)), .14, i / 6 - 1)
beat(.5, 6.5, [36, 36, 41, 43])
t = T(1.0); put(6.8, np.sin(2 * np.pi * np.cumsum(2300 - 900 * t) / R) * (t * (1 - t)) ** 1.5 * .5 + noise(1.0, 1800, 4200) * t * (1 - t) * .5, .22)   # brakes
for i in range(10): put(7.8 + i * .1, pluck(76 - i * 2), .3, i / 5 - 1); put(7.8 + i * .1, clack(), .3)
for q, n in (9.3, 31), (12.5, 29), (16.2, 27): put(q, kick(), 1.1); put(q, clap(), .3); put(q, bass(n, 1.6), .5)
for x in np.arange(9.8, 19.2, .5): put(x, clack(), .25, -.3); put(x + .09, clack(), .14, .3)
# Half a second of silence, then the twist.
put(20.15, kick(), 1); put(20.15, bass(24, 2.0), .8); put(21.2, kick(), 1.1); put(21.2, bell(60, 2.0), .22)
beat(22.35, 34.35, [36, 41, 33, 43])
for i, x in enumerate(np.arange(22.35, 34.3, .5)): put(x, pluck([72, 76, 79, 84, 79, 76, 77, 81][i % 8]), .13, .3 * (-1) ** i)
for x in np.arange(28.2, 30.6, .075): put(x, clack(), .14)
beat(34.6, 39.9, [36, 41])
for t, n in [(37.6, 72), (37.85, 76), (38.1, 79), (40.1, 84), (40.1, 72), (40.1, 76), (40.1, 67)]: put(t, bell(n, 1.4), .2)
put(40.1, kick(), .9)
# Lay the voice on top, and turn the music down while someone is speaking.
with wave.open(__file__.replace("sound.py", "voice/voice.wav")) as w: v = np.frombuffer(w.readframes(w.getnframes()), "<i2") / 32768
v = np.interp(np.arange(len(L)) / R, np.arange(len(v)) / 24000, v)
n = int(.02 * R); level = np.convolve(np.abs(v), np.ones(n) / n, "same") > .004
talk = np.zeros(len(level)); g = 0.0
for k in range(0, len(talk), 48): on = level[k:k + 48].any() or level[k:k + 9600].any() and g > .5; g += ((1.0 if on else 0.0) - g) * (.06 if on else .006); talk[k:k + 48] = g
L = np.tanh(L * 1.1); L *= .62 / np.abs(L).max(); L *= (1 - .68 * talk)[:, None]
L = L + (np.tanh(v * 3.2) * .62)[:, None]; L = np.tanh(L * 1.15); L *= .84 / np.abs(L).max()
fade = np.ones(len(L)); m = int(.8 * R); fade[-m:] = np.linspace(1, 0, m); L *= fade[:, None]
with wave.open(__file__.replace("sound.py", "sound.wav"), "wb") as w: w.setnchannels(2); w.setsampwidth(2); w.setframerate(R); w.writeframes((L * 32767).astype("<i2").tobytes())
