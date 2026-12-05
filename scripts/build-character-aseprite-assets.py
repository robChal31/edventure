#!/usr/bin/env python3
"""Build the Aseprite exports used by the village character sprites.

The farm pack includes ready-made, flattened PNG sprite sheets for Alex, Josh,
and Manu. This script keeps those pixels unchanged, writes Aseprite JSON metadata
for Phaser, and creates editable one-layer .aseprite files with directional
frame tags. It also exports Alaric's blacksmith sheets for the game runtime.
"""

from __future__ import annotations

import json
import struct
import zlib
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / "public/assets/images/farm asset pack"
PLAYER_OUTPUT = ROOT / "public/assets/animations/player"
BLACKSMITH_OUTPUT = ROOT / "public/assets/animations/npc/Blacksmith"


@dataclass(frozen=True)
class DirectionTag:
    name: str
    start: int
    end: int


@dataclass(frozen=True)
class Sheet:
    source: Path
    output_dir: Path
    stem: str
    prefix: str
    columns: int
    rows: int
    frame_ms: int
    directions: tuple[str, ...]
    color: str
    direction_frame_count: int | None = None

    @property
    def count(self) -> int:
        return self.columns * self.rows

    @property
    def tags(self) -> tuple[DirectionTag, ...]:
        per_direction = self.direction_frame_count or self.columns
        result = [DirectionTag(f"{self.prefix}_{self.stem.lower()}", 0, self.count - 1)]
        result.extend(
            DirectionTag(
                f"{self.prefix}_{self.stem.lower()}_{direction}",
                row * per_direction,
                (row + 1) * per_direction - 1,
            )
            for row, direction in enumerate(self.directions)
        )
        return tuple(result)


def _read_png(path: Path) -> tuple[int, int, list[bytes]]:
    """Decode a non-interlaced 8-bit RGBA PNG using only the Python stdlib."""
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"Not a PNG: {path}")

    offset = 8
    width = height = bit_depth = color_type = interlace = None
    compressed = bytearray()
    while offset < len(data):
        chunk_length = struct.unpack_from(">I", data, offset)[0]
        chunk_type = data[offset + 4 : offset + 8]
        chunk_data = data[offset + 8 : offset + 8 + chunk_length]
        offset += 12 + chunk_length
        if chunk_type == b"IHDR":
            width, height, bit_depth, color_type, _, _, interlace = struct.unpack(">IIBBBBB", chunk_data)
        elif chunk_type == b"IDAT":
            compressed.extend(chunk_data)
        elif chunk_type == b"IEND":
            break

    if (bit_depth, color_type, interlace) != (8, 6, 0):
        raise ValueError(f"Expected non-interlaced 8-bit RGBA PNG, got {path}: {(bit_depth, color_type, interlace)}")
    assert width is not None and height is not None

    raw = zlib.decompress(compressed)
    stride = width * 4
    rows: list[bytes] = []
    previous = bytearray(stride)
    cursor = 0

    def paeth(left: int, above: int, upper_left: int) -> int:
        estimate = left + above - upper_left
        left_distance = abs(estimate - left)
        above_distance = abs(estimate - above)
        upper_left_distance = abs(estimate - upper_left)
        if left_distance <= above_distance and left_distance <= upper_left_distance:
            return left
        if above_distance <= upper_left_distance:
            return above
        return upper_left

    for _ in range(height):
        filter_type = raw[cursor]
        encoded = raw[cursor + 1 : cursor + 1 + stride]
        cursor += stride + 1
        row = bytearray(stride)
        for index, value in enumerate(encoded):
            left = row[index - 4] if index >= 4 else 0
            above = previous[index]
            upper_left = previous[index - 4] if index >= 4 else 0
            if filter_type == 0:
                predictor = 0
            elif filter_type == 1:
                predictor = left
            elif filter_type == 2:
                predictor = above
            elif filter_type == 3:
                predictor = (left + above) // 2
            elif filter_type == 4:
                predictor = paeth(left, above, upper_left)
            else:
                raise ValueError(f"Unknown PNG filter {filter_type} in {path}")
            row[index] = (value + predictor) & 0xFF
        rows.append(bytes(row))
        previous = row
    return width, height, rows


def _chunk(chunk_type: int, payload: bytes) -> bytes:
    return struct.pack("<IH", len(payload) + 6, chunk_type) + payload


def _layer_chunk(name: str) -> bytes:
    encoded_name = name.encode("utf-8")
    payload = (
        struct.pack("<6HB3sH", 1, 0, 0, 0, 0, 0, 255, b"\0\0\0", len(encoded_name))
        + encoded_name
    )
    return _chunk(0x2004, payload)


def _tags_chunk(tags: tuple[DirectionTag, ...], color: str) -> bytes:
    rgb = bytes.fromhex(color.lstrip("#")[:6])
    payload = bytearray(struct.pack("<H8s", len(tags), b"\0" * 8))
    for tag in tags:
        encoded_name = tag.name.encode("utf-8")
        # 0 = forward, repeat 0 = loop forever in Aseprite.
        payload.extend(struct.pack("<HHBH6s3sB", tag.start, tag.end, 0, 0, b"\0" * 6, rgb, 0))
        payload.extend(struct.pack("<H", len(encoded_name)))
        payload.extend(encoded_name)
    return _chunk(0x2018, bytes(payload))


def _cel_chunk(frame: bytes) -> bytes:
    payload = struct.pack("<HhhBHh5sHH", 0, 0, 0, 255, 2, 0, b"\0" * 5, 32, 32)
    payload += zlib.compress(frame, level=9)
    return _chunk(0x2005, payload)


def _write_aseprite(path: Path, width: int, height: int, frames: list[bytes], sheet: Sheet) -> None:
    layer_name = f"{sheet.prefix.title()} {sheet.stem}"
    layer = _layer_chunk(layer_name)
    tags = _tags_chunk(sheet.tags, sheet.color)
    frame_chunks: list[bytes] = []

    for index, pixels in enumerate(frames):
        chunks = ([layer, tags] if index == 0 else []) + [_cel_chunk(pixels)]
        chunk_data = b"".join(chunks)
        count = len(chunks)
        frame_size = 16 + len(chunk_data)
        frame_header = struct.pack("<IHHH2xI", frame_size, 0xF1FA, count, sheet.frame_ms, count)
        frame_chunks.append(frame_header + chunk_data)

    header = bytearray(128)
    struct.pack_into("<IHHHHHIH", header, 0, 0, 0xA5E0, len(frames), 32, 32, 32, 1, sheet.frame_ms)
    # Palette is unused for RGBA; pixel ratio is square; keep the default 16px grid.
    struct.pack_into("<HBBhhHH", header, 32, 0, 1, 1, 0, 0, 16, 16)
    result = header + b"".join(frame_chunks)
    struct.pack_into("<I", result, 0, len(result))
    path.write_bytes(result)


def _write_atlas(path: Path, image_name: str, width: int, height: int, sheet: Sheet) -> None:
    frames = {}
    for index in range(sheet.count):
        x = (index % sheet.columns) * 32
        y = (index // sheet.columns) * 32
        frames[str(index)] = {
            "frame": {"x": x, "y": y, "w": 32, "h": 32},
            "rotated": False,
            "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": 32, "h": 32},
            "sourceSize": {"w": 32, "h": 32},
            "duration": sheet.frame_ms,
        }

    tags = [
        {
            "name": tag.name,
            "from": tag.start,
            "to": tag.end,
            "direction": "forward",
            "repeat": "0",
            "color": f"#{sheet.color.lstrip('#')[:6]}ff",
        }
        for tag in sheet.tags
    ]
    metadata = {
        "app": "https://www.aseprite.org/",
        "version": "1.3.18.3-dev",
        "image": image_name,
        "format": "RGBA8888",
        "size": {"w": width, "h": height},
        "scale": "1",
        "frameTags": tags,
        "layers": [{"name": f"{sheet.prefix.title()} {sheet.stem}", "opacity": 255, "blendMode": "normal"}],
        "slices": [],
    }
    path.write_text(json.dumps({"frames": frames, "meta": metadata}, indent=2) + "\n", encoding="utf-8")


def build(sheet: Sheet) -> None:
    width, height, rows = _read_png(sheet.source)
    if width != sheet.columns * 32 or height != sheet.rows * 32:
        raise ValueError(f"Unexpected dimensions for {sheet.source}: {width}x{height}")

    sheet.output_dir.mkdir(parents=True, exist_ok=True)
    image_name = f"{sheet.stem}-sheet.png"
    image_path = sheet.output_dir / image_name
    image_path.write_bytes(sheet.source.read_bytes())

    frames = []
    for index in range(sheet.count):
        frame_x = (index % sheet.columns) * 32
        frame_y = (index // sheet.columns) * 32
        pixels = bytearray()
        for y in range(frame_y, frame_y + 32):
            start = frame_x * 4
            pixels.extend(rows[y][start : start + 32 * 4])
        frames.append(bytes(pixels))

    _write_atlas(sheet.output_dir / f"{sheet.stem}.json", image_name, width, height, sheet)
    _write_aseprite(sheet.output_dir / f"{sheet.stem}.aseprite", width, height, frames, sheet)


SHEETS = [
    Sheet(
        PACK / "Character/Character/Pre-made/Alex/Idle.png",
        PLAYER_OUTPUT / "Alex",
        "Idle",
        "alex",
        4,
        3,
        200,
        ("down", "up", "side"),
        "5795cf",
    ),
    Sheet(
        PACK / "Character/Character/Pre-made/Alex/Walk.png",
        PLAYER_OUTPUT / "Alex",
        "Walk",
        "alex",
        6,
        3,
        120,
        ("down", "up", "side"),
        "5795cf",
    ),
    Sheet(
        PACK / "Character/Character/Pre-made/Josh/Idle.png",
        PLAYER_OUTPUT / "Josh",
        "Idle",
        "josh",
        4,
        3,
        200,
        ("down", "up", "side"),
        "f7a547",
    ),
    Sheet(
        PACK / "Character/Character/Pre-made/Josh/Walk.png",
        PLAYER_OUTPUT / "Josh",
        "Walk",
        "josh",
        6,
        3,
        120,
        ("down", "up", "side"),
        "f7a547",
    ),
    Sheet(
        PACK / "Character/Character/Pre-made/Manu/Idle.png",
        PLAYER_OUTPUT / "Manu",
        "Idle",
        "manu",
        4,
        3,
        200,
        ("down", "up", "side"),
        "d880ac",
    ),
    Sheet(
        PACK / "Character/Character/Pre-made/Manu/Walk.png",
        PLAYER_OUTPUT / "Manu",
        "Walk",
        "manu",
        6,
        3,
        120,
        ("down", "up", "side"),
        "d880ac",
    ),
    Sheet(
        PACK / "Character/NPC'S/Blacksmith/Premade/Alaric/Blacksmith Idle.png",
        BLACKSMITH_OUTPUT,
        "Idle",
        "blacksmith",
        16,
        1,
        100,
        ("down", "up", "right", "left"),
        "808080",
        direction_frame_count=4,
    ),
    Sheet(
        PACK / "Character/NPC'S/Blacksmith/Premade/Alaric/Blacksmith Walk.png",
        BLACKSMITH_OUTPUT,
        "Walk",
        "blacksmith",
        24,
        1,
        120,
        ("down", "up", "right", "left"),
        "808080",
        direction_frame_count=6,
    ),
]


if __name__ == "__main__":
    for sheet in SHEETS:
        build(sheet)
    print(f"Generated Aseprite exports for Alex, Josh, Manu, and Alaric in {PLAYER_OUTPUT.parent}")
