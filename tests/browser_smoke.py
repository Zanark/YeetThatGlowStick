"""Optional Edge/Playwright smoke for a Pages URL or an exported Playables ZIP."""

import argparse
import json
import mimetypes
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile

from playwright.sync_api import expect, sync_playwright

SDK = "https://www.youtube.com/game_api/v1"
SUITE = "https://developers.google.com/youtube/gaming/playables/test_suite"
LOCAL = "http://127.0.0.1:8420/index.html"
FIXED_ROUTE = """
window.endlessSeed = false;
const random = Math.random;
Math.random = () => endlessSeed ? 123 / 4294967296 : random();
"""
MIME = {".mjs": "text/javascript"}
CSP = (
    "default-src 'none'; script-src 'self' https://www.youtube.com/game_api/v1 "
    "https://www.youtube.com/game_api/v1/; style-src 'self'; img-src 'self' blob: data:; "
    "connect-src 'none'; object-src 'none'; base-uri 'self'; "
    "sandbox allow-pointer-lock allow-same-origin allow-scripts"
)
AUDIO_PROBE = """
window.endlessAudio = { tones: 0, levels: [] };
const oldTone = OscillatorNode.prototype.start;
OscillatorNode.prototype.start = function(...args) {
    endlessAudio.tones++;
    return oldTone.apply(this, args);
};
const oldGain = AudioParam.prototype.setValueAtTime;
AudioParam.prototype.setValueAtTime = function(value, time) {
    if (value === 0 || value >= 0.15) endlessAudio.levels.push(value);
    return oldGain.call(this, value, time);
};
"""
MOCK = (
    AUDIO_PROBE
    + """
window.endlessHost = {
    events: [], saved: [], calls: {}, storage: 0, draws: 0, menuDraws: 0, audio: true
};
for (const name of ["getItem","setItem"]) {
    Storage.prototype[name] = () => { endlessHost.storage++; throw Error("Browser storage used"); };
}
const oldDraw = CanvasRenderingContext2D.prototype.drawImage;
CanvasRenderingContext2D.prototype.drawImage = function(...args) {
    if (this.canvas.id === "game") endlessHost.draws++;
    if (this.canvas.id === "title-art") endlessHost.menuDraws++;
    return oldDraw.apply(this, args);
};
window.ytgame = {
    IN_PLAYABLES_ENV: true,
    game: {
        firstFrameReady() { endlessHost.events.push("loading"); },
        loadData() { return new Promise(resolve => { endlessHost.finishLoad = resolve; }); },
        async saveData(data) { endlessHost.saved.push(JSON.parse(data)); },
        gameReady() {
            if (!document.querySelector("#playables-loading").hidden || document.querySelector("#cabinet").inert)
                throw Error("readiness too early");
            endlessHost.events.push("ready");
        },
    },
    system: {
        isAudioEnabled: () => endlessHost.audio,
        onAudioEnabledChange(cb) { endlessHost.calls.audio = cb; },
        onPause(cb) { endlessHost.calls.pause = cb; },
        onResume(cb) { endlessHost.calls.resume = cb; },
    },
    health: { logError: () => endlessHost.events.push("error") },
};
"""
)


def routes(context, zip_file, mock):
    with ZipFile(zip_file) as package:
        payload = {name: package.read(name) for name in package.namelist()}

    def serve(route):
        path = urlsplit(route.request.url).path.rsplit("/", 1)[-1]
        assert path in payload, path
        content_type = MIME.get(Path(path).suffix) or mimetypes.guess_type(path)[0]
        headers = {"Content-Security-Policy": CSP} if path == "index.html" else {}
        route.fulfill(body=payload[path], content_type=content_type, headers=headers)

    context.route(LOCAL.rsplit("/", 1)[0] + "/**", serve)
    if mock:
        context.route(
            SDK, lambda route: route.fulfill(body=MOCK, content_type="text/javascript")
        )


def choose(page, mode, touch=False):
    choice = page.locator(f'input[name=difficulty][value="{mode}"]')
    if touch:
        choice.tap()
    else:
        choice.check()
    expect(choice).to_be_checked()


def press(page, selector, touch=False):
    item = page.locator(selector)
    item.tap() if touch else item.click()


def canvas_input(page, x, rise, touch):
    canvas = page.locator("#game")
    box = canvas.bounding_box()
    width, height = canvas.evaluate("c => [c.width, c.height]")
    segment = 0.24 if height < 180 else 0.34
    (canvas.tap if touch else canvas.click)(
        position={
            "x": box["width"] * x / width,
            "y": box["height"] * (1 - segment - rise / height),
        }
    )


def jump(page, x, rise, touch):
    if touch:
        canvas_input(page, x, rise, True)
    else:
        page.keyboard.press("Space")


def opening(page, touch=False, lock=True):
    expect(page.locator("#score")).to_have_text("0")
    jump(page, 121, 71, touch)
    expect(page.locator("#score")).to_have_text("1")
    if not lock:
        return
    page.wait_for_timeout(820)
    jump(page, 181, 72, touch)
    expect(page.locator("#score")).to_have_text("2")
    page.wait_for_timeout(820)
    expect(page.locator("#run-coins")).to_have_text("2")
    if touch:
        jump(page, 248, 86, True)
    else:
        page.keyboard.press("KeyX")
    page.wait_for_timeout(900)
    jump(page, 248, 28, touch)
    expect(page.locator("#score")).to_have_text("3")


def default_menu(page):
    expect(page.locator("#main-menu")).to_be_visible()
    expect(page.locator("#hud")).to_be_hidden()
    expect(page.locator('[name="difficulty"][value="normal"]')).to_be_checked()


def check_menu(page, touch=False, host=False):
    default_menu(page)
    press(page, "#open-settings", touch)
    expect(page.locator("#settings")).to_be_visible()
    expect(page.locator("#difficulty")).to_be_hidden()
    if host:
        expect(page.locator("#volume-row")).to_be_hidden()
        expect(page.locator("#host-audio")).to_be_visible()
    else:
        expect(page.locator("#volume-row")).to_be_visible()
        page.locator("#volume").fill("35")
        page.locator("#volume").dispatch_event("change")
        expect(page.locator("#volume-value")).to_have_text("35%")
    press(page, "#reduce-motion", touch)
    press(page, "#show-hints", touch)
    expect(page.locator("#reduce-motion")).to_be_checked()
    expect(page.locator("#show-hints")).not_to_be_checked()
    press(page, "#settings-back", touch)
    press(page, "#open-help", touch)
    expect(page.locator("#how-to")).to_be_visible()
    press(page, "#help-back", touch)


def check_run_menu(page, touch=False, mode="easy"):
    choose(page, mode, touch)
    press(page, "#start-run", touch)
    assert page.locator("button:visible").count() == 0
    expect(page.locator("#difficulty")).to_be_hidden()
    expect(page.locator("#hud")).to_be_visible()
    expect(page.locator("#tip")).to_have_text("")
    press(page, "#score-readout", touch)
    expect(page.locator("#overlay-title")).to_have_text("Climb paused")
    expect(page.locator("#difficulty")).to_be_hidden()
    expect(page.locator("#settings")).to_be_hidden()
    expect(page.locator("#summary")).to_contain_text(mode)
    press(page, "#back-to-menu", touch)
    expect(page.locator("#abandon")).to_be_visible()
    expect(page.locator("#difficulty")).to_be_hidden()
    press(page, "#keep-climbing", touch)
    press(page, "#continue-run", touch)
    expect(page.locator("#overlay")).to_be_hidden()


def check_rail_timing(page):
    choose(page, "normal", True)
    page.evaluate("endlessSeed = true")
    page.locator("#start-run").tap()
    opening(page, True)
    expect(page.locator("#charge")).to_have_text("95%")
    page.wait_for_timeout(850)
    rail = page.evaluate("""async () => {
        const root = new URL('./', location.href);
        const { Climb } = await import(new URL('engine.mjs', root));
        const run = new Climb('normal', 123);
        return run.platforms[4];
    }""")
    assert rail["motion"], rail
    canvas = page.locator("#game")
    read = """(c, rail) => {
        const h = c.height;
        const y = Math.round(h * .66 - (rail.y - 217)) + 8;
        return [...c.getContext("2d").getImageData(0, y, c.width, 1).data]
            .reduce((hash, byte) => ((hash << 5) - hash + byte) | 0, 0);
    }"""
    old = canvas.evaluate(read, rail)
    page.wait_for_timeout(240)
    assert canvas.evaluate(read, rail) != old, "a visible rail did not move"
    page.locator("#score-readout").tap()
    page.wait_for_timeout(180)
    parked = canvas.evaluate(read, rail)
    page.wait_for_timeout(300)
    assert canvas.evaluate(read, rail) == parked, "rail moved while paused"
    page.locator("#continue-run").tap()
    box = canvas.bounding_box()
    w = canvas.evaluate("c => c.width")
    canvas.tap(position={"x": box["width"] * 30 / w, "y": box["height"] * 0.45})
    page.wait_for_timeout(900)
    assert page.locator("#score").inner_text() == "3", (
        "the fourth ledge should not award a blind far-left jump"
    )
    page.locator("#score-readout").tap()
    page.locator("#back-to-menu").tap()
    page.locator("#end-run").tap()
    page.locator("#start-run").tap()
    opening(page, True)
    page.wait_for_timeout(600)
    jump(page, rail["motion"]["center"], 28, True)
    expect(page.locator("#score")).to_have_text("4", timeout=4000)
    expect(page.locator("#best")).to_have_text("4")


def check_locker(page, touch=False):
    press(page, "#open-locker", touch)
    expect(page.locator("#wallet")).to_have_text("2")
    expect(page.locator("#coin-best")).to_have_text("2")
    expect(page.locator('[data-skin="mint"]')).to_have_attribute(
        "aria-disabled", "true"
    )
    press(page, "#locker-back", touch)
    choose(page, "easy", touch)
    press(page, "#start-run", touch)
    opening(page, touch)
    press(page, "#score-readout", touch)
    press(page, "#back-to-menu", touch)
    press(page, "#end-run", touch)
    press(page, "#open-locker", touch)
    expect(page.locator("#wallet")).to_have_text("4")
    expect(page.locator('[data-skin="rust"]')).to_have_attribute(
        "aria-disabled", "true"
    )
    press(page, '[data-skin="mint"]', touch)
    expect(page.locator('[data-skin="mint"]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#wallet")).to_have_text("1")
    press(page, "#locker-back", touch)
    choose(page, "easy", touch)
    press(page, "#start-run", touch)
    opening(page, touch)
    expect(page.locator("#run-coins")).to_have_text("2")
    press(page, "#score-readout", touch)
    press(page, "#back-to-menu", touch)
    press(page, "#end-run", touch)
    press(page, "#open-locker", touch)
    press(page, "#stick-tab", touch)
    press(page, '[data-skin="blue"]', touch)
    expect(page.locator("#wallet")).to_have_text("0")
    expect(page.locator('[data-skin="blue"]')).to_have_attribute("aria-pressed", "true")
    page.wait_for_function(
        """() => {
        const channels = document.querySelector('#title-art').getContext('2d').getImageData(300, 90, 126, 60).data;
        let helmet = false, stick = false;
        for (let i = 0; i < channels.length; i += 4) {
            const [r,g,b] = channels.slice(i,i+3);
            helmet ||= r === 178 && g === 235 && b === 214 || r === 107 && g === 201 && b === 166;
            stick ||= r === 230 && g === 244 && b === 255;
        }
        return helmet && stick;
    }""",
        timeout=4000,
    )
    page.reload(wait_until="load")
    default_menu(page)
    press(page, "#open-locker", touch)
    expect(page.locator('[data-skin="mint"]')).to_have_attribute("aria-pressed", "true")
    press(page, "#stick-tab", touch)
    expect(page.locator('[data-skin="blue"]')).to_have_attribute("aria-pressed", "true")
    expect(page.locator("#wallet")).to_have_text("0")
    press(page, "#locker-back", touch)


def check_pickup(page, touch=False):
    choose(page, "normal", touch)
    press(page, "#start-run", touch)
    jump(page, 121, 71, touch)
    expect(page.locator("#score")).to_have_text("1")
    page.wait_for_timeout(820)
    jump(page, 181, 72, touch)
    expect(page.locator("#score")).to_have_text("2")
    page.wait_for_timeout(820)
    if touch:
        canvas_input(page, 248, 86, True)
    else:
        page.keyboard.press("KeyX")
    page.wait_for_timeout(900)
    canvas = page.locator("#game")
    blue_core = """(c, [y, x, above, width, height]) => {
        const h=c.height; const row=Math.round(h*.66-y);
        const pixels=c.getContext('2d').getImageData(x,row-above,width,height).data;
        for (let i=0; i<pixels.length; i+=4) {
            if (pixels[i]===230 && pixels[i+1]===244 && pixels[i+2]===255) return true;
        }
        return false;
    }"""
    remote_socket = [87, 239, 2, 18, 5]
    nearby_socket = [13, 239, 2, 18, 5]
    held_area = [13, 238, 21, 50, 17]
    assert canvas.evaluate(blue_core, remote_socket)
    if touch:
        canvas_input(page, 248, 87, True)
    else:
        page.keyboard.press("KeyE")
    page.wait_for_timeout(420)
    assert canvas.evaluate(blue_core, remote_socket), (
        "pickup from below moved the resting glowstick"
    )
    if not touch:
        page.keyboard.down("KeyD")
        page.wait_for_timeout(240)
        page.keyboard.up("KeyD")
    jump(page, 248, 28, touch)
    expect(page.locator("#score")).to_have_text("3")
    page.wait_for_timeout(800)
    assert canvas.evaluate(blue_core, nearby_socket)
    if touch:
        canvas_input(page, 248, 13, True)
    else:
        page.keyboard.press("KeyE")
    page.wait_for_timeout(150)
    assert not canvas.evaluate(blue_core, nearby_socket) and canvas.evaluate(
        blue_core, held_area
    ), "the nearby pickup did not move the glowstick into hand"
    press(page, "#score-readout", touch)
    press(page, "#back-to-menu", touch)
    press(page, "#end-run", touch)


def pages(browser, url):
    for touch, viewport in ((False, (1000, 720)), (True, (390, 720))):
        context = browser.new_context(
            viewport=dict(zip(("width", "height"), viewport)),
            has_touch=touch,
            is_mobile=touch,
        )
        context.add_init_script(AUDIO_PROBE)
        context.add_init_script(FIXED_ROUTE)
        page = context.new_page()
        errors, outside = [], []
        page.on("pageerror", lambda error, log=errors: log.append(str(error)))
        origin = urlsplit(url).netloc
        page.on(
            "request",
            lambda req, log=outside, host=origin: (
                log.append(req.url) if urlsplit(req.url).netloc != host else None
            ),
        )
        page.goto(url, wait_until="load")
        default_menu(page)
        if not touch:
            assert page.evaluate("endlessAudio.tones") == 0, (
                "Autoplay before user interaction"
            )
        check_menu(page, touch)
        page.wait_for_function("endlessAudio.tones > 0")
        assert page.evaluate("endlessAudio.levels.includes(.35)")
        check_run_menu(page, touch)
        opening(page, touch)
        expect(page.locator("#best")).to_have_text("3")
        press(page, "#score-readout", touch)
        press(page, "#back-to-menu", touch)
        press(page, "#end-run", touch)
        expect(page.locator("#difficulty")).to_be_visible()
        page.reload(wait_until="load")
        default_menu(page)
        press(page, "#open-settings", touch)
        expect(page.locator("#volume")).to_have_value("35")
        expect(page.locator("#reduce-motion")).to_be_checked()
        expect(page.locator("#show-hints")).not_to_be_checked()
        press(page, "#settings-back", touch)
        choose(page, "easy", touch)
        expect(page.locator("#menu-best")).to_have_text("3")
        check_locker(page, touch)
        check_pickup(page, touch)
        if touch:
            check_rail_timing(page)
        assert not errors and not outside, (errors, outside)
        print(
            "Pages",
            viewport,
            "touch" if touch else "keyboard",
            "settings, nearby pickup, coins, skins and save reload passed",
            flush=True,
        )
        context.close()


def playables_mock(browser, zip_file, proof=None):
    sizes = (
        (960, 270),
        (912, 256),
        (540, 170),
        (250, 220),
        (270, 960),
        (252, 588),
        (390, 720),
        (384, 512),
        (400, 400),
        (512, 384),
        (640, 360),
        (840, 360),
    )
    for width, height in sizes:
        context = browser.new_context(
            viewport={"width": width, "height": height}, has_touch=True, is_mobile=True
        )
        routes(context, zip_file, True)
        page = context.new_page()
        errors, outside = [], []
        page.on("pageerror", lambda error, log=errors: log.append(str(error)))
        page.on(
            "request",
            lambda req, log=outside: (
                log.append(req.url)
                if req.url != SDK and not req.url.startswith(LOCAL.rsplit("/", 1)[0])
                else None
            ),
        )
        page.goto(LOCAL)
        page.wait_for_function("() => typeof endlessHost.finishLoad === 'function'")
        expect(page.locator("#playables-loading")).to_be_visible()
        page.evaluate(
            'endlessHost.calls.pause(); endlessHost.finishLoad(\'{"version":2,"scores":{"normal":9,"hard":17,"easy":1},"difficulty":"hard"}\')'
        )
        page.wait_for_timeout(260)
        assert page.evaluate(
            "endlessHost.events.join(',') === 'loading' && endlessHost.menuDraws === 0"
        )
        page.evaluate("endlessHost.calls.resume()")
        expect(page.locator("#playables-loading")).to_be_hidden()
        default_menu(page)
        expect(page.locator("#menu-best")).to_have_text("9")
        assert page.evaluate("endlessHost.events.join(',') === 'loading,ready'")
        page.wait_for_function("endlessHost.menuDraws > 2")
        page.evaluate(
            "endlessHost.calls.pause(); window.parked = endlessHost.menuDraws"
        )
        page.wait_for_timeout(280)
        assert page.evaluate(
            "endlessHost.menuDraws === parked && document.querySelector('#cabinet').inert"
        )
        page.evaluate("endlessHost.calls.resume()")
        page.wait_for_function("endlessHost.menuDraws > parked")
        if proof and (width, height) == (390, 720):
            page.screenshot(path=str(proof))
        check_menu(page, True, host=True)
        page.wait_for_timeout(180)
        page.evaluate("window.parked = endlessHost.menuDraws")
        page.wait_for_timeout(340)
        assert page.evaluate("endlessHost.menuDraws === parked")
        check_run_menu(
            page, True, mode="hard" if (width, height) == (540, 170) else "easy"
        )
        opening(page, True, lock=width >= 270 and height >= 240)
        saved_score = 3 if width >= 270 and height >= 240 else 1
        page.wait_for_function(
            "endlessHost.saved.some(s => s.settings.reduceMotion && !s.settings.hints)"
        )
        if saved_score == 3:
            page.wait_for_function(
                "endlessHost.saved.some(s => s.scores.easy === 3 && s.locker.coins === 2)"
            )
        page.evaluate("endlessHost.calls.pause(); window.parked = endlessHost.draws")
        page.set_viewport_size({"width": height, "height": width})
        page.wait_for_timeout(300)
        assert page.evaluate(
            "endlessHost.draws === parked && endlessHost.storage === 0"
        )
        page.evaluate("endlessHost.calls.resume()")
        page.wait_for_function("endlessHost.draws > parked")
        expect(page.locator("#score")).to_have_text(str(saved_score))
        assert page.evaluate(
            "document.dispatchEvent(new KeyboardEvent('keydown',{code:'Escape',cancelable:true,bubbles:true}))"
        )
        assert not errors and not outside, (errors, outside)
        print(
            "SDK mock",
            width,
            height,
            "menu, host pause, resize, touch and cloud passed",
            flush=True,
        )
        context.close()


def official(browser, zip_file, proof=None):
    context = browser.new_context(viewport={"width": 1400, "height": 1040})
    routes(context, zip_file, False)
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(SUITE, wait_until="domcontentloaded")
    page.locator("#url-input").fill(LOCAL)
    page.locator("#refresh-button").click()
    frame = page.frame_locator("#playable-iframe")
    expect(frame.locator("#game")).to_be_attached(timeout=30000)
    expect(frame.locator("#playables-loading")).to_be_hidden(timeout=30000)
    default_menu(frame)
    expect(frame.locator("#menu-best")).to_have_text("0")
    sdk = frame.locator("main").evaluate(
        "() => ({active: ytgame.IN_PLAYABLES_ENV, version: ytgame.SDK_VERSION})"
    )
    assert sdk["active"], sdk
    frame.locator("#start-run").click()
    for attempt in range(2):
        canvas_input(frame, 121, 71, False)
        expect(frame.locator("#score")).to_have_text("1")
        page.wait_for_timeout(820)
        canvas_input(frame, 181, 72, False)
        expect(frame.locator("#score")).to_have_text("2")
        expect(frame.locator("#run-coins")).to_have_text("2")
        frame.locator("#score-readout").click()
        frame.locator("#back-to-menu").click()
        frame.locator("#end-run").click()
        if attempt == 0:
            frame.locator("#start-run").click()
    frame.locator("#open-locker").click()
    frame.locator('[data-skin="mint"]').click()
    expect(frame.locator('[data-skin="mint"]')).to_have_attribute(
        "aria-pressed", "true"
    )
    expect(frame.locator("#wallet")).to_have_text("1")
    expected = {
        "version": 4,
        "scores": {"easy": 0, "normal": 2, "hard": 0},
        "settings": {"volume": 70, "reduceMotion": False, "hints": True},
        "locker": {
            "coins": 1,
            "best": 2,
            "unlocked": {"helmet": ["standard", "mint"], "stick": ["standard"]},
            "equipped": {"helmet": "mint", "stick": "standard"},
        },
    }
    lines = {
        "load": "Load time of ",
        "bundle": "Initial bundle size of ",
        "ready": "gameReady successfully called.",
        "save": "Save data size of ",
        "record": "Saved data: " + json.dumps(expected, separators=(",", ":")),
    }
    for name, text in lines.items():
        line = page.get_by_text(text, exact=False).last
        expect(line).to_be_visible()
        print("Official", name + ":", line.inner_text(), flush=True)
    if proof:
        page.screenshot(path=str(proof))
    page.locator("#pause-button").click()
    assert frame.locator("#cabinet").evaluate("el => el.inert")
    page.locator("#pause-button").click()
    assert not frame.locator("#cabinet").evaluate("el => el.inert")
    before = frame.locator("main").evaluate("() => ytgame.system.isAudioEnabled()")
    page.locator("#audio-button").click()
    assert (
        frame.locator("main").evaluate("() => ytgame.system.isAudioEnabled()") != before
    )
    page.locator("#refresh-button").click()
    expect(frame.locator("#game")).to_be_attached(timeout=30000)
    expect(frame.locator("#playables-loading")).to_be_hidden(timeout=30000)
    default_menu(frame)
    expect(frame.locator("#menu-best")).to_have_text("2")
    frame.locator("#open-locker").click()
    expect(frame.locator('[data-skin="mint"]')).to_have_attribute(
        "aria-pressed", "true"
    )
    expect(frame.locator("#coin-best")).to_have_text("2")
    assert not errors, errors
    print(
        "Official SDK",
        sdk["version"],
        "host pause, mute, coin banking, equipped helmet and cloud reload passed",
        flush=True,
    )
    context.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--web-url")
    source.add_argument("--playables-zip", type=Path)
    parser.add_argument("--official", action="store_true")
    parser.add_argument("--proof", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True)
        if args.web_url:
            pages(browser, args.web_url)
        elif args.official:
            official(browser, args.playables_zip, args.proof)
        else:
            playables_mock(browser, args.playables_zip, args.proof)
        browser.close()


if __name__ == "__main__":
    main()
