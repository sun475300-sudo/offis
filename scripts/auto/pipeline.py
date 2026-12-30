"""Local role handoffs. Child programs and accepted inputs come from a fixed registry."""
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from jobs import Interrupted, digest, write_json

HERE = Path(__file__).resolve().parent
KEYS = ("sc2", "atc", "lab", "sky", "drone")
TITLES = ("SC2 게임 AI", "민간 ATC", "AI Training Lab", "SKY LOG Class40", "드론축구",
          "픽셀 오피스 제작 기록", "오프닝", "엔딩")
LABELS = ("이동 모듈 · 가상 좌표", "서울 배송 · 3D 화면만", "대기 화면과 무작위 2048",
          "뷰어 · 가상 자료", "물리 모듈 · 가상 입력 4초와 기존 게임 녹화 8초")
PINS = (
    "8a3f7445869e6f6d66105b1e7a9342f3b158c56dc86bbff5563eb4e5d905d518",
    "6c12c4aa347c1bdf5aa62e279a1819d295f94ec4eb69118663addfb06cc0f1f6",
    "8f9d1f65777e4ed5669d6821a14d6ba2617b82810ef90049e59af0c25cbee942",
    "94f304c293d56b1bd9436c3e8da62282f167195d77cadb939700dbe4713a5f96",
    "60cd146c168cf11a47d658c0adce50d256637886f2efb57528d3f47908ad5527",
)
CLIPS = [f"clip-{n:02}.mp4" for n in range(1, 7)]
MOVIE = "portfolio.mp4"


class Failure(Exception):
    """Only these controlled, user-facing messages are shown in Offis."""


class Production:
    def __init__(self, desk, job, paths):
        self.desk = desk
        self.job = job
        self.paths = paths
        self.folder = desk.root / job["id"]
        self.full = job["seconds"] == 90
        self.live = job["mode"] == "live"
        self.clips = CLIPS + (["opening.mp4", "ending.mp4"] if self.full else [])
        self.durations = [12]*5 + [20, 4, 6] if self.full else [2.5]*6
        self.fps = 30 if self.full else 24
        self.done = job["done"]
        self.reedit = False

    def publish(self, role, stage, detail):
        self.desk.publish(self.job, role, stage, detail)

    def invoke(self, work, args, timeout=270):
        # Chromium requires a short Unix socket path even inside deep job folders.
        root = self.desk.root if len(os.fsencode(self.desk.root)) < 42 else None
        with tempfile.TemporaryDirectory(dir=root, prefix="av-") as sockets:
            return self.child(work, args, timeout, sockets)

    def child(self, work, args, timeout, sockets):
        # No chat text, shell, provider settings, user's browser profile or inherited secrets.
        env = dict(PATH="/usr/bin:/bin", LANG="C.UTF-8", HOME=str(work), TMPDIR=sockets,
                   XDG_CACHE_HOME=str(work / "cache"), OPENBLAS_NUM_THREADS="1")
        self.desk.ensure(self.job)
        with (work / "stdout").open("wb") as out, (work / "stderr").open("wb") as err:
            child = subprocess.Popen(args, cwd=work, env=env, start_new_session=True,
                                     stdin=subprocess.DEVNULL, stdout=out, stderr=err)
            try:
                deadline = time.monotonic() + timeout
                while child.poll() is None:
                    self.desk.ensure(self.job)
                    if time.monotonic() > deadline:
                        raise TimeoutError()
                    time.sleep(.15)
            finally:
                if child.poll() is None:
                    try:
                        os.killpg(child.pid, signal.SIGTERM)
                        try:
                            child.wait(timeout=4)
                        except subprocess.TimeoutExpired:
                            os.killpg(child.pid, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
                    child.wait()
        if child.returncode:
            # No raw stderr in the ledger. A desktop user may inspect the local failure category.
            lines = (work / "stderr").read_bytes()[-4096:]
            if b"not approved" in lines or b"Unapproved" in lines or b"hash mismatch" in lines:
                raise Failure("승인된 버전과 다릅니다. 원본 파일과 버전을 확인하세요.")
            if b"FileNotFoundError" in lines or b"ModuleNotFoundError" in lines:
                raise Failure("실행 파일이나 자료를 찾지 못했습니다. 로컬 설정과 의존성을 확인하세요.")
            raise RuntimeError(f"{Path(args[0]).name} returned {child.returncode}")
        return (work / "stdout").read_bytes()

    def capture(self, i, work, dest):
        key = KEYS[i]
        if not self.live:
            shutil.copyfile(self.paths["archive"] / (key + ".mp4"), dest)
            if digest(dest) != PINS[i]:
                raise Failure("승인된 이전 녹화와 다릅니다. 소재를 확인하세요.")
            return dict(source="archive")
        python = self.paths["labPython"] if key == "lab" else sys.executable
        args = [python, "-I", "-B", HERE / f"capture_{key}.py", "--source",
                self.paths[key], "--output", dest]
        if key == "drone":
            args.extend(["--archive", self.paths["archive"] / "drone.mp4"])
        result = self.invoke(work, args)
        if key == "drone":
            return dict(source="physics + archive", samples=120, archive=PINS[i])
        return json.loads(result.strip().splitlines()[-1])

    def render(self, i, work, dest):
        args = [sys.executable, "-I", "-B", HERE / "render_clip.py", str(i), dest]
        if i < 5:
            args.append(self.folder / (KEYS[i] + ".mp4"))
        elif i == 5:
            args.extend(self.folder / f for f in CLIPS[:5])
        if self.live:
            args.append("--live")
        if self.full:
            args.append("--full")
        self.invoke(work, args, 330)
        return dict(frames=int(self.durations[i] * self.fps))

    def combine(self, work, dest):
        order = [6,0,1,2,3,4,5,7] if self.full else list(range(6))
        for name in self.clips:
            os.link(self.folder / name, work / name)
        (work / "list.txt").write_text("".join(f"file '{self.clips[k]}'\n" for k in order))
        self.invoke(work, ["ffmpeg", "-nostdin", "-v", "error", "-n", "-xerror",
                    "-protocol_whitelist", "file", "-f", "concat", "-safe", "1", "-auto_convert",
                    "0", "-i", "list.txt", "-map", "0:v:0", "-an", "-map_metadata", "-1",
                    "-c", "copy", "-video_track_timescale", str(self.fps), "-movflags", "+faststart", dest])
        return dict(frames=self.fps * self.job["seconds"])

    def step(self, name, deps, role, message, progress, render):
        self.desk.ensure(self.job)
        parents = [self.done[n]["sha256"] for n in deps]
        target = self.folder / name
        previous = self.done.get(name)
        if not self.reedit and previous and previous["parents"] == parents and digest(target) == previous["sha256"]:
            self.job["progress"] = progress
            self.publish(role, "reuse", message + " · 저장본 확인")
            return
        if role == "편집":
            self.reedit = True  # Regenerate the edit suffix to preserve production order.
        self.publish(role, name, message + " · 시작")
        for attempt in range(2):
            try:
                with tempfile.TemporaryDirectory(dir=self.folder) as temp:
                    work = Path(temp)
                    dest = work / "output.mp4"
                    start = self.elapsed()
                    facts = render(work, dest)
                    self.inspect(work, dest, facts.get("frames") if role == "편집" else None)
                    with dest.open("rb") as f:
                        os.fsync(f.fileno())
                    info = dict(sha256=digest(dest), parents=parents, bytes=dest.stat().st_size,
                                start=start, end=self.elapsed(), facts=facts)
                    with self.desk.cv:
                        self.desk.ensure(self.job)
                        os.replace(dest, target)
                        self.done[name] = info
                        self.job["progress"] = progress
                        self.publish(role, name, message + " · 완료")
                    return
            except (RuntimeError, TimeoutError) as exc:
                if attempt:
                    raise Failure(message + " 단계에서 두 번 실패했습니다. 실행 환경을 확인한 뒤 재시도하세요.") from exc
                self.publish(role, "retry", message + " · 일시 오류, 한 번 더 시도합니다.")

    def elapsed(self):
        return max(0, round((time.time() - datetime.fromisoformat(self.job["events"][0]["at"]).timestamp()) * 1000))

    def inspect(self, work, path, frames):
        if not path.is_file() or path.is_symlink() or not 0 < path.stat().st_size <= 256*1024**2:
            raise RuntimeError("file")
        data = self.invoke(work, ["ffprobe", "-v", "error", "-protocol_whitelist", "file", "-f", "mov",
                            "-show_entries", "stream=codec_name,codec_type,duration,nb_frames,avg_frame_rate",
                            "-of", "json", path])
        streams = json.loads(data)["streams"]
        if len(streams) != 1 or streams[0]["codec_name"] != "h264" or streams[0]["codec_type"] != "video":
            raise RuntimeError("track")
        stream = streams[0]
        if frames is None:
            if not 12 <= float(stream["duration"]) <= 16:
                raise RuntimeError("input duration")
        elif int(stream["nb_frames"]) != frames or stream["avg_frame_rate"] != f"{self.fps}/1":
            raise RuntimeError("frame count")

    def verify(self):
        self.publish("검수", "verify", "모든 프레임을 디코딩하고 클립 순서와 파일 무결성을 대조합니다.")
        for name, item in self.done.items():
            if digest(self.folder / name) != item["sha256"]:
                raise Failure("제작 중 파일이 변경되었습니다. 재시도하면 해당 단계부터 복구합니다.")
        tags = ["module", "demo", "recording", "recording", "recording", "replay"]
        log = dict(format="offis-video-log-v2" if self.full else "offis-video-log-v1",
                   started=self.job["events"][0]["at"], test=not self.full, fps=self.fps,
                   seconds=self.durations, sources=tags + (["title"]*2 if self.full else []),
                   status="completed", stages=[])
        for i, name in enumerate([*self.clips, MOVIE]):
            info = self.done[name]
            log["stages"].extend([
                dict(index=i, status="in_progress", elapsedMs=info["start"]),
                dict(index=i, status="completed", elapsedMs=info["end"],
                     frames=info["facts"]["frames"], bytes=info["bytes"])])
        with tempfile.TemporaryDirectory(dir=self.folder) as temp:
            work = Path(temp)
            for name in [*self.clips, MOVIE]:
                os.link(self.folder / name, work / name)
            write_json(work / "record.json", log)
            data = self.invoke(work, [sys.executable, "-I", "-B", HERE.parent / "verify-video.py", work])
            if b"PASS: ordered render log" not in data:
                raise Failure("영상 검수를 통과하지 못했습니다.")
            (self.folder / "verify.txt").write_bytes(data)
            write_json(self.folder / "record.json", log)

    def run(self):
        self.job["progress"] = 0
        for i, key in enumerate(KEYS):
            text = LABELS[i] if self.live else "승인된 이전 녹화 확인"
            self.step(key+".mp4", [], "촬영", TITLES[i] + " · " + text, (i+1)*8,
                      lambda w, d: self.capture(i, w, d))
        for i, name in enumerate(self.clips):
            deps = [KEYS[i]+".mp4"] if i < 5 else CLIPS[:5] if i == 5 else []
            self.step(name, deps, "편집", TITLES[i], 40 + (i+1)*50//len(self.clips),
                      lambda w, d: self.render(i, w, d))
        self.step(MOVIE, self.clips, "편집", "재생 순서로 연결", 95, self.combine)
        try:
            self.verify()
        except (Failure, RuntimeError, TimeoutError):
            # Never keep feeding an incompatible or rejected edit to the verifier.
            # Keep all valid source captures, re-encode on explicit retry.
            for name in [*self.clips, MOVIE]:
                self.done.pop(name, None)
            self.job["progress"] = 40
            raise Failure("검수에 실패했습니다. 재시도하면 촬영본을 확인하고 편집부터 다시 진행합니다.") from None
        self.job.update(state="completed", progress=100)
        self.publish("전달", "complete", f'{self.job["seconds"]}초 · {self.fps*self.job["seconds"]:,}프레임 검수 통과 · MP4 저장 가능')


def worker(desk, paths):
    try:
        consume(desk, paths)
    except Exception as error:
        # An unavailable journal must not leave a healthy-looking queue without a consumer.
        desk.unhealthy = True
        desk.stop()
        print("Workstation unavailable:", type(error).__name__, flush=True)


def consume(desk, paths):
    while (job := desk.claim()) is not None:
        try:
            Production(desk, job, paths).run()
        except Interrupted:
            continue
        except Exception as exc:
            label = job["events"][-1]["detail"].split(" · ")[0]
            problem = str(exc) if isinstance(exc, Failure) else "실행 환경과 파일을 확인하고 재시도하세요."
            job.update(state="failed", error=label + " · " + problem)
            print("Failed", job["events"][-1]["stage"], type(exc).__name__, flush=True)
            try:
                desk.publish(job, "검수", "failed", "작업을 멈췄습니다. 검증된 단계는 저장되어 있습니다.")
            except Interrupted:
                pass
