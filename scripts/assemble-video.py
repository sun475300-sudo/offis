#!/usr/bin/env python3
"""Reassemble verified local clips with FFmpeg. No free-form paths in concat directives."""
import argparse
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import tempfile

verify = runpy.run_path(str(Path(__file__).with_name("verify-video.py")))


def assemble(folder):
    folder = folder.resolve(strict=True)
    if (folder / "record.json").is_symlink():
        raise ValueError("A local render log is required")
    profile, durations = verify["read_log"](folder)
    target = folder / "ffmpeg-master.mp4"
    if target.is_symlink() or target.exists():
        raise FileExistsError("ffmpeg-master.mp4 already exists")
    # Work from a private copy so the same bytes are checked and then multiplexed.
    with tempfile.TemporaryDirectory(dir=folder) as work:
        temp = Path(work)
        manifest = []
        expected = []
        config = None
        for index in profile.playback:
            name = profile.files[index]   # from static profiles only
            if (folder/name).is_symlink():
                raise ValueError("Linked inputs are not allowed")
            shutil.copyfile(folder/name, temp/name)
            codec, packets = verify["verify_file"](temp/name, durations[index], profile)
            if config is not None and config != codec:
                raise ValueError("Incompatible AVC stream")
            config = codec
            expected.extend(packets)
            manifest.append("file '" + name + "'")
        (temp/"list.txt").write_text("\n".join(manifest)+"\n", encoding="ascii")
        subprocess.run(["ffmpeg","-v","error","-nostdin","-n","-xerror","-protocol_whitelist","file",
                        "-f","concat","-safe","1","-auto_convert","0","-i","list.txt","-map","0:v:0",
                        "-an","-map_metadata","-1","-c","copy","-video_track_timescale",str(profile.fps),
                        "-movflags","+faststart","master.mp4"], cwd=temp, check=True, timeout=180)
        result = temp/"master.mp4"
        codec, packets = verify["verify_file"](result, durations[-1], profile)
        if codec != config or packets != expected:
            raise ValueError("Remux changed encoded samples")
        # Atomic publication, including when two instances race for the same output.
        os.link(result, target)
    print("PASS FFmpeg assembled and decoded", len(expected), "frames in presentation order")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    try:
        assemble(parser.parse_args().folder)
    except (OSError, ValueError, TypeError, KeyError, subprocess.SubprocessError) as exc:
        parser.exit(1, f"FAIL {exc}\n")
