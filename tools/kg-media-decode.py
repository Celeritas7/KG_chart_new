#!/usr/bin/env python3
"""Verify existing Chart media locally, without changing it or using a network.

Usage: python3 tools/kg-media-decode.py FILE EXPECTED_MIME
Success writes one JSON record; failure writes a JSON error to stderr and exits 1.
"""
import hashlib
import io
import json
import math
from pathlib import Path
import subprocess
import sys
import warnings

from PIL import Image, ImageFile

MAX_BYTES = 5 * 1024 * 1024  # Matches the inclusive SQL/Edge limit.
MAX_PIXELS = 20_000_000
TIMEOUT_SECONDS = 20
IMAGE_FORMATS = {"image/jpeg": "JPEG", "image/png": "PNG", "image/webp": "WEBP"}


class VerificationError(ValueError):
    pass


def magic_mime(data):
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "image/webp"
    if data.startswith(b"ID3") or (len(data) >= 3 and data[0] == 255 and data[1] & 224 == 224):
        return "audio/mpeg"
    raise VerificationError("Unsupported media signature")


def decode_image(data, mime):
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(data)) as image:
                width, height = image.size
                if image.format != IMAGE_FORMATS[mime]:
                    raise VerificationError("Image format does not match expected MIME")
                if width < 1 or height < 1 or width * height > MAX_PIXELS:
                    raise VerificationError("Image dimensions exceed the decode bound")
                if getattr(image, "n_frames", 1) != 1:
                    raise VerificationError("Animated or multiframe images are unsupported")
                image.verify()
            # verify() checks structure; reopen to exercise the full pixel decoder.
            if ImageFile.LOAD_TRUNCATED_IMAGES:
                raise VerificationError("Pillow must reject truncated images")
            with Image.open(io.BytesIO(data)) as image:
                image.load()
    except VerificationError:
        raise
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombWarning,
            Image.DecompressionBombError) as error:
        raise VerificationError("Image decoding failed") from error
    return {"format": IMAGE_FORMATS[mime], "width": width, "height": height}


def mp3_duration(data):
    """Reject incomplete frames even when FFmpeg tolerates a truncated last frame."""
    offset, end, duration, frames = 0, len(data), 0.0, 0
    if data.startswith(b"ID3"):
        if len(data) < 10 or data[3] not in (2, 3, 4) or any(b & 128 for b in data[6:10]):
            raise VerificationError("Malformed MP3 ID3 header")
        size = sum(b << shift for b, shift in zip(data[6:10], (21, 14, 7, 0)))
        offset = 10 + size + (10 if data[3] == 4 and data[5] & 16 else 0)
    if end >= 128 and data[-128:-125] == b"TAG":
        end -= 128  # Optional fixed-length ID3v1 footer.
    while offset < end:
        header = data[offset:offset + 4]
        if len(header) != 4 or header[0] != 255 or header[1] & 224 != 224:
            raise VerificationError("Malformed or truncated MP3 frame")
        version, layer = (header[1] >> 3) & 3, (header[1] >> 1) & 3
        rate_index, sample_index = header[2] >> 4, (header[2] >> 2) & 3
        if version == 1 or layer != 1 or rate_index in (0, 15) or sample_index == 3:
            raise VerificationError("Unsupported MP3 frame header")
        rates = ((0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320)
                 if version == 3 else (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160))
        sample_rate = (44100, 48000, 32000)[sample_index] // {3: 1, 2: 2, 0: 4}[version]
        frame_size = (144 if version == 3 else 72) * rates[rate_index] * 1000 // sample_rate
        frame_size += (header[2] >> 1) & 1
        if offset + frame_size > end:
            raise VerificationError("Truncated MP3 frame")
        offset += frame_size
        duration += (1152 if version == 3 else 576) / sample_rate
        frames += 1
    if offset != end or not frames:
        raise VerificationError("MP3 has no complete audio frames")
    return duration


def run_decoder(command, data):
    try:
        result = subprocess.run(command, input=data, capture_output=True, timeout=TIMEOUT_SECONDS,
                                check=False)
    except subprocess.TimeoutExpired as error:
        raise VerificationError("Media decoder timed out") from error
    except OSError as error:
        raise VerificationError("Required media decoder is unavailable") from error
    # Error-level diagnostics are failures even if the decoder returns success.
    if result.returncode or result.stderr.strip():
        raise VerificationError("Audio decoding failed")
    return result.stdout


def decode_audio(data):
    frame_duration = mp3_duration(data)
    # Pin the demuxer and pipe protocol: neither process can follow a media URL.
    probe = run_decoder([
        "ffprobe", "-v", "error", "-protocol_whitelist", "pipe", "-f", "mp3", "-i", "pipe:0",
        "-show_entries", "stream=codec_name,codec_type,sample_rate,channels:format=duration",
        "-of", "json",
    ], data)
    try:
        metadata = json.loads(probe)
        streams = metadata["streams"]
        if len(streams) != 1 or streams[0]["codec_type"] != "audio" or streams[0]["codec_name"] != "mp3":
            raise ValueError("Expected exactly one MP3 audio stream")
        stream = streams[0]
        sample_rate, channels = int(stream["sample_rate"]), int(stream["channels"])
        duration = float(metadata.get("format", {}).get("duration", frame_duration))
        if sample_rate <= 0 or channels not in (1, 2) or not math.isfinite(duration) or duration <= 0:
            raise ValueError("Invalid audio metadata")
    except (KeyError, TypeError, ValueError) as error:
        raise VerificationError("Invalid MP3 metadata") from error
    run_decoder([
        "ffmpeg", "-nostdin", "-v", "error", "-xerror", "-err_detect", "explode",
        "-threads", "1", "-protocol_whitelist", "pipe", "-f", "mp3", "-i", "pipe:0",
        "-map", "0:a:0", "-f", "null", "-",
    ], data)
    return {"codec": "mp3", "duration_seconds": duration, "sample_rate": sample_rate, "channels": channels}


def verify_file(filename, expected_mime):
    if expected_mime not in {*IMAGE_FORMATS, "audio/mpeg"}:
        raise VerificationError("Unsupported expected MIME")
    path = Path(filename)
    if not path.is_file():
        raise VerificationError("A local regular file is required")
    with path.open("rb") as source:
        data = source.read(MAX_BYTES + 1)
    if not 1 <= len(data) <= MAX_BYTES:
        raise VerificationError("Media size must be between 1 and 5242880 bytes")
    if magic_mime(data) != expected_mime:
        raise VerificationError("Media signature does not match expected MIME")
    details = decode_image(data, expected_mime) if expected_mime in IMAGE_FORMATS else decode_audio(data)
    return {"mime_type": expected_mime, "byte_size": len(data),
            "sha256_hex": hashlib.sha256(data).hexdigest(), **details}


def main(argv=None):
    args = sys.argv[1:] if argv is None else argv
    if len(args) != 2:
        print("Usage: python3 tools/kg-media-decode.py FILE EXPECTED_MIME", file=sys.stderr)
        return 2
    try:
        print(json.dumps(verify_file(*args), sort_keys=True, allow_nan=False))
        return 0
    except (VerificationError, OSError) as error:
        # Do not emit local paths, media content, or raw decoder diagnostics.
        message = str(error) if isinstance(error, VerificationError) else "Could not read local media"
        print(json.dumps({"error": message}), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
