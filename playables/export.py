"""Make the YouTube Playables ZIP without altering Pages or Android assets."""

import argparse
import re
from hashlib import sha256
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SDK = '<script src="https://www.youtube.com/game_api/v1"></script>'
PAGES_FILES = (
    "atlas.png",
    "engine.mjs",
    "game.mjs",
    "icon.svg",
    "index.html",
    "style.css",
    "view.mjs",
)
PLAYABLES_FILES = ("bootstrap.mjs", "cloud.mjs")


def write_zip(output: Path):
    payload = {
        name: (ROOT / "docs" / name).read_bytes()
        if name == "atlas.png"
        else (ROOT / "docs" / name).read_text(encoding="utf-8").encode()
        for name in PAGES_FILES
    }
    payload.update(
        {
            name: (ROOT / "playables" / name).read_text(encoding="utf-8").encode()
            for name in PLAYABLES_FILES
        }
    )
    runtime, marker, _ = (
        payload["game.mjs"]
        .decode()
        .partition("\n// Browser and Android entry; excluded from the YouTube build.")
    )
    if not marker or "localStorage" in runtime or "visibilitychange" in runtime:
        raise ValueError("Expected an independent browser entry")
    payload["game.mjs"] = (
        runtime.replace(
            "BEST_KEY, Climb, STEP, pullVelocity, recordStore",
            "Climb, STEP, pullVelocity",
        )
        + "\n"
    ).encode()
    html = payload["index.html"].decode()
    html = html.replace('<html lang="en">', '<html lang="en" data-playables>', 1)
    html = html.replace(
        "default-src 'self'; connect-src 'none'",
        "default-src 'self'; script-src 'self' https://www.youtube.com; connect-src 'none'",
        1,
    )
    html = html.replace(
        'aria-label="Pause game" aria-expanded="false" aria-controls="overlay">&#x2161;',
        'aria-label="Pause game" aria-expanded="false" aria-controls="overlay">Pause',
        1,
    )
    html = html.replace('<script type="module" src="./game.mjs"></script>', SDK, 1)
    html = html.replace(
        '<main class="cabinet" id="cabinet">',
        '<p id="playables-loading" role="status">Loading Endless...</p>\n'
        '  <main class="cabinet" id="cabinet" inert>',
        1,
    )
    html = html.replace(
        "</body>", '  <script type="module" src="./bootstrap.mjs"></script>\n</body>', 1
    )
    html = html.replace(
        ">Best scores are temporary in this browser.<",
        ">Best scores are unavailable for this session.<",
        1,
    )
    if (
        [part.split("</script>", 1)[0] for part in html.split("<script")[1:]]
        != [
            SDK.removeprefix("<script").split("</script>", 1)[0],
            ' type="module" src="./bootstrap.mjs">',
        ]
        or "data-playables" not in html
        or 'id="playables-loading"' not in html
    ):
        raise ValueError(
            "Pages template changed: adapt the Playables shell before exporting"
        )
    payload["index.html"] = html.encode()
    if not 0 < len(payload) <= 8000 or sum(map(len, payload.values())) >= 15 * 2**20:
        raise ValueError("Unexpected Playables initial bundle size")
    with ZipFile(output, mode="x") as package:
        for name, content in sorted(payload.items()):
            if not re.fullmatch(r"[A-Za-z0-9._-]+", name) or len(content) >= 30 * 2**20:
                raise ValueError(f"Invalid Playables member: {name}")
            info = ZipInfo(name, date_time=(2020, 1, 1, 0, 0, 0))
            info.external_attr = 0o644 << 16
            package.writestr(info, content, compress_type=ZIP_DEFLATED, compresslevel=9)
    with ZipFile(output) as package:
        if (
            package.testzip() is not None
            or {name: package.read(name) for name in package.namelist()} != payload
        ):
            raise ValueError("Playables ZIP readback did not match its selected files")
    print(
        f"{output}: {len(payload)} files, {sum(map(len, payload.values()))} unpacked bytes, {output.stat().st_size} ZIP bytes"
    )
    print(f"SHA-256 {sha256(output.read_bytes()).hexdigest()}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.output.suffix != ".zip":
        parser.error("Choose a new .zip file")
    write_zip(args.output.resolve())
