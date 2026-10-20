"""Sound fingerprint of a recital, for "seen before?" on the API.

The same recording sent again, re-encoded, WhatsApp-compressed or trimmed, gives
nearly the same fingerprint; two separate performances of Paani Baawni, even by
the same singer in the same room, do not, because the bits follow the exact
timing of that one recording. (A picture-based match would confuse two takes
of a talking head in front of the same wall.)

Haitsma-Kalker style: every 50 ms, the energy in 33 bands between 300 and
3000 Hz over a 370 ms window; bit m of the 32-bit word is whether the energy
difference between bands m and m+1 rose or fell since the previous frame. The
API lines two fingerprints up and counts differing bits (verifier.similarity.ts).

Runs on the audio the lyrics check already decoded: no extra download, a few
seconds of CPU and a few tens of MB for a 15-minute recital.
"""
import base64

import numpy as np

SR = 16000
HOP = 800             # 50 ms
WIN = 5920            # 370 ms
BANDS = 33
LO_HZ, HI_HZ = 300, 3000
CHUNK = 1000          # frames per FFT batch, bounds memory


def _band_edges():
    freqs = np.fft.rfftfreq(WIN, 1 / SR)
    edges_hz = np.geomspace(LO_HZ, HI_HZ, BANDS + 1)
    return np.searchsorted(freqs, edges_hz)


def fingerprint(audio):
    """uint32 array, one word per 50 ms after the first frame. audio: float32 mono at 16 kHz."""
    audio = np.asarray(audio, dtype=np.float32)
    n = 1 + (len(audio) - WIN) // HOP if len(audio) >= WIN else 0
    if n < 2:
        return np.zeros(0, dtype=np.uint32)
    window = np.hanning(WIN).astype(np.float32)
    edges = _band_edges()
    energies = np.empty((n, BANDS), dtype=np.float64)
    frames = np.lib.stride_tricks.as_strided(
        audio, shape=(n, WIN), strides=(audio.strides[0] * HOP, audio.strides[0]), writeable=False)
    for s in range(0, n, CHUNK):
        spec = np.abs(np.fft.rfft(frames[s:s + CHUNK] * window, axis=1)) ** 2
        energies[s:s + CHUNK] = np.add.reduceat(spec[:, edges[0]:edges[-1]], edges[:-1] - edges[0], axis=1)
    diff = energies[:, :-1] - energies[:, 1:]          # (n, 32)
    bits = (diff[1:] - diff[:-1]) > 0                  # (n-1, 32)
    weights = (1 << np.arange(31, -1, -1, dtype=np.uint64))
    return (bits.astype(np.uint64) @ weights).astype(np.uint32)


def encode(words):
    """Base64 of the little-endian words, as the API expects."""
    return base64.b64encode(np.asarray(words, dtype="<u4").tobytes()).decode("ascii")
