#!/usr/bin/env python3
"""Offline check of one completed Offis Video Studio export (Python 3, ffprobe, ffmpeg)."""

import argparse
from datetime import datetime
import json
from pathlib import Path
import re
import subprocess
import sys
from typing import NamedTuple


class Profile(NamedTuple):
    width: int
    height: int
    fps: int
    files: tuple[str, ...]  # production order
    playback: tuple[int, ...]  # indices of files in the master, excluding the master itself


CLIPS = tuple(f"clip-{i:02d}.mp4" for i in range(1, 7))
V1 = Profile(1280, 720, 24, (*CLIPS, "portfolio.mp4"), (0, 1, 2, 3, 4, 5))
V2 = Profile(1920, 1080, 30, (*CLIPS, "opening.mp4", "ending.mp4", "portfolio.mp4"),
             (6, 0, 1, 2, 3, 4, 5, 7))
PROFILES = {"offis-video-log-v1": V1, "offis-video-log-v2": V2}


def check(condition, message):
    if not condition:
        raise ValueError(message)


def unique_object(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs), "record.json: duplicate field")
    return obj


def read_log(folder):
    path = folder / "record.json"
    check(path.is_file() and path.stat().st_size <= 65536, "record.json: missing or over 64 KiB")
    log = json.loads(path.read_text(encoding="utf-8"), object_pairs_hook=unique_object)
    fields = {"format", "started", "test", "fps", "seconds", "status", "stages", "sources"}
    check(type(log) is dict and set(log) == fields, "record.json: missing or unapproved field")
    check(type(log["format"]) is str and log["format"] in PROFILES and log["status"] == "completed",
          "record.json: expected a completed Offis v1 or v2 render")
    profile = PROFILES[log["format"]]
    tags = log["sources"]
    suffix = ["replay", "title", "title"] if profile == V2 else ["replay"]
    check(type(tags) is list and tags[5:] == suffix
          and all(tag in ("mock", "demo", "recording", "module", "still") for tag in tags[:5]),
          "record.json: invalid source labels")
    stamp = log["started"]
    check(type(stamp) is str and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}\.[0-9]{3}Z", stamp),
          "record.json: expected UTC start time with milliseconds")
    datetime.strptime(stamp, "%Y-%m-%dT%H:%M:%S.%fZ")
    check(type(log["test"]) is bool and type(log["fps"]) is int and log["fps"] == profile.fps,
          f"record.json: expected boolean test flag and {profile.fps} fps")
    seconds = log["seconds"]
    nclips = len(profile.files) - 1
    check(type(seconds) is list and len(seconds) == nclips, f"record.json: expected {nclips} durations")
    if log["test"]:
        check(profile == V1 and seconds == [2.5] * 6, "record.json: test cut requires v1 and six 2.5s clips")
    else:
        check(all(type(n) is int for n in seconds) and all(5 <= n <= 30 for n in seconds[:6]),
              "record.json: expected whole seconds from 5 to 30 per main clip")
        if profile == V2:
            check(seconds[6:] == [4, 6], "record.json: expected 4s opening and 6s ending")

    # The five introductions precede the making-of. V2 renders the two titles before joining.
    events = log["stages"]
    count = len(profile.files) * 2
    check(type(events) is list and len(events) == count, f"record.json: expected {count} stage events")
    elapsed = 0
    durations = seconds + [sum(seconds)]
    for i, event in enumerate(events):
        index = i // 2
        completed = i % 2 == 1
        status = "completed" if completed else "in_progress"
        label = f"record.json event {i + 1} ({profile.files[index]})"
        fields = {"index", "status", "elapsedMs"}
        if completed:
            fields.update(["frames", "bytes"])
        check(type(event) is dict and set(event) == fields, f"{label}: missing or unapproved field")
        check(all(type(event[k]) is int for k in fields - {"status"}), f"{label}: expected integers")
        check(event["index"] == index and event["status"] == status, f"{label}: expected {status} in order")
        check(elapsed <= event["elapsedMs"] < 2**53, f"{label}: invalid or decreasing elapsedMs")
        elapsed = event["elapsedMs"]
        if completed:
            check(event["frames"] == profile.fps * durations[index], f"{label}: wrong frame count")
            path = folder / profile.files[index]
            check(path.is_file() and path.stat().st_size == event["bytes"] > 0, f"{label}: missing file or byte mismatch")
    return profile, durations


def run(tool, path, *options):
    # Force the local MOV/MP4 demuxer and disallow network protocols even for bad input.
    args = [tool, "-v", "error", "-protocol_whitelist", "file", "-f", "mov", *options]
    result = subprocess.run(args, capture_output=True, timeout=180)
    check(result.returncode == 0 and not result.stderr, f"{path.name}: {tool} reported a media error")
    return result.stdout


def verify_file(path, seconds, profile):
    name = path.name
    frames = int(seconds * profile.fps)
    entries = ("stream=codec_type,codec_name,codec_tag_string,width,height,avg_frame_rate,time_base,"
               "nb_frames,duration,extradata_hash:format=duration,size:packet=pts,dts,duration,flags,data_hash")
    info = json.loads(run("ffprobe", path, "-show_packets", "-show_data_hash", "sha256",
                          "-show_entries", entries, "-of", "json", path))
    streams = info.get("streams", [])
    check(len(streams) == 1, f"{name}: expected one silent video stream")
    stream = streams[0]
    expected = {"codec_type": "video", "codec_name": "h264", "codec_tag_string": "avc1",
                "width": profile.width, "height": profile.height,
                "avg_frame_rate": f"{profile.fps}/1", "time_base": f"1/{profile.fps}",
                "nb_frames": str(frames)}
    for field, value in expected.items():
        check(stream.get(field) == value, f"{name}: expected {field}={value}")
    container = info["format"]
    check(float(stream["duration"]) == float(container["duration"]) == seconds,
          f"{name}: expected {seconds:g} seconds in stream and container")
    check(int(container["size"]) == path.stat().st_size, f"{name}: container size mismatch")
    packets = info.get("packets", [])
    check(len(packets) == frames, f"{name}: expected {frames} packets")
    check("K" in packets[0]["flags"], f"{name}: missing initial keyframe")
    hashes = []
    for i, packet in enumerate(packets):
        check(packet["pts"] == packet["dts"] == i and packet["duration"] == 1,
              f"{name}: discontinuity at frame {i + 1}")
        hashes.append(packet["data_hash"])

    progress = run("ffmpeg", path, "-nostdin", "-nostats", "-progress", "pipe:1",
                   "-xerror", "-err_detect", "explode", "-i", path,
                   "-map", "0:v:0", "-fps_mode", "passthrough", "-f", "null", "-")
    counts = re.findall(rb"^frame=(\d+)", progress, re.M)
    check(counts and int(counts[-1]) == frames and b"progress=end" in progress,
          f"{name}: full decode did not yield {frames} frames")
    print(f"{name}: {seconds:g}s, {frames} decoded frames, {path.stat().st_size:,} bytes")
    return stream["extradata_hash"], hashes


def verify(folder):
    profile, durations = read_log(folder)
    config = None
    tracks = []
    for name, seconds in zip(profile.files, durations):
        codec, packets = verify_file(folder / name, seconds, profile)
        if config is None:
            config = codec
        check(codec == config, f"{name}: incompatible AVC configuration")
        tracks.append(packets)
    joined = [packet for i in profile.playback for packet in tracks[i]]
    master = tracks[-1]
    check(len(joined) == len(master), "portfolio.mp4: joined packet count mismatch")
    for i, packet in enumerate(master):
        check(packet == joined[i], f"portfolio.mp4: clip sequence differs at frame {i + 1}")
    print(f"PASS: ordered render log, silent {profile.width}x{profile.height} AVC at {profile.fps} fps, "
          "exact packet concatenation (SHA-256).")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path, help="v1/v2 export with record.json, all clips, master and v2 title cards")
    try:
        verify(parser.parse_args().folder.resolve())
    except (OSError, ValueError, KeyError, TypeError, RecursionError, subprocess.TimeoutExpired) as error:
        sys.exit(f"FAIL: {error}")
