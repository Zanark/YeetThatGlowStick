"""Make text-free listing art from the Endless runtime sprite atlas."""

import argparse
import math
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]


def cover(atlas):
    size = 320, 180
    scene = Image.new("RGBA", size, "#192c31")
    paint = ImageDraw.Draw(scene)
    for row, top in enumerate(range(-8, 180, 16)):
        for col, left in enumerate(range(-28 + row % 2 * 24, 319, 48)):
            shade = ("#263e43", "#2a4246", "#21393f")[(row * 7 + col * 11) % 3]
            paint.rectangle((left, top, left + 45, top + 13), fill=shade)
            paint.line((left + 2, top + 1, left + 43, top + 1), fill="#344c50")
            paint.line((left + 1, top + 12, left + 44, top + 12), fill="#1b3037")

    for x, y, width, frame in ((58, 144, 111, 0), (173, 91, 87, 1), (212, 38, 87, 2)):
        src = ((0, 48), (0, 40), (3, 45))[frame]
        top = 32 + 24 * frame
        sprite = atlas.crop((src[0], top + 4, src[1], top + 24))
        scene.alpha_composite(
            sprite.resize((width, 33), Image.Resampling.NEAREST), (x, y)
        )
        color = ("#84d2ae", "#ffc68c", "#bdd0ed")[frame]
        paint.rectangle((x, y, x + width - 1, y + 1), fill=color)
        for bolt in range(x + 7, x + width - 3, 14):
            paint.rectangle((bolt, y + 3, bolt + 1, y + 5), fill=color)

    torch_x, torch_y = 178, 70
    colors = scene.load()
    for y in range(size[1]):
        for x in range(size[0]):
            distance = math.hypot(x - torch_x, y - torch_y)
            local = math.hypot(x - 137, y - 121)
            light = min(
                1, max(0, 1 - distance / 123) ** 1.65 + max(0, 1 - local / 79) ** 1.4
            )
            r, g, b, _ = colors[x, y]
            colors[x, y] = (
                round(r * (0.25 + 0.74 * light) + 2),
                round(g * (0.24 + 0.9 * light) + 5),
                round(b * (0.28 + 0.72 * light) + 7),
                255,
            )

    glow = Image.new("RGBA", size)
    glow_paint = ImageDraw.Draw(glow)
    for radius in range(27, 0, -1):
        glow_paint.ellipse(
            (torch_x - radius, torch_y - radius, torch_x + radius, torch_y + radius),
            fill=(91, 240, 166, round(103 * (1 - radius / 28) ** 2.2)),
        )
    scene.alpha_composite(glow)
    paint.line((169, 79, 187, 60), fill="#72dca5", width=5)
    paint.line((170, 78, 186, 61), fill="#ddffdf", width=2)
    for x, y in ((154, 99), (159, 90), (166, 84), (192, 58), (198, 51)):
        paint.rectangle((x, y, x + 1, y + 1), fill="#79bba5")
    scene.alpha_composite(
        atlas.crop((288, 0, 320, 32)).resize((64, 64), Image.Resampling.NEAREST),
        (104, 82),
    )
    return scene.convert("RGB")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    with Image.open(ROOT / "docs" / "atlas.png") as atlas:
        art = cover(atlas)
    variants = (
        ("Endless-Thumbnail-16x9", (0, 0, 320, 180), (1280, 720)),
        ("Endless-Thumbnail-1x1", (70, 0, 250, 180), (800, 800)),
        ("Endless-Thumbnail-4x5", (89, 0, 233, 180), (720, 900)),
        ("Endless-Thumbnail-9x16", (110, 0, 212, 180), (720, 1280)),
    )
    for name, box, dimensions in variants:
        with (args.output / (name + ".png")).open("xb") as out:
            art.crop(box).resize(dimensions, Image.Resampling.NEAREST).save(
                out, format="PNG", optimize=True
            )


if __name__ == "__main__":
    main()
