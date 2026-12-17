"""Records every line of the trailer, places it at its cue, and prints when each word is spoken."""
import json, sys
from voice import *
NAME = "[Charcha](/ʧˈʌɹʧɑ/)"
CUES = [(.25, "am_michael", "Twelve people tried to sign up for this app."), (3.0, "am_michael", "Phone number? Fine."), (4.5, "am_michael", "Code? Fine."), (5.9, "am_michael", "Then came the I.D. check."), (7.8, "am_michael", "Ten of them quit."),
 (9.45, "hm_omega", "That feels like a loan app, not a payment app."), (12.65, "hf_beta", "I don't have a monthly income. What do I write there, zero?"), (16.35, "hm_psi", "I only have a few minutes before my passenger comes."),
 (20.2, "am_michael", "None of these people are real."), (22.4, "am_michael", "AI invented every one of them: a job, a past, and worries of their own."), (27.75, "am_michael", "Describe who you want to hear from."), (31.4, "am_michael", f"{NAME} shows you where they quit, and why."),
 (34.85, "am_michael", "See where people get off, before you launch."), (38.1, "am_michael", f"{NAME}. Free and open source.")]
LEN = 41.5
from faster_whisper import WhisperModel
ear = WhisperModel("base.en", device="cpu", compute_type="int8"); out = np.zeros(int(R * LEN)); last = 0
for at, who, text in CUES:
    s = say(text, who); i = int(at * R); out[i:i + len(s)] += s; end = at + len(s) / R
    sf.write("/tmp/charcha-line.wav", s, R); words = [w for x in ear.transcribe("/tmp/charcha-line.wav", word_timestamps=True)[0] for w in x.words]
    print(f"{at:5.2f}-{end:5.2f}", "OVERLAP" if at < last else "", " ".join(f"{w.word.strip()}@{at + w.start:.2f}" for w in words)); last = end
os.remove("/tmp/charcha-line.wav"); sf.write(f"{HERE}/voice/voice.wav", out, R)
