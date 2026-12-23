#!/usr/bin/env python3
"""Builds data/tunes/melodies.json: the published melodies the app may show.

Only songs published in the US in 1930 or earlier (public domain there since 1 January 2026), from
OpenEWLD (https://github.com/00sapo/OpenEWLD), a set of lead sheets shared as free of copyright.

  git clone --depth 1 https://github.com/00sapo/OpenEWLD.git /tmp/OpenEWLD
  python3 scripts/import-melodies.py /tmp/OpenEWLD

A later song needs its own check before it is added here. Works published in a given year become
free in the US 95 years later, on 1 January of the year after.

Each bar is a string of notes at concert pitch, "C#5/q." = C sharp, octave 5, dotted quarter:
w h q 8 16 for the length, "." dotted, "t" triplet, "~" tied to the next note, r = rest.
"""
import glob
import json
import os
import re
import sys
import xml.etree.ElementTree as ET
import zipfile

# file: its name in OpenEWLD. key: the sheet's. pickup: the measure before bar 1. bars: the measures of
# one chorus in playing order, repeats written out; 0 = a bar of rest the sheet leaves off the end.
span = lambda a, b: list(range(a, b + 1))
SONGS = {
    "black-and-tan-fantasy": dict(file="Black_and_Tan_Fantasy", year=1927, composer="Duke Ellington, Bubber Miley", key="Bb minor", pickup=1, bars=span(2, 28) + [0]),
    "dinah": dict(file="Dinah", year=1925, composer="Harry Akst", key="G major", bars=span(1, 31) + [0]),
    "embraceable-you": dict(file="Embraceable_You", year=1930, composer="George Gershwin", key="G major", bars=span(1, 30) + [33, 34]),
    "hes-funny-that-way": dict(file="She's_Funny_That_Way", year=1928, composer="Neil Moret", key="Eb major", pickup=1, bars=span(2, 31) + [34, 35]),
    "honeysuckle-rose": dict(file="Honeysuckle_Rose", year=1929, composer="Fats Waller", key="F major", bars=span(1, 8) + span(1, 6) + [9, 10] + span(11, 25) + [0]),
    "i-cant-believe-that-youre-in-love-with-me": dict(file="I_Can't_Believe_That_You're_in_Love_with_Me", year=1926, composer="Jimmy McHugh", key="C major", pickup=0, bars=span(1, 32)),
    # The 32 bars players use: without the two-bar tag of the song sheet
    "i-got-rhythm": dict(file="I_Got_Rhythm", year=1930, composer="George Gershwin", key="Bb major", bars=span(29, 58) + [43, 44]),
    # The first strain twice, as the recordings play it
    "maple-leaf-rag": dict(file="Maple_Leaf_Rag", year=1899, composer="Scott Joplin", key="Eb major", bars=span(1, 16) + span(1, 15) + [17]),
    "mean-to-me": dict(file="Mean_to_Me", year=1929, composer="Fred E. Ahlert", key="F major", pickup=1, bars=span(2, 31) + [34, 35]),
    "oh-lady-be-good": dict(file="Oh,_Lady_Be_Good!", year=1924, composer="George Gershwin", key="G major", bars=span(1, 31) + [34]),
    # The theme: the first of the sheet's three choruses
    "west-end-blues": dict(file="West_End_Blues", year=1928, composer="King Oliver", key="Eb major", pickup=1, bars=span(2, 13)),
}
LENGTH = {"whole": "w", "half": "h", "quarter": "q", "eighth": "8", "16th": "16"}
ACCIDENTAL = {-2: "bb", -1: "b", 0: "", 1: "#", 2: "##"}


def read_bar(measure):
    out = []
    for note in measure.findall("note"):
        kind = note.findtext("type")
        pitch = note.find("pitch")
        if kind is None:  # a whole bar's rest carries no length
            out.append("r/w")
            continue
        name = "r"
        if pitch is not None:
            name = pitch.findtext("step") + ACCIDENTAL[int(float(pitch.findtext("alter") or 0))] + pitch.findtext("octave")
        tied = any(t.get("type") == "start" for t in note.findall("tie"))
        triplet = note.find("time-modification") is not None
        out.append(f"{name}/{LENGTH[kind]}{'.' * len(note.findall('dot'))}{'t' if triplet else ''}{'~' if tied else ''}")
    return " ".join(out)


def chords(measure):
    return [h.find("root").findtext("root-step") + ACCIDENTAL[int(float(h.find("root").findtext("root-alter") or 0))] for h in measure.findall("harmony")]


def main(repo):
    songs = {}
    for tune, s in SONGS.items():
        path = next(p for p in glob.glob(os.path.join(repo, "dataset/*/*/*.mxl")) if os.path.basename(p) == s["file"] + ".mxl")
        with zipfile.ZipFile(path) as z:
            name = next(n for n in z.namelist() if n.endswith(".xml") and "META" not in n)
            root = ET.fromstring(z.read(name))
        measures = {int(m.get("number")): m for m in root.find("part").findall("measure")}
        song = {k: s[k] for k in ("composer", "year", "key")}
        song["time"] = f"{root.findtext('.//beats')}/{root.findtext('.//beat-type')}"
        if "pickup" in s:  # only its notes: the rests before them say nothing
            song["pickup"] = re.sub(r"^(?:r/\S+ )+", "", read_bar(measures[s["pickup"]]))
        song["bars"] = [read_bar(measures[n]) if n else "r/w" for n in s["bars"]]
        # A note tied into a bar that isn't next in playing order would hang
        for i, bar in enumerate(song["bars"]):
            following = song["bars"][i + 1] if i + 1 < len(song["bars"]) else ""
            if bar.endswith("~") and following.split("/")[0] != bar.split(" ")[-1].split("/")[0]:
                song["bars"][i] = bar[:-1]
        songs[tune] = song
    with open("data/tunes/melodies.json", "w") as f:
        json.dump({"attribution": "Melodies from OpenEWLD (Simonetta), https://github.com/00sapo/OpenEWLD, public domain in the US (published 1930 or earlier).", "songs": songs}, f, indent=1, ensure_ascii=False)
        f.write("\n")


if __name__ == "__main__":
    main(sys.argv[1])
