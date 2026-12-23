"""Turns the saxophone in a recording into notes.

Two models from Riley and Dixon, "Reconstructing the Charlie Parker Omnibook using an audio-to-score
automatic transcription pipeline" (arXiv 2405.16687), both MIT: one takes the sax out of the band, the
other writes down its notes. They are downloaded once, to ~/.cache/blue-bridge, and checked.
"""

import contextlib
import hashlib
import os
import urllib.request
from pathlib import Path

import numpy as np
import soxr
import torch
from demucs.hdemucs import HDemucs
from piano_transcription_inference import PianoTranscription, config
from piano_transcription_inference.models import Regress_onset_offset_frame_velocity_CRNN

CACHE = Path(os.environ.get("TRANSCRIBER_CACHE", Path.home() / ".cache" / "blue-bridge"))
HUB = "https://huggingface.co/xavriley"
MODELS = {
    "separate.th": (
        f"{HUB}/demucs_v3_saxophone_separation/resolve/main/filosax_demucs_v3_14.22_SDR.th",
        "4a801bc00f0e21d476edef1d9fa25dbcb088e3bae0a4092e590167ae26dbe360",
    ),
    "notes.pth": (
        f"{HUB}/midi-transcription-models/resolve/main/filosax_25k.pth",
        "448cf2c8ea6d4b77f7435f5b9a496211ea60300c5c17fa9c754da764f75f3a6a",
    ),
}
SEPARATE_RATE = 44100
NOTES_RATE = 16000
CHUNK_SECONDS = 10
SHORTEST = 0.05  # seconds: anything shorter is a click, not a note


def _model_file(name: str) -> Path:
    url, sha = MODELS[name]
    path = CACHE / name
    if not path.exists():
        CACHE.mkdir(parents=True, exist_ok=True)
        print(f"Downloading {name}, once", flush=True)
        part = path.with_suffix(".part")
        urllib.request.urlretrieve(url, part)
        part.rename(path)
    if hashlib.sha256(path.read_bytes()).hexdigest() != sha:
        path.unlink()
        raise RuntimeError(f"{name} isn't the file we expect. Try again to download it afresh.")
    return path


def _load(name: str) -> dict:
    # weights_only: these files are pickles, so allow the few plain types they hold and nothing else
    from _codecs import encode

    allowed = [
        HDemucs,
        encode,
        np.ndarray,
        np.dtype,
        (np._core.multiarray._reconstruct, "numpy.core.multiarray._reconstruct"),
        *(type(np.dtype(t)) for t in ("float32", "float64", "int64")),
    ]
    with torch.serialization.safe_globals(allowed):
        return torch.load(_model_file(name), map_location="cpu", weights_only=True)


class NoteFinder(PianoTranscription):
    """The library's transcriber with the sax weights. Its own set-up only fetches the piano ones."""

    def __init__(self, weights: dict):
        self.segment_samples = CHUNK_SECONDS * NOTES_RATE
        self.frames_per_second = config.frames_per_second
        self.classes_num = config.classes_num
        self.onset_threshold = 0.3
        self.offset_threshod = 0.3  # the library's spelling
        self.frame_threshold = 0.1
        self.pedal_offset_threshold = 0.2
        self.model = Regress_onset_offset_frame_velocity_CRNN(frames_per_second=self.frames_per_second, classes_num=self.classes_num)
        self.model.load_state_dict(weights)
        self.model.eval()


class Transcriber:
    def __init__(self):
        package = _load("separate.th")
        self.separator = package["klass"](*package["args"], **package["kwargs"])
        self.separator.load_state_dict({k: v.float() for k, v in package["state"].items()})
        self.separator.eval()
        self.sax = self.separator.sources.index("Sax")

        self.notes = NoteFinder(_load("notes.pth")["model"])

    def _separate(self, audio: np.ndarray) -> np.ndarray:
        """The sax alone, in overlapping chunks that fade into each other."""
        mix = torch.from_numpy(audio).float()
        mean, std = mix.mean(), mix.std() + 1e-8
        mix = ((mix - mean) / std).expand(2, -1)
        size, total = CHUNK_SECONDS * SEPARATE_RATE, mix.shape[1]
        hop = size * 3 // 4
        fade = torch.minimum(torch.arange(1, size + 1), torch.arange(size, 0, -1)).float()
        out, weight = torch.zeros(total), torch.zeros(total)
        for start in range(0, max(1, total - (size - hop)), hop):
            chunk = mix[:, start : start + size]
            n = chunk.shape[1]
            sax = self.separator(torch.nn.functional.pad(chunk, (0, size - n))[None])[0, self.sax].mean(0)
            out[start : start + n] += sax[:n] * fade[:n]
            weight[start : start + n] += fade[:n]
        return (out / weight * std).numpy()

    def __call__(self, audio: np.ndarray, rate: int) -> list[dict]:
        """Mono audio → notes in order: start and end in seconds, concert MIDI number."""
        audio = audio.astype(np.float32)
        if rate != SEPARATE_RATE:
            audio = soxr.resample(audio, rate, SEPARATE_RATE)
        with torch.inference_mode(), contextlib.redirect_stdout(None):
            sax = soxr.resample(self._separate(audio), SEPARATE_RATE, NOTES_RATE)
            events = self.notes.transcribe(sax, None)["est_note_events"]
        notes = [
            {"start": round(float(e["onset_time"]), 3), "end": round(float(e["offset_time"]), 3), "midi": int(e["midi_note"])}
            for e in events
            if e["offset_time"] - e["onset_time"] >= SHORTEST
        ]
        return sorted(notes, key=lambda n: n["start"])
