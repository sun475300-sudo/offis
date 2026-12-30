#!/usr/bin/env python3
"""Audit v2 project and receipt files against a completed local export and its approved inputs."""

import argparse
import hashlib
import json
from pathlib import Path
import runpy

verifier = runpy.run_path(str(Path(__file__).with_name("verify-video.py")))
check = verifier["check"]
SCENES = ("sc2", "atc", "lab", "sky", "drone", "offis")
ROLES = {"pm", "research", "writer", "designer", "editor", "qa"}
MODES = {"actual", "mock", "manual"}
PHASES = {"edit", "attach", "approve", "confirm", "start", "finish", "cancel", "fail"}


def read_file(path, limit):
    check(not path.is_symlink() and path.is_file() and path.stat().st_size <= limit, "Invalid JSON file")
    return json.loads(path.read_text(encoding="utf8"), object_pairs_hook=verifier["unique_object"])


def validate(folder, materials):
    profile, durations = verifier["read_log"](folder)
    log = read_file(folder / "record.json", 65536)
    board = read_file(folder / "storyboard.json", 8192)
    check(set(board) == {"format","id","revision","wide","shots","bindings"}
          and board["format"] == "offis-storyboard-v2", "Unknown project format")
    check(isinstance(board["wide"],bool), "Invalid profile")
    check(type(board["revision"]) is int and board["revision"] >= 1, "Invalid revision")
    check(tuple(s["id"] for s in board["shots"]) == SCENES, "Incorrect order")
    if not log["test"]:
        check((profile == verifier["V2"]) == board["wide"], "Wrong output profile")
        check(durations[:6] == [s["seconds"] for s in board["shots"]], "Incorrect timing")
    labels = ["mock"] * 5
    seen = set()
    for b in board["bindings"]:
        check(set(b) == {"index","kind","start","digest"}, "Unexpected file details")
        i = b["index"]
        check(type(i) is int and i in range(5) and i not in seen, "Invalid source index")
        check(i in materials and not materials[i].is_symlink(), "Missing input")
        with materials[i].open("rb") as f:
            check(hashlib.file_digest(f,"sha256").hexdigest() == b["digest"], "Wrong source bytes")
        seen.add(i)
        labels[i] = b["kind"]
    check(set(materials) == seen and labels == log["sources"][:5], "File/source labels inconsistent")
    events = read_file(folder / "activity.json", 1024*1024)
    check(type(events) is list and events, "Missing role receipts")
    expected = [*SCENES]
    if profile == verifier["V2"]:
        expected.extend(["opening","ending"])
    expected.append("master")
    previous = -1
    completed = []
    for e in events:
        check(set(e) == {"role","sceneId","phase","relativeMs","mode","version"}, "Unexpected role receipt field")
        check(e["sceneId"] in (*SCENES,"opening","ending","master") and e["role"] in ROLES
              and e["phase"] in PHASES and e["mode"] in MODES, "Unknown receipt value")
        check(type(e["relativeMs"]) is int and e["relativeMs"] >= max(0, previous), "Decreasing event time")
        check(type(e["version"]) is int and 1 <= e["version"] <= board["revision"], "Wrong version")
        previous = e["relativeMs"]
        if e["mode"] == "actual" and e["phase"] in {"start","finish"}:
            check(e["version"] == board["revision"], "Stale production event")
            completed.append((e["sceneId"],e["phase"]))
    check(completed == [(scene,phase) for scene in expected for phase in ("start","finish")],
          "Wrong render receipt order")
    print("PASS",folder.name,"version",board["revision"],"inputs",len(seen),"receipts",len(events),
          "modes",sorted({e["mode"] for e in events}),"actual completions",len(expected))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("folder", type=Path)
    p.add_argument("--input", nargs=2, action="append", default=[], metavar=("SCENE","FILE"))
    args = p.parse_args()
    try:
        files = {int(n)-1: Path(path) for n, path in args.input}
        check(len(files) == len(args.input), "Duplicate input")
        validate(args.folder,files)
    except (ValueError,OSError,TypeError,KeyError,IndexError) as error:
        p.exit(1, f"FAIL {error}\n")
