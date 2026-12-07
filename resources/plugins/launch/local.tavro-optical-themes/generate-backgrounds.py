"""Rebuild the original static optical wallpapers using only Python's standard library."""

import math
from pathlib import Path
import struct
import zlib


WIDTH, HEIGHT = 1280, 800
PALETTES = {
    "slate-night": ((16, 18, 24), (139, 166, 210)),
    "ember-night": ((23, 20, 16), (211, 182, 139)),
    "frost-day": ((242, 245, 250), (52, 91, 145)),
    "linen-day": ((248, 244, 236), (119, 88, 46)),
}


def chunk(kind, data):
    return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))


def render(background, tint):
    rows = bytearray()
    for y in range(HEIGHT):
        rows.append(0)
        ny = y / HEIGHT
        for x in range(WIDTH):
            nx = x / WIDTH
            glow = math.exp(-((nx - 0.82) ** 2 + (ny - 0.24) ** 2) * 7)
            facet = max(0, 1 - abs(nx * 0.85 + ny * 0.5 - 0.9) * 5)
            wash = min(0.19, 0.11 * glow + 0.055 * facet)
            rows.extend(round(a * (1 - wash) + b * wash) for a, b in zip(background, tint))
    header = struct.pack(">IIBBBBB", WIDTH, HEIGHT, 8, 2, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows, 9)) + chunk(b"IEND", b"")


def main():
    destination = Path(__file__).resolve().parent / "images"
    destination.mkdir(exist_ok=True)
    for name, colors in PALETTES.items():
        target = destination / f"{name}.png"
        target.write_bytes(render(*colors))
        print(f"{name}: {WIDTH}x{HEIGHT}, {target.stat().st_size} bytes")


if __name__ == "__main__":
    main()
