"""Check that an incomplete or misleading export cannot pass offline verification."""
from copy import deepcopy
import json
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch

verifier = runpy.run_path(str(Path(__file__).with_name("verify-video.py")))


class LogValidation(unittest.TestCase):
    def setUp(self):
        root = tempfile.TemporaryDirectory()
        self.addCleanup(root.cleanup)
        self.folder = Path(root.name)
        self.log = self.fixture()

    def fixture(self, v2=False, seconds=None):
        events = []
        fps = 30 if v2 else 24
        seconds = seconds or ([12] * 5 + [20, 4, 6] if v2 else [2.5] * 6)
        names = [f"clip-{i:02}.mp4" for i in range(1, 7)]
        sources = ["module", "demo", "still", "mock", "recording", "replay"]
        if v2:
            names += ["opening.mp4", "ending.mp4"]
            sources += ["title", "title"]
        names.append("portfolio.mp4")
        for i, (name, length) in enumerate(zip(names, seconds + [sum(seconds)])):
            (self.folder / name).write_bytes(b"fake")
            events.append(dict(index=i, status="in_progress", elapsedMs=2*i))
            events.append(dict(index=i, status="completed", elapsedMs=2*i+1,
                               frames=int(length * fps), bytes=4))
        return dict(format="offis-video-log-v2" if v2 else "offis-video-log-v1",
                    status="completed", fps=fps, started="2026-01-01T12:00:00.000Z",
                    test=seconds == [2.5] * 6, seconds=seconds, sources=sources, stages=events)

    def read(self, log):
        (self.folder / "record.json").write_text(json.dumps(log), encoding="utf-8")
        return verifier["read_log"](self.folder)[1]

    def test_profiles_and_edited_lengths(self):
        self.assertEqual(self.read(self.fixture(seconds=[15]*6))[-1], 90)
        self.assertEqual(self.read(self.fixture(True)), [12]*5 + [20, 4, 6, 90])
        self.assertEqual(self.read(self.fixture(True, [5, 30, 15, 6, 9, 8, 4, 6]))[-1], 83)
        for durations in [[4]*6 + [4, 6], [31]*6 + [4, 6], [12]*6 + [6, 4]]:
            with self.assertRaises(ValueError):
                self.read(self.fixture(True, durations))

    def test_v2_rejects_missing_titles_and_mixed_profiles(self):
        log = self.fixture(True)
        for data in [dict(log, test=True), dict(log, fps=24), dict(log, format="offis-video-log-v1"),
                     dict(log, sources=log["sources"][:-1]), dict(log, stages=log["stages"][:-2]),
                     dict(log, sources=log["sources"][:5] + ["title", "replay", "title"]),
                     dict(log, seconds=log["seconds"][:6]), dict(log, format="unknown")]:
            with self.assertRaises(ValueError):
                self.read(data)
        (self.folder / "opening.mp4").unlink()
        with self.assertRaisesRegex(ValueError, "opening.mp4"):
            self.read(log)

    def test_v2_master_plays_titles_around_the_six_clips(self):
        self.read(self.fixture(True))
        # Only replace the external decoder. Model a unique packet sequence per file.
        def packets(path, seconds, profile):
            self.assertEqual((profile.width, profile.height, profile.fps), (1920, 1080, 30))
            if path.name == "portfolio.mp4":
                return "avc1", master
            return "avc1", [path.name] * (seconds * 30)

        clips = [f"clip-{i:02}.mp4" for i in range(1, 7) for _ in range((12 if i < 6 else 20) * 30)]
        opening, ending = ["opening.mp4"] * 120, ["ending.mp4"] * 180
        verify = verifier["verify"]
        with patch.dict(verify.__globals__, verify_file=packets), patch("builtins.print"):
            master = opening + clips + ending
            verify(self.folder)
            master = clips + opening + ending
            with self.assertRaisesRegex(ValueError, "frame 1"):
                verify(self.folder)

    def test_valid_log_alone_is_not_proof_of_a_playable_file(self):
        self.assertEqual(self.read(self.log)[-1], 15)
        with self.assertRaises(ValueError):
            verifier["verify"](self.folder)

    def test_provenance_and_privacy(self):
        no_sources = deepcopy(self.log)
        del no_sources["sources"]
        for data in [no_sources, dict(self.log, sources=["mock"]*6),
                     dict(self.log, sources=["other"]*5+["replay"]), dict(self.log, user="extra"),
                     dict(self.log, status="cancelled"), dict(self.log, seconds=[3]*6)]:
            with self.assertRaises(ValueError):
                self.read(data)

    def test_each_event_field_and_sequence(self):
        for edit in (dict(index=5), dict(status="in_progress"), dict(elapsedMs=-1),
                     dict(frames=59), dict(bytes=5), dict(path="extra")):
            log = deepcopy(self.log)
            log["stages"][9].update(edit)
            with self.assertRaises(ValueError):
                self.read(log)
        with self.assertRaises(ValueError):
            self.read(dict(self.log, stages=self.log["stages"][:-1]))


if __name__ == "__main__":
    unittest.main()
