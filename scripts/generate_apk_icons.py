"""Generate crisp Deep-Space Observatory Android launcher icons (pure Python PNG, zero extra deps)."""

import math
import struct
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RES_DIR = ROOT / "frontend" / "android" / "app" / "src" / "main" / "res"


def _write_png(path: Path, w: int, h: int, rgba_rows: list[bytes]) -> None:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    raw = b"".join(b"\x00" + row for row in rgba_rows)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(png)


def _render_icon(size: int, round_mask: bool = False) -> list[bytes]:
    rows: list[bytes] = []
    cx = cy = (size - 1) / 2.0
    r_max = size * 0.5
    for y in range(size):
        row = bytearray(size * 4)
        ny = (y - cy) / r_max  # -1..1
        for x in range(size):
            nx = (x - cx) / r_max
            dist = math.hypot(nx, ny)
            alpha = 255
            if round_mask and dist > 0.98:
                alpha = 0
            elif round_mask and dist > 0.94:
                alpha = int(255 * (0.98 - dist) / 0.04)

            # Deep space obsidian radial background + subtle cyan nebula
            neb = max(0.0, 1.0 - dist * 1.05)
            r = 6 + neb * 14
            g = 11 + neb * 28
            b = 25 + neb * 55

            # Glowing cyan orbital ellipse tilted at -28 deg
            ang = math.radians(-28)
            rx = nx * math.cos(ang) - ny * math.sin(ang)
            ry = (nx * math.sin(ang) + ny * math.cos(ang)) * 2.15
            orb = abs(math.hypot(rx, ry) - 0.66)
            if orb < 0.095:
                glow = (1.0 - orb / 0.095) ** 1.6
                r += glow * 40
                g += glow * 210
                b += glow * 245

            # Primary flame-red SSQ sphere (top-left)
            d1 = math.hypot(nx + 0.16, ny + 0.12)
            if d1 < 0.34:
                t = 1.0 - d1 / 0.34
                hi = max(0.0, 1.0 - math.hypot(nx + 0.27, ny + 0.23) / 0.24)
                r = 165 + t * 82 + hi * 65
                g = 22 + t * 44 + hi * 115
                b = 62 + t * 45 + hi * 110

            # Secondary electric-blue/gold sphere (bottom-right)
            d2 = math.hypot(nx - 0.26, ny - 0.20)
            if d2 < 0.24:
                t = 1.0 - d2 / 0.24
                hi = max(0.0, 1.0 - math.hypot(nx - 0.19, ny - 0.13) / 0.17)
                r = 25 + t * 42 + hi * 130
                g = 115 + t * 88 + hi * 120
                b = 200 + t * 55 + hi * 55

            # Tiny amber star accent (top-right)
            d3 = math.hypot(nx - 0.36, ny + 0.34)
            if d3 < 0.085:
                t = 1.0 - d3 / 0.085
                r = r * (1 - t) + 251 * t
                g = g * (1 - t) + 191 * t
                b = b * (1 - t) + 36 * t

            idx = x * 4
            row[idx] = max(0, min(255, int(r)))
            row[idx + 1] = max(0, min(255, int(g)))
            row[idx + 2] = max(0, min(255, int(b)))
            row[idx + 3] = alpha
        rows.append(bytes(row))
    return rows


def main() -> None:
    if not RES_DIR.exists():
        print(f"Android res dir not ready yet: {RES_DIR}")
        return
    densities = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }
    for folder, px in densities.items():
        sq = _render_icon(px, round_mask=False)
        rd = _render_icon(px, round_mask=True)
        _write_png(RES_DIR / folder / "ic_launcher.png", px, px, sq)
        _write_png(RES_DIR / folder / "ic_launcher_foreground.png", px, px, rd)
        _write_png(RES_DIR / folder / "ic_launcher_round.png", px, px, rd)
    print("[Icons] Generated crisp Deep-Space Observatory Android icons across all densities!")


if __name__ == "__main__":
    main()
