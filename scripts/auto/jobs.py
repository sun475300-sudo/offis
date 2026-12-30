"""One workstation, one render slot. State and outputs live outside the web root."""
from datetime import datetime, timezone
import copy
import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import threading
import uuid


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def digest(path):
    if path.is_symlink() or not path.is_file():
        return None
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def write_json(path, data):
    tmp = path.with_suffix(".pending")
    with tmp.open("w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2, allow_nan=False)
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, path)
    fd = os.open(path.parent, os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def event(job, role, stage, detail):
    job["events"].append(dict(at=now(), role=role, stage=stage, detail=detail))


class Interrupted(Exception):
    """A held job or stale worker must never publish a late completion."""


class Desk:
    def __init__(self, root, mode):
        self.root = root
        root.mkdir(exist_ok=True, parents=True, mode=0o700)
        if root.is_symlink() or root.stat().st_uid != os.getuid() or root.stat().st_mode & 0o077:
            raise ValueError("Use a private directory owned by this user (0700)")
        self.lease = (root / ".worker").open("a")
        try:
            fcntl.flock(self.lease, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            self.lease.close()
            raise RuntimeError("Another workstation already owns this directory") from None
        self.mode = mode
        self.cv = threading.Condition()
        self.stopping = False
        self.unhealthy = False
        self.jobs = {}
        for path in sorted(root.glob("*/job.json")):
            job = json.loads(path.read_text())
            if not valid_id(job["id"]) or path.parent.name != job["id"] or path.parent.is_symlink():
                raise ValueError("Invalid job directory")
            if job["state"] in ("queued", "running"):
                job["state"] = "held"
                job["epoch"] += 1
                event(job, "선우", "recovery", "서버 재시작으로 보류했습니다. 이어서 제작할 수 있습니다.")
            if job["state"] == "completed" and not self.intact(job):
                self.damaged(job)
            self.store(job)

    def store(self, job):
        folder = self.root / job["id"]
        folder.mkdir(exist_ok=True, mode=0o700)
        write_json(folder / "job.json", job)
        self.jobs[job["id"]] = job

    def snapshot(self):
        with self.cv:
            jobs = sorted(self.jobs.values(), key=lambda j: j["order"], reverse=True)
            return {"jobs": [copy.deepcopy({k: v for k, v in j.items() if k in
                    ("id", "seconds", "state", "progress", "mode", "epoch", "error", "events")}) for j in jobs]}

    def command(self, cmd):
        if not isinstance(cmd, dict) or not valid_id(cmd.get("id")):
            raise ValueError("id")
        key = cmd["id"]
        action = cmd.get("action")
        if action == "start":
            if set(cmd) != {"action", "id", "seconds"} or type(cmd["seconds"]) is not int or cmd["seconds"] not in (15, 90):
                raise ValueError("duration")
        elif (action not in ("hold", "resume") or set(cmd) != {"action", "id", "epoch"}
              or type(cmd["epoch"]) is not int):
            raise ValueError("command")
        with self.cv:
            old = self.jobs.get(key)
            active = any(j["state"] in ("running", "queued") for j in self.jobs.values())
            if self.unhealthy or self.stopping:
                return 503
            if action == "start":
                if old:
                    return 200 if old["seconds"] == cmd["seconds"] else 409
                if active:
                    return 409
                job = dict(id=key, seconds=cmd["seconds"], state="queued", order=len(self.jobs),
                           events=[], progress=0, epoch=0, done={}, mode=self.mode)
                event(job, "선우", "plan", f'{job["seconds"]}초 · 5개 소개와 메이킹을 촬영·편집·검수 순으로 배정했습니다.'
                      if self.mode == "live" else f'{job["seconds"]}초 · 승인된 이전 녹화 5개를 재편집합니다. 새 촬영 없음.')
            elif not old or cmd["epoch"] != old["epoch"]:
                return 409
            else:
                job = copy.deepcopy(old)
                if action == "hold":
                    if job["state"] not in ("queued", "running"):
                        return 409
                    job["state"] = "held"
                    event(job, "선우", "hold", "사용자가 보류했습니다. 완료된 단계는 보존됩니다.")
                elif active or job["state"] not in ("held", "failed") or job["mode"] != self.mode:
                    return 409
                else:
                    job.pop("error", None)
                    job["state"] = "queued"
                    event(job, "선우", "resume", "저장한 파일을 확인하고 미완료 단계부터 이어서 제작합니다.")
                job["epoch"] += 1
            self.store(job)
            self.cv.notify_all()
            return 200

    def claim(self):
        with self.cv:
            while not self.stopping:
                for job in self.jobs.values():
                    if job["state"] == "queued":
                        job = copy.deepcopy(job)
                        job["state"] = "running"
                        self.store(copy.deepcopy(job))
                        return job
                self.cv.wait()
        return None

    def ensure(self, job):
        with self.cv:
            current = self.jobs[job["id"]]
            if self.stopping or job["epoch"] != current["epoch"] or current["state"] != "running":
                raise Interrupted()

    def publish(self, job, role, stage, detail):
        with self.cv:
            self.ensure(job)
            event(job, role, stage, detail)
            self.store(copy.deepcopy(job))

    def intact(self, job):
        expected = job["done"].get("portfolio.mp4", {}).get("sha256")
        return bool(expected) and digest(self.root / job["id"] / "portfolio.mp4") == expected

    def damaged(self, job):
        job["epoch"] += 1
        job.update(state="failed", progress=95, error="완성본이 누락되었거나 변경되었습니다. 다시 검수하세요.")
        event(job, "검수", "integrity", job["error"])

    def download(self, key):
        with self.cv:
            job = self.jobs.get(key)
            if not job or job["state"] != "completed":
                return None
            if not self.intact(job):
                job = copy.deepcopy(job)
                self.damaged(job)
                self.store(job)
                return None
            return self.root / key / "portfolio.mp4"

    def stop(self):
        with self.cv:
            self.stopping = True
            self.cv.notify_all()


def valid_id(key):
    return (isinstance(key, str) and bool(re.fullmatch(r"[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}", key))
            and key == str(uuid.UUID(key, version=4)))
