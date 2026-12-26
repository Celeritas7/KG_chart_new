#!/usr/bin/env python3
"""Real local decoder checks using only generated, nonprivate fixtures."""
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

from PIL import Image

SCRIPT = Path(__file__).resolve().parents[1] / "kg-media-decode.py"
SPEC = importlib.util.spec_from_file_location("kg_media_decode", SCRIPT)
decoder = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(decoder)


def image_bytes(format_name, *, animated=False):
    output = io.BytesIO()
    image = Image.new("RGB", (24, 18), (30, 100, 180))
    options = {"save_all": True, "append_images": [Image.new("RGB", (24, 18), "red")],
               "duration": 100, "loop": 0} if animated else {}
    image.save(output, format=format_name, **options)
    return output.getvalue()


class MediaDecoderTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        result = subprocess.run([
            "ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
            "sine=frequency=440:sample_rate=24000:duration=0.2", "-c:a", "libmp3lame",
            "-b:a", "48k", "-ar", "24000", "-ac", "1", "-f", "mp3", "pipe:1",
        ], capture_output=True, timeout=20, check=True)
        cls.mp3 = result.stdout

    def setUp(self):
        self.folder = tempfile.TemporaryDirectory(prefix="kg-media-decoder-test-")
        self.addCleanup(self.folder.cleanup)
        self.path = Path(self.folder.name) / "fixture.bin"

    def verify(self, data, mime):
        self.path.write_bytes(data)
        return decoder.verify_file(self.path, mime)

    def test_all_supported_images_decode_and_preserve_bytes(self):
        for mime, format_name in decoder.IMAGE_FORMATS.items():
            with self.subTest(mime=mime):
                data = image_bytes(format_name)
                result = self.verify(data, mime)
                self.assertEqual(result, {"mime_type": mime, "byte_size": len(data),
                    "sha256_hex": hashlib.sha256(data).hexdigest(), "format": format_name,
                    "width": 24, "height": 18})
                self.assertEqual(self.path.read_bytes(), data)

    def test_real_mp3_fully_decodes(self):
        result = self.verify(self.mp3, "audio/mpeg")
        self.assertEqual(result["codec"], "mp3")
        self.assertEqual(result["sample_rate"], 24000)
        self.assertEqual(result["channels"], 1)
        self.assertGreater(result["duration_seconds"], 0.19)
        self.assertLess(result["duration_seconds"], 0.5)
        self.assertEqual(result["sha256_hex"], hashlib.sha256(self.mp3).hexdigest())
        self.assertEqual(self.path.read_bytes(), self.mp3)

    def test_cli_outputs_parseable_metadata(self):
        self.path.write_bytes(image_bytes("PNG"))
        result = subprocess.run([sys.executable, str(SCRIPT), str(self.path), "image/png"],
                                capture_output=True, timeout=20, check=True)
        self.assertEqual(json.loads(result.stdout)["width"], 24)
        self.assertEqual(result.stderr, b"")

    def test_rejects_wrong_mime_unsupported_signature_and_empty(self):
        cases = [(image_bytes("PNG"), "image/jpeg"), (self.mp3, "image/png"),
                 (b"<html>not media</html>", "image/png"), (b"", "audio/mpeg"),
                 (image_bytes("GIF"), "image/gif")]
        for data, mime in cases:
            with self.subTest(mime=mime, prefix=data[:12]):
                with self.assertRaises(decoder.VerificationError):
                    self.verify(data, mime)

    def test_rejects_corrupt_and_truncated_media(self):
        png = bytearray(image_bytes("PNG"))
        png[29] ^= 1  # Break an IHDR checksum while keeping the signature.
        cases = [(bytes(png), "image/png"), (image_bytes("PNG")[:-12], "image/png"),
                 (image_bytes("JPEG")[:-8], "image/jpeg"), (image_bytes("WEBP")[:-8], "image/webp"),
                 (self.mp3[:-1], "audio/mpeg"), (self.mp3[:20], "audio/mpeg"),
                 (b"ID3\x04\x00\x00\x00\x00\x00\x00garbage", "audio/mpeg")]
        for data, mime in cases:
            with self.subTest(mime=mime, size=len(data)):
                with self.assertRaises(decoder.VerificationError):
                    self.verify(data, mime)

    def test_rejects_animated_images(self):
        for mime, format_name in (("image/png", "PNG"), ("image/webp", "WEBP")):
            with self.subTest(mime=mime):
                with self.assertRaisesRegex(decoder.VerificationError, "multiframe"):
                    self.verify(image_bytes(format_name, animated=True), mime)

    def test_rejects_oversized_input_before_decoding(self):
        with self.assertRaisesRegex(decoder.VerificationError, "size"):
            self.verify(b"\x89PNG\r\n\x1a\n" + bytes(decoder.MAX_BYTES - 7), "image/png")

    def test_timeout_is_bounded_failure(self):
        self.path.write_bytes(self.mp3)
        with patch.object(decoder.subprocess, "run", side_effect=subprocess.TimeoutExpired("ffprobe", 20)):
            with self.assertRaisesRegex(decoder.VerificationError, "timed out"):
                decoder.verify_file(self.path, "audio/mpeg")

    def test_cli_failure_does_not_emit_media_or_local_path(self):
        self.path.write_bytes(b"private-looking-fixture-content")
        result = subprocess.run([sys.executable, str(SCRIPT), str(self.path), "audio/mpeg"],
                                capture_output=True, timeout=20)
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout, b"")
        self.assertEqual(json.loads(result.stderr), {"error": "Unsupported media signature"})


if __name__ == "__main__":
    unittest.main()
