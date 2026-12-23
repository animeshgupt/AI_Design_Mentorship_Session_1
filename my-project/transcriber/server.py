"""The transcriber, for the app to call. Only this computer can reach it.

    POST /  a mono 16-bit WAV  →  {"notes": [{"start", "end", "midi"}, …]}
    GET  /  → {"ok": true}

Nothing is kept: the audio stays in memory and goes when the answer is sent.
"""

import io
import json
import os
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import numpy as np

from transcribe import Transcriber

PORT = int(os.environ.get("TRANSCRIBER_PORT", 8765))
MAX_BYTES = 40_000_000
transcriber = Transcriber()
one_at_a_time = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    def _send(self, status: int, body: dict):
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        self._send(200, {"ok": True})

    def do_POST(self):
        size = int(self.headers.get("Content-Length") or 0)
        if not 0 < size <= MAX_BYTES:
            return self._send(413, {"error": "That passage is too long"})
        try:
            with wave.open(io.BytesIO(self.rfile.read(size))) as f:
                if f.getnchannels() != 1 or f.getsampwidth() != 2:
                    raise ValueError("not mono 16-bit")
                rate, frames = f.getframerate(), f.readframes(f.getnframes())
        except (wave.Error, EOFError, ValueError):
            return self._send(400, {"error": "Send a mono 16-bit WAV"})
        try:
            with one_at_a_time:
                notes = transcriber(np.frombuffer(frames, "<i2") / 32768, rate)
        except Exception as e:  # the app shows that it failed; the reason is for this window
            print("Failed:", repr(e), flush=True)
            return self._send(500, {"error": "The transcriber couldn't read that recording"})
        self._send(200, {"notes": notes})


if __name__ == "__main__":
    print(f"Transcriber ready on http://127.0.0.1:{PORT}", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
