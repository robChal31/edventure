#!/usr/bin/env python3
"""Generate Aseprite JSON atlas metadata for the existing deer and sheep sheets.

The original PNG pixels are kept in place; only frame bounds and animation tags
are generated, so Phaser can load the sheets with `createFromAseprite`.
"""

from __future__ import annotations

import json
import struct
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
PACK = ROOT / "public/assets/images/farm asset pack/Animals"


def png_size(path: Path) -> tuple[int, int]:
    data = path.read_bytes()
    if data[:8] != b"\x89PNG\r\n\x1a\n" or data[12:16] != b"IHDR":
        raise ValueError(f"Not a PNG: {path}")
    return struct.unpack_from(">II", data, 16)


def atlas(path: Path, image_name: str, columns: int, rows: int, frame_ms: int,
          tags: list[tuple[str, int, int]]) -> None:
    width, height = png_size(path.parent / image_name)
    frame_width, frame_height = width // columns, height // rows
    if frame_width * columns != width or frame_height * rows != height:
        raise ValueError(f"{image_name} is not an even {columns}x{rows} grid ({width}x{height})")

    frames = {}
    for index in range(columns * rows):
        x = (index % columns) * frame_width
        y = (index // columns) * frame_height
        frames[str(index)] = {
            "frame": {"x": x, "y": y, "w": frame_width, "h": frame_height},
            "rotated": False,
            "trimmed": False,
            "spriteSourceSize": {"x": 0, "y": 0, "w": frame_width, "h": frame_height},
            "sourceSize": {"w": frame_width, "h": frame_height},
            "duration": frame_ms,
        }

    frame_tags = [
        {
            "name": name,
            "from": start,
            "to": end,
            "direction": "forward",
            "repeat": "0",
            "color": "#ffffff",
        }
        for name, start, end in tags
    ]
    metadata = {
        "app": "https://www.aseprite.org/",
        "version": "1.3.18.3-dev",
        "image": image_name,
        "format": "RGBA8888",
        "size": {"w": width, "h": height},
        "scale": "1",
        "frameTags": frame_tags,
        "layers": [{"name": Path(image_name).stem.rstrip(), "opacity": 255, "blendMode": "normal"}],
        "slices": [],
    }
    path.write_text(json.dumps({"frames": frames, "meta": metadata}, indent=2) + "\n", encoding="utf-8")


def deer_tags(sex: str, action: str, columns: int) -> list[tuple[str, int, int]]:
    directions = ("side", "front", "back")
    return [
        (f"deer_{sex}_{action}_{direction}", row * columns, (row + 1) * columns - 1)
        for row, direction in enumerate(directions)
    ]


def build_deer() -> None:
    for sex in ("Female", "Male"):
        directory = PACK / f"Forest/Deer/{sex}"
        prefix = sex.lower()
        for action, columns, duration in (("Idle", 2, 360), ("Walk", 4, 160)):
            image = f"{action}.png"
            atlas(directory / f"{action}.aseprite.json", image, columns, 3, duration,
                  deer_tags(prefix, action.lower(), columns))


def build_sheep() -> None:
    directory = PACK / "Farm/Sheep"
    variants = (
        ("Baby Sheep .png", "baby"),
        ("Sheep Female.png", "female"),
        ("Sheep Female 2.png", "female_2"),
        ("Sheep Male.png", "male"),
        ("Sheep Male 2.png", "male_2"),
    )
    # The supplied sheep sheets use nine four-frame animation rows. Preserve
    # all rows (including grazing/eating poses) as separate Aseprite tags.
    row_names = (
        "walk_side", "walk_front", "walk_back",
        "idle_side", "idle_front", "eat_side",
        "idle_front_alt", "graze_side", "idle_back",
    )
    for image, variant in variants:
        tags = [
            (f"sheep_{variant}_{name}", row * 4, row * 4 + 3)
            for row, name in enumerate(row_names)
        ]
        stem = image.removesuffix(".png").rstrip()
        atlas(directory / f"{stem}.aseprite.json", image, 4, 9, 180, tags)


def main() -> None:
    build_deer()
    build_sheep()
    print("Generated Aseprite JSON atlases for deer idle/walk and all sheep variants.")


if __name__ == "__main__":
    main()
