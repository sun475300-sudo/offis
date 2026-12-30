"""Fast offline checks for races, stale controls, privacy, restart and integrity."""
from concurrent.futures import ThreadPoolExecutor
import http.client
import json
from pathlib import Path
import sys
import tempfile
from threading import Thread
import unittest
from unittest.mock import patch
from uuid import uuid4

sys.path.insert(0, str(Path(__file__).resolve().parent))
from jobs import Desk, Interrupted, digest
from pipeline import Production, worker, Failure, KEYS
from serve import create_server


def start(seconds=15):
    return dict(action="start", id=str(uuid4()), seconds=seconds)


def action(cmd, verb, epoch):
    return dict(action=verb, id=cmd["id"], epoch=epoch)


class Local(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.root = Path(root.name)
        self.desk = self.open()
        self.request = start()

    def open(self):
        desk = Desk(self.root, "archive")
        self.addCleanup(desk.lease.close)
        return desk

    def run_one(self):
        self.assertEqual(200, self.desk.command(self.request))
        return self.desk.claim()

    def test_single_writer_lock(self):
        with self.assertRaises(RuntimeError):
            self.open()

    def test_concurrent_unique_requests(self):
        with ThreadPoolExecutor(8) as pool:
            codes = list(pool.map(self.desk.command, [start() for _ in range(48)]))
        self.assertEqual(1, codes.count(200))
        self.assertEqual(47, codes.count(409))
        self.assertEqual(1, len(self.desk.jobs))

    def test_repeated_network_delivery(self):
        with ThreadPoolExecutor(8) as pool:
            self.assertEqual(set(pool.map(self.desk.command, [self.request]*40)), {200})
        self.assertEqual(1, len(self.desk.jobs))
        self.assertEqual(1, len(self.desk.snapshot()["jobs"][0]["events"]))
        self.assertEqual(409, self.desk.command(dict(self.request, seconds=90)))

    def test_late_resume_and_late_completion_cannot_override_hold(self):
        stale = self.run_one()
        for epoch, verb in enumerate(["hold", "resume", "hold"]):
            self.assertEqual(200, self.desk.command(action(stale, verb, epoch)))
        self.assertEqual(409, self.desk.command(action(stale, "resume", 1)))
        stale.update(state="completed", progress=100)
        with self.assertRaises(Interrupted):
            self.desk.publish(stale, "전달", "complete", "late")
        self.assertEqual("held", self.desk.snapshot()["jobs"][0]["state"])
        self.assertIsNone(self.desk.download(stale["id"]))

    def test_restart_keeps_manual_hold_and_recovers_only_unfinished(self):
        old = self.run_one()
        self.desk.command(action(old, "hold", 0))
        fresh = start(90)
        self.desk.command(fresh)
        self.desk.claim()
        self.desk.lease.close()
        other = self.open()
        self.assertEqual(["recovery", "hold"], [j["events"][-1]["stage"] for j in other.snapshot()["jobs"]])
        self.assertEqual(200, other.command(action(fresh, "resume", 1)))
        self.assertEqual(409, other.command(action(old, "resume", 1)))
        self.assertEqual(fresh["id"], other.claim()["id"])

    def test_bad_commands_never_reach_worker(self):
        for bad in [None, {}, dict(self.request, seconds=True), dict(self.request, seconds=90.0),
                    dict(self.request, directory="/"), dict(self.request, id="../test"),
                    dict(self.request, url="https://example.invalid"), dict(self.request, text="go"),
                    action(self.request, "hold", False), action(self.request, "run", 0)]:
            with self.assertRaises(ValueError):
                self.desk.command(bad)
        self.assertFalse(self.desk.jobs)

    def test_download_requires_verified_artifact(self):
        job = self.run_one()
        path = self.root / job["id"] / "portfolio.mp4"
        path.write_bytes(b"fake movie")
        self.assertIsNone(self.desk.download(job["id"]))
        job["done"][path.name] = dict(sha256=digest(path))
        job["state"] = "completed"
        self.desk.publish(job, "전달", "complete", "test")
        self.assertEqual(path, self.desk.download(job["id"]))
        self.assertNotIn("done", self.desk.snapshot()["jobs"][0])
        path.write_bytes(b"modified")
        self.assertIsNone(self.desk.download(job["id"]))
        self.assertEqual("failed", self.desk.snapshot()["jobs"][0]["state"])

    def test_first_failure_retries_once_and_truncation_is_repaired(self):
        job = self.run_one()
        calls = []
        def generate(work, dest):
            calls.append(1)
            if len(calls) == 1:
                raise RuntimeError("transient")
            dest.write_bytes(b"valid")
            return {}
        p = Production(self.desk, job, {})
        def step():
            with patch.object(p, "inspect"):
                p.step("demo.mp4", [], "촬영", "demo", 8, generate)
        step()
        step()
        self.assertEqual(2, len(calls))
        (p.folder/"demo.mp4").write_bytes(b"")
        step()
        self.assertEqual(3, len(calls))

    def test_verifier_failure_resets_edit_but_keeps_sources(self):
        job = self.run_one()
        production = Production(self.desk, job, {})
        def populate(name, *args):
            job["done"][name] = {"sha256":"test"}
        with patch.object(production, "step", side_effect=populate), patch.object(
                production, "verify", side_effect=RuntimeError("corrupt")):
            with self.assertRaises(Failure):
                production.run()
        self.assertEqual(set(job["done"]), {k+".mp4" for k in KEYS})
        self.assertEqual(40, job["progress"])

    def test_terminal_launch_failure_no_private_data(self):
        self.desk.command(self.request)
        def fail(*args):
            raise OSError("PRIVATE_DIAGNOSTIC")
        with patch.object(Production,"capture",side_effect=fail), patch.object(
                self.desk, "claim", side_effect=[self.desk.claim(), None]):
            worker(self.desk, {})
        self.assertEqual("failed", self.desk.snapshot()["jobs"][0]["state"])
        self.assertNotIn("PRIVATE_DIAGNOSTIC", json.dumps(self.desk.snapshot()))

    def test_journal_outage_blocks_admission(self):
        self.desk.command(self.request)
        with patch.object(self.desk, "store", side_effect=OSError), patch("builtins.print"):
            worker(self.desk,{})
        self.assertTrue(self.desk.unhealthy)
        self.assertEqual(503, self.desk.command(start()))

    def test_boundaries(self):
        with create_server(self.desk, 0) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            headers = {"Origin":server.origin,"Content-Type":"application/json","X-Offis-Token":server.token}
            def send(url="/api/auto", method="POST", body=None, **fields):
                con = http.client.HTTPConnection("127.0.0.1",server.server_port,timeout=4)
                try:
                    con.request(method,url,body if body is not None else json.dumps(self.request),
                                {**headers, **fields})
                    return con.getresponse().status
                finally:
                    con.close()
            try:
                self.assertEqual(403, send(Origin="https://example.invalid"))
                self.assertEqual(403, send(Host="example.invalid"))
                self.assertEqual(403, send(**{"X-Offis-Token":""}))
                self.assertEqual(400, send(body=b"a"*513))
                self.assertEqual(400, send(body=b"{"))
                self.assertEqual(404, send("/api/offis/chat"))
                self.assertEqual(404, send("/assets/../../.env", "GET"))
                self.assertEqual(403, send("/api/auto/"+self.request["id"]+"/video", "GET"))
                self.assertFalse(self.desk.jobs)
                self.assertEqual(200, send())
                self.assertEqual(200, send(method="GET"))
            finally:
                server.shutdown()
                thread.join(timeout=3)


if __name__ == "__main__":
    unittest.main()
