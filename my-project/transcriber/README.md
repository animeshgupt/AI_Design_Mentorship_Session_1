# Transcriber

Writes down the sax melody from a recording you own, for "Write out the melody" on a tune's sheet music.
It runs on your own computer, next to the app. Nothing is uploaded or kept.

```
cd transcriber
python3 -m venv .venv
.venv/bin/pip install -r requirements.txt
.venv/bin/python server.py
```

The first start downloads the two models (about 175 MB). Then tell the app where it is, in `.env.local`:

```
TRANSCRIBER_URL=http://127.0.0.1:8765
```

Without that line the app hides the button.
