"""Shrinks the photographed sky and surfaces to what the game needs.

    python tools/shrink-materials.py <folder with the originals>

Needs Pillow, NumPy and OpenCV. It writes to assets/look, which is in the repo,
so this only has to be run again to change something.

Everything is from Poly Haven (https://polyhaven.com), which gives its work away
under CC0. The originals are the 4K HDR of the sky and the 1K JPGs of the rest:

    kloofendal_48d_partly_cloudy_puresky   Greg Zaal and Jarod Guest
    asphalt_track                          Dimitrios Savva
    dry_ground_rocks                       Rob Tuytel
    sparse_grass, box_profile_metal_sheet  Amal Kumar
    concrete_wall_008                      Dario Barresi and Charlotte Baglioni
"""

import sys
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[2] / "assets" / "look"
# The brightest thing that sky.webp can hold. White paper in the sun is about 1.5.
# The game multiplies it back, so this has to match RANGE in src/sky.ts.
RANGE = 6.0
# In light.hdr the sun is cut off here. The game has a lamp of its own for it.
BRIGHTEST = 12.0

SURFACES = {
    "tarmac": ("asphalt_track", ["diff", "nor_gl"]),
    "earth": ("dry_ground_rocks", ["diff", "nor_gl"]),
    "grass": ("sparse_grass", ["diff"]),
    "concrete": ("concrete_wall_008", ["diff", "nor_gl"]),
    "sheet": ("box_profile_metal_sheet", ["nor_gl"]),
}
NAMES = {"diff": "", "nor_gl": "-bumps"}
# New tarmac is nearly black, which leaves too few shades. The sun bleaches it.
LIFT = {"tarmac": 6.5}


def surfaces(originals: Path):
    for name, (source, kinds) in SURFACES.items():
        for kind in kinds:
            image = Image.open(originals / source / f"{source}_{kind}_1k.jpg")
            image = image.convert("RGB")
            if kind == "diff" and name in LIFT:
                share = LIFT[name] ** (1 / 2.2)
                image = image.point(lambda level, share=share: min(level * share, 255))
            target = OUT / f"{name}{NAMES[kind]}.webp"
            image.save(target, quality=86 if kind == "nor_gl" else 80, method=6)
            mean = np.asarray(image, dtype=np.float32).mean(axis=(0, 1)) / 255
            size = target.stat().st_size // 1024
            print(f"{target.name}: {size} kB, mean {mean.round(3)}")


def sky(originals: Path):
    source = "kloofendal_48d_partly_cloudy_puresky"
    path = originals / source / f"{source}_4k.hdr"
    light = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)[:, :, ::-1].astype(np.float64)
    high, wide, _ = light.shape
    # How much of the sky each pixel covers: rows get shorter towards the top.
    rise = (0.5 - (np.arange(high) + 0.5) / high) * np.pi
    turn = ((np.arange(wide) + 0.5) / wide) * 2 * np.pi
    cover = np.cos(rise)[:, None] * (np.pi / high) * (2 * np.pi / wide)

    strength = light.sum(axis=2)
    bright = strength > strength.max() * 0.02
    bright[high // 2 :] = False
    ways = np.stack(
        [
            np.cos(rise)[:, None] * np.cos(turn)[None],
            -np.cos(rise)[:, None] * np.sin(turn)[None],
            np.broadcast_to(np.sin(rise)[:, None], (high, wide)),
        ],
        axis=2,
    )
    sun = (ways * (strength * bright * cover)[:, :, None]).sum(axis=(0, 1))
    sun /= np.linalg.norm(sun)
    height, bearing = np.degrees(np.arcsin(sun[2])), np.arctan2(sun[1], sun[0])
    straight = (light * (bright * cover)[:, :, None]).sum(axis=(0, 1))
    up = np.clip(ways[:, :, 2], 0, None)
    around = (light * (~bright * cover * up)[:, :, None]).sum(axis=(0, 1))
    print(f"sun {height:.1f} degrees up, bearing {bearing:.4f} rad")
    print(f"light from the sun {straight.round(3)}, from the sky {around.round(3)}")
    print("horizon", light[int(high * 0.485) : high // 2].mean(axis=(0, 1)).round(3))

    # The half above the ground, to be looked at.
    top = np.clip(light[: high // 2] / RANGE, 0, 1)
    curved = np.where(top <= 0.0031308, top * 12.92, 1.055 * top ** (1 / 2.4) - 0.055)
    # A little noise hides the steps between 256 shades of blue.
    noise = np.random.default_rng(1).uniform(-0.5, 0.5, curved.shape)
    levels = np.clip(curved * 255 + noise + 0.5, 0, 255).astype(np.uint8)
    Image.fromarray(levels).save(OUT / "sky.webp", quality=97, method=6)

    # All of it, to light things with. Under the horizon it is sunlit tarmac.
    small = np.clip(light, 0, BRIGHTEST)
    small = cv2.resize(small, (512, 256), interpolation=cv2.INTER_AREA)
    albedo = np.array([0.125, 0.115, 0.1])
    small[128:] = albedo * (straight * sun[2] + around) / np.pi
    cv2.imwrite(str(OUT / "light.hdr"), small[:, :, ::-1].astype(np.float32))
    for name in ("sky.webp", "light.hdr"):
        print(f"{name}: {(OUT / name).stat().st_size // 1024} kB")


if __name__ == "__main__":
    folder = Path(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    surfaces(folder)
    sky(folder)
