"""Fresh public C++ physics readout, then the approved earlier Windows flight."""
import argparse
import hashlib
from pathlib import Path
import subprocess as sp

PIN = {
    "scope.cpp": "7219550f9f4b028b38e5c804c2939f5e5be1167fe9e37ef2909befa728a22a16",
    "ContactResponse.h": "4bbbaa877381aee5910f99010bddb9df6ccfa0dab5da48ae88bc4402a0eb573a",
    "ManualThrottleResponse.h": "d8fe8797779c0224d9f5ac1b58c7428296eab0c8c786d98a18f5593168c2d5ea",
    "PhysicsModels.cpp": "900812efe2834bd16aaf3df629de053652a5a881ac4e9210f366fe63ae78a59c",
    "PhysicsModels.h": "718584ef7bd84543b11d771f09fb5f1ac1c1f652732c795243ff7b24c6703b84",
    "PilotResponse.h": "69be122738cf1835b14805d453af0d698993cb0116a3b24fa5f222dec6efeae1",
    "drone.mp4": "60cd146c168cf11a47d658c0adce50d256637886f2efb57528d3f47908ad5527",
}


def capture(source, archive, output):
    # Compile only reviewed bytes in the caller's new private scratch directory.
    for name, digest in PIN.items():
        original = source / "Source/ImperialWingsSimulator" / name
        if name == "scope.cpp":
            original = source / name
        if name == "drone.mp4":
            original = archive
        data = original.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError("Unapproved source")
        if name == "scope.cpp":
            # Our own chart draws only the 4 s requested. Keep all product modules intact.
            data = data.replace(b"frameNo<450", b"frameNo<120")
        with Path(name).open("xb") as f:
            f.write(data)
    sp.run(["g++", "-std=c++17", "-O2", "scope.cpp", "PhysicsModels.cpp",
            "-l:libcairo.so.2", "-o", "scope"], check=True, timeout=60)
    # Keep 4 s of the instrumentation and 8 s of the saved 12 s flight.
    with sp.Popen(["./scope"], stdout=sp.PIPE) as scope:
        sp.run(["ffmpeg", "-nostdin", "-n", "-v", "error", "-f", "rawvideo",
                "-pix_fmt", "bgra", "-s", "1920x1080", "-r", "30", "-i", "-",
                "-protocol_whitelist", "file", "-f", "mov", "-i", "drone.mp4",
                "-filter_complex_threads", "2", "-filter_complex",
                "[0:v]format=yuv420p,setsar=1[scope];"
                "[1:v]trim=start_frame=60:end_frame=300,setpts=PTS-STARTPTS,setsar=1[game];"
                "[scope][game]concat=n=2:v=1:a=0,fps=30[out]",
                "-map", "[out]", "-an", "-c:v", "libx264", "-pix_fmt", "yuv420p",
                "-crf", "17", "-preset", "veryfast", "-g", "5", "-threads", "2", output],
               stdin=scope.stdout, timeout=125, check=True)

        scope.stdout.close()
        if scope.wait(timeout=15) != 0 or len(Path("samples.csv").read_text().splitlines()) != 121:
            raise RuntimeError("insufficient telemetry")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for key in ("source", "archive", "output"):
        parser.add_argument("--" + key, type=Path, required=True)
    capture(**vars(parser.parse_args()))
