#!/usr/bin/env python3
"""Compress one PNG for the single-HTML build only. Never writes to src/assets.

Parameters (chosen to get the optional single file under 12 MB without heavy
artefacts; design director allowed compression in this build only):
  - Adaptive / median-cut palette, 256 colours, Floyd–Steinberg dither.
  - Original alpha is kept (RGBA sources stay transparent).
  - Saved as PNG with compress_level=9 and optimize=True.
  - If the result is not smaller, the input is copied through unchanged.
"""
from __future__ import annotations

import shutil
import sys
from pathlib import Path

from PIL import Image


def compress(src: Path, dest: Path) -> None:
    im = Image.open(src)
    if im.mode == 'RGBA':
        alpha = im.split()[3]
        pal = im.convert('RGB').quantize(
            colors=256,
            method=Image.Quantize.MEDIANCUT,
            dither=Image.Dither.FLOYDSTEINBERG,
        )
        out = pal.convert('RGBA')
        out.putalpha(alpha)
    elif im.mode == 'RGB':
        out = im.quantize(
            colors=256,
            method=Image.Quantize.MEDIANCUT,
            dither=Image.Dither.FLOYDSTEINBERG,
        )
    else:
        out = im
    dest.parent.mkdir(parents=True, exist_ok=True)
    out.save(dest, format='PNG', optimize=True, compress_level=9)
    if dest.stat().st_size >= src.stat().st_size:
        shutil.copyfile(src, dest)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit('usage: compress-png-for-single.py INPUT OUTPUT')
    compress(Path(sys.argv[1]), Path(sys.argv[2]))
