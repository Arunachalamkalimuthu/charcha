"""Makes voice samples with Kokoro, then has a speech recogniser check the words are clear."""
import os, sys
os.environ["HF_HOME"] = os.path.join(os.path.dirname(os.path.abspath(__file__)), ".models")
import numpy as np, soundfile as sf
from kokoro import KPipeline
HERE = os.path.dirname(os.path.abspath(__file__)); R = 24000
pipes = {c: KPipeline(lang_code=c, repo_id="hexgrad/Kokoro-82M") for c in "ab"}
def say(text, voice, speed=1.0):
    lang = "b" if voice[0] in "bh" else "a"   # Hindi voices sound closest to Indian English with British sounds.
    s = np.concatenate([r.audio.numpy() for r in pipes[lang](text, voice=voice, speed=speed)])
    loud = np.where(np.abs(s) > .01)[0]; s = s[max(0, loud[0] - 600):loud[-1] + 2400]
    return s * (.09 / np.sqrt(np.mean(s[np.abs(s) > .01] ** 2)))
LINES = [("n", "Twelve people tried to sign up for this app.", .35), ("n", "Phone number? Fine. Code? Fine.", .3), ("n", "Then came the I.D. check. Ten of them quit.", .5),
 ("hm_omega", "That feels like a loan app, not a payment app.", .35), ("hf_beta", "I don't have a monthly income. What do I write there, zero?", .35), ("hm_psi", "I only have a few minutes before my passenger comes.", .9),
 ("n", "None of these people are real.", .7), ("n", "AI invented every one of them: a job, a past, and worries of their own.", .4), ("n", "Describe who you want to hear from. Char-cha shows you where they quit, and why.", .5), ("n", "See where people get off, before you launch. Char-cha. Free and open source.", .3)]
if __name__ == "__main__":
    from faster_whisper import WhisperModel
    ear = WhisperModel("base.en", device="cpu", compute_type="int8")
    for name, voice, speed in [("A-american-man", "am_michael", 1.0), ("B-american-woman", "af_heart", 1.0), ("C-british-man", "bm_george", 1.0), ("D-indian-man", "hm_psi", 1.0), ("E-indian-woman", "hf_alpha", 1.0)]:
        parts = []
        for who, text, gap in LINES:
            v = voice if who == "n" else ("hm_omega" if who == voice else who); s = say(text, v, speed); parts += [s, np.zeros(int(R * gap))]
            if name[0] in "AD" or who == "n": print(name[0], f"{len(s) / R:4.1f}s", v, "|", text)
        path = f"{HERE}/voice/samples/{name}.wav"; sf.write(path, np.concatenate(parts), R)
        print("  HEARD:", "".join(x.text for x in ear.transcribe(path, beam_size=5)[0]).strip())
        os.system(f"ffmpeg -y -loglevel error -i {path} -b:a 160k {path[:-4]}.mp3 && rm {path}")
