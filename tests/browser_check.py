"""Exercise the served and standalone diffusion viewer in Chromium."""

import gzip
import json
import os
import struct
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


class StaticHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


ROOT = Path(__file__).resolve().parents[1]
VIEWPORTS = [(1440, 900), (960, 780), (768, 1024), (390, 844)]
MENUS = {
    "layout": "layout-btn",
    "wl": "wl-caret",
    "annot": "annot-caret",
    "reset": "reset-caret",
    "patient": "patient-btn",
}
SERIES = {
    "flair": "FLAIR",
    "dec": "Color FA",
    "dwi": "DWI",
    "b0": "b0",
    "fa": "FA",
    "md": "MD",
    "ad": "AD",
    "rd": "RD",
}


def await_scan(page, case="05"):
    expect(page.locator("#mv-loading")).to_be_hidden(timeout=90_000)
    expect(page.locator("#mv-metrics-status")).to_have_text(
        f"sub-{case}", timeout=90_000
    )
    page.evaluate(
        "() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))"
    )


def viewport_hash(page, selector):
    return page.locator(selector).evaluate(
        "canvas => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(canvas.toDataURL()))))"
    )


def coords(page):
    return [page.locator("#" + name).inner_text() for name in ("ns", "nc", "na")]


def voxel(page):
    return tuple(int(label.split("/")[0]) - 1 for label in coords(page))


def open_menu(page, name):
    page.locator("#mv-" + MENUS[name]).click()
    menu = page.locator(f"#mv-{name}-menu")
    expect(menu).to_be_visible()
    return menu


def choose_layout(page, layout):
    open_menu(page, "layout").locator(f'[data-layout="{layout}"]').click()


def select_scan(page, case):
    open_menu(page, "patient").get_by_role(
        "button", name=f"sub-{case}", exact=False
    ).click()
    await_scan(page, case)


def center(locator):
    box = locator.bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


def drag(page, locator, dx, dy, button="left"):
    x, y = center(locator)
    page.mouse.move(x, y)
    page.mouse.down(button=button)
    page.mouse.move(x + dx, y + dy, steps=6)
    page.mouse.up(button=button)


def check_layout(page, width, height, screenshots):
    await_scan(page)
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
    expect(page.locator("#mv-tool-crosshairs")).to_have_attribute(
        "aria-pressed", "true"
    )
    expect(page.locator("#mv-stage")).to_have_class("mv-stage layout-multi_3d")
    expect(page.locator(".mv-pane:visible")).to_have_count(4)
    panes = page.locator(".mv-pane").evaluate_all(
        """nodes => nodes.map(n => {
            const r = n.getBoundingClientRect(); return [r.left, r.top, r.width, r.height];
        })"""
    )
    assert panes[0][0] == panes[2][0] < panes[1][0] == panes[3][0], panes
    assert panes[0][1] == panes[1][1] < panes[2][1] == panes[3][1], panes
    assert all(p[2] > 70 and p[3] > 70 for p in panes), panes
    assert page.locator(".mv-topbar").evaluate(
        """top => {
            const [a, b, c] = [...top.children].map(n => n.getBoundingClientRect());
            const overlap = (r, s) => r.left < s.right - 1 && s.left < r.right - 1
                && r.top < s.bottom - 1 && s.top < r.bottom - 1;
            return a.left < c.left && !overlap(a, b) && !overlap(b, c) && !overlap(a, c);
        }"""
    )
    expect(page.locator("#mv-methodology-btn")).to_contain_text("Methodology")
    assert page.locator("#mv-methodology-btn").evaluate(
        "el => getComputedStyle(el).backgroundColor === 'rgb(234, 179, 8)'"
    )
    assert page.locator(".mv-pane").evaluate_all(
        """panes => panes.every(p => {
            const a = p.querySelector('.mv-hud-tl').getBoundingClientRect();
            const b = p.querySelector('.mv-hud-tr').getBoundingClientRect();
            return a.right <= b.left + 1;
        })"""
    )
    if width in (960, 390):
        for name in MENUS:
            menu = open_menu(page, name)
            assert menu.evaluate(
                """m => {
                    const b = m.getBoundingClientRect();
                    return getComputedStyle(m).position === "fixed"
                        && b.left >= 7 && b.right <= innerWidth - 7
                        && b.top >= 7 && b.bottom <= innerHeight - 7;
                }"""
            ), name
            if name == "wl":
                assert "CT Lung" not in menu.inner_text()
                assert "High Contrast" in menu.inner_text()
            if name == "layout":
                page.screenshot(path=screenshots / f"layout-{width}.png")
            page.keyboard.press("Escape")
            expect(menu).to_be_hidden()
    for name in ("left", "right"):
        rail = page.locator(f"#mv-{name}-rail")
        stage = page.locator("#mv-stage").bounding_box()
        page.locator(f"#mv-{name}-collapse").click()
        assert "collapsed" in rail.get_attribute("class").split()
        axis, maximum = ("height", 37) if width <= 768 else ("width", 36)
        page.wait_for_function(
            "([id, axis, max]) => document.querySelector(id).getBoundingClientRect()[axis] <= max",
            arg=[f"#mv-{name}-rail", axis, maximum],
        )
        if width > 768:
            assert page.locator("#mv-stage").bounding_box()["width"] > stage["width"]
        rail.click(position={"x": 6, "y": 6})
        assert "collapsed" not in rail.get_attribute("class").split()
        page.wait_for_function(
            "([id, axis, max]) => document.querySelector(id).getBoundingClientRect()[axis] > max + 20",
            arg=[f"#mv-{name}-rail", axis, maximum],
        )
    page.evaluate("""async () => {
        await Promise.all(document.getAnimations().filter(a => a.transitionProperty === 'width')
            .map(a => a.finished.catch(() => {})));
    }""")
    page.screenshot(path=screenshots / f"diffusion-{width}x{height}.png")


def check_touch(context, page):
    devtools = context.new_cdp_session(page)
    axial = page.locator("#ax")
    x, y = center(axial)
    page.touchscreen.tap(x, y)
    page.touchscreen.tap(x, y)
    expect(page.locator("#mv-stage")).to_have_class("mv-stage layout-axial")
    x, y = center(axial)
    page.touchscreen.tap(x, y)
    page.touchscreen.tap(x, y)
    expect(page.locator("#mv-stage")).to_have_class("mv-stage layout-multi_3d")

    for canvas, hud in (("#ax", "#wl-ax"), ("#three", "#angle")):
        x, y = center(page.locator(canvas))
        old_coords = coords(page)
        for kind, spread in (("touchStart", 13), ("touchMove", 26), ("touchMove", 32)):
            devtools.send(
                "Input.dispatchTouchEvent",
                {
                    "type": kind,
                    "touchPoints": [
                        {"x": x - spread, "y": y, "id": 1},
                        {"x": x + spread, "y": y, "id": 2},
                    ],
                },
            )
        devtools.send(
            "Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []}
        )
        expect(page.locator(hud)).to_contain_text("×")
        assert coords(page) == old_coords
    devtools.detach()


def check_interactions(page, requests, offline):
    await_scan(page)
    if not offline:
        assert requests == ["sub-05/core.bin", "sub-05/thumbnails.bin"], requests
    page.wait_for_function("""() => [...document.querySelectorAll('.mv-map-thumb canvas')].every(c =>
        c.getContext('2d').getImageData(0, 0, 64, 64).data.some((v, i) => i % 4 !== 3 && v > 0))""")
    assert page.locator(".mv-map-name").all_inner_texts() == list(SERIES.values())
    assert page.locator(".mv-seg-name").all_text_contents() == [
        "Tractography",
        "SynthSeg",
    ]
    axial, axial_wl, model = (page.locator(s) for s in ("#ax", "#wl-ax", "#three"))
    original, original_3d = (viewport_hash(page, s) for s in ("#ax", "#three"))
    assert coords(page) == ["97/192", "97/192", "107/192"]

    # Contrast actually changes pixels during the drag, with the slice held still.
    x, y = center(axial)
    page.mouse.move(x, y)
    page.mouse.down(button="right")
    page.mouse.move(x + 25, y + 35, steps=5)
    assert axial_wl.inner_text() != "W: 255 L: 128"
    assert viewport_hash(page, "#ax") != original
    assert coords(page) == ["97/192", "97/192", "107/192"]
    page.mouse.up(button="right")
    page.locator("#mv-tool-reset").click()
    expect(axial_wl).to_have_text("W: 255 L: 128")
    page.locator("#mv-tool-wl").click()
    drag(page, axial, 25, -35)
    assert axial_wl.inner_text() != "W: 255 L: 128"
    page.locator("#mv-tool-reset").click()
    drag(page, axial, 0, 32)
    assert coords(page)[2] == "99/192"
    axial.dblclick()
    expect(page.locator(".mv-pane:visible")).to_have_count(1)
    axial.dblclick()
    expect(page.locator(".mv-pane:visible")).to_have_count(4)
    drag(page, model, 45, 30)
    assert viewport_hash(page, "#three") != original_3d

    # Text and erasure, including right-drag with the annotation layer active.
    page.locator("#mv-tool-reset").click()
    open_menu(page, "annot").locator('[data-annot="arrow"]').click()
    drag(page, axial, 23, 30, button="right")
    assert axial_wl.inner_text() != "W: 255 L: 128"
    assert page.locator(".mv-modal").is_hidden()
    x, y = center(axial)
    try:
        for offset, drag_to in ((-45, None), (12, (x + 55, y + 15))):
            page.mouse.move(x + offset, y)
            page.mouse.down()
            if drag_to:
                page.mouse.move(*drag_to, steps=5)
            page.mouse.up()
            modal = page.locator(".mv-modal")
            expect(modal).to_be_visible()
            modal.get_by_role("textbox").fill("Test annotation")
            modal.get_by_role("button", name="Save").click()
        overlay = page.locator("#annot-ax")
        has_pixels = (
            "c => c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(v=>v)"
        )
        assert overlay.evaluate(has_pixels)
        open_menu(page, "reset").get_by_text("Flip Horizontal").click()
        expect(page.locator("#pane-axial .mv-orient-l")).to_have_text("L")
        open_menu(page, "annot").locator('[data-annot="eraser"]').click()
        page.mouse.click(x - 45, y)
        assert overlay.evaluate(has_pixels)
        page.mouse.click(x + 45, y)
        page.mouse.click(x - 12, y)
        assert not overlay.evaluate(has_pixels)
    finally:
        page.locator("#mv-tool-reset").click()

    # Switching layers is exclusive and preserves the tractogram for reference.
    tract = page.locator('[data-seg-id="tract"]')
    synth = page.locator('[data-seg-id="synth"]')
    expect(tract.locator("[data-op-val]")).to_have_text("40%")
    expect(synth.locator("[data-op-val]")).to_have_text("40%")
    synth.locator(".mv-switch").click()
    await_scan(page)
    expect(tract.locator(".mv-switch")).to_have_attribute("aria-checked", "false")
    expect(synth.locator(".mv-switch")).to_have_attribute("aria-checked", "true")
    if not offline:
        assert requests == [
            "sub-05/core.bin",
            "sub-05/thumbnails.bin",
            "sub-05/labels.bin",
        ], requests
    assert viewport_hash(page, "#ax") != original
    assert viewport_hash(page, "#three") == original_3d

    synth.locator(".mv-seg-expand-btn").click()
    synth.locator(".mv-label-search").fill("Hippocampus")
    labels = synth.locator(".mv-label-chip")
    expect(labels).to_have_count(2)
    before = coords(page)
    labels.first.click()
    expect(page.locator("#mv-selected-seg-text")).to_contain_text(
        "hippocampus", ignore_case=True
    )
    assert coords(page) != before
    x, y, z = voxel(page)
    examples = ROOT / "docs/examples/sub-05"
    region_id = int(labels.first.get_attribute("title").split(":")[0])
    assert (
        gzip.decompress((examples / "labels.bin").read_bytes())[(x * 192 + y) * 192 + z]
        == region_id
    )
    labels.first.click()
    assert "active" not in labels.first.get_attribute("class").split()
    synth.locator(".mv-seg-expand-btn").click()

    tract.locator(".mv-seg-expand-btn").click()
    tract.locator(".mv-label-search").fill("CoRtIcOsPiNaL")
    expect(tract.locator(".mv-label-chip")).to_have_text(["CST left", "CST right"])
    before = coords(page)
    page.locator("#mv-master-seg").click()
    tract.locator(".mv-label-chip").first.click()
    await_scan(page)
    assert coords(page) != before
    if not offline:
        assert requests.count("sub-05/mask-15.bin") == 1, requests
    expect(page.locator("#mv-master-seg")).to_have_attribute("aria-checked", "true")
    expect(synth.locator(".mv-switch")).to_have_attribute("aria-checked", "false")
    expect(page.locator("#mv-selected-seg-text")).to_contain_text("Corticospinal tract")
    expect(page.locator("#mv-show-mask")).to_be_checked()
    scan = (examples / "core.bin").read_bytes()
    _, header_size = struct.unpack_from("<II", scan)
    affine = json.loads(scan[8 : 8 + header_size])["transform"]
    xyz = (*voxel(page), 1)
    a, b, c = [
        round(sum(u * v for u, v in zip(row, xyz)))
        for row in (affine[:4], affine[4:8], affine[8:])
    ]
    mask_index = (a * 160 + b) * 96 + c
    assert gzip.decompress((examples / "mask-15.bin").read_bytes())[mask_index >> 3] & (
        128 >> (mask_index & 7)
    )
    tract.locator(".mv-label-chip").first.click()
    assert not tract.locator(".mv-label-chip").first.evaluate(
        "el => el.classList.contains('active')"
    )
    tract.locator(".mv-label-search").fill("no such tract")
    expect(tract.locator(".mv-label-chip")).to_have_count(0)
    tract.locator(".mv-label-search").fill("")
    expect(tract.locator(".mv-label-chip")).to_have_count(73)

    tract.locator('[data-tmode="standard"]').click()
    rgb_paths = viewport_hash(page, "#three")
    assert rgb_paths != original_3d
    tract.locator('[data-tmode="voxel"]').click()
    rgb_voxels = viewport_hash(page, "#three")
    assert rgb_voxels not in (original_3d, rgb_paths)
    page.locator("#mv-len-slider").press("ArrowRight")
    expect(page.locator("#mv-len-val")).to_have_text("70 mm")
    assert viewport_hash(page, "#three") != rgb_voxels
    page.locator("#mv-tool-reset").click()
    expect(tract.locator('[data-tmode="segmented"]')).to_have_attribute(
        "aria-pressed", "true"
    )
    expect(page.locator("#mv-len-val")).to_have_text("65 mm")

    page.locator("#mv-master-seg").click()
    digests = set()
    for map_id in SERIES:
        page.locator(f'[data-map-id="{map_id}"]').click()
        await_scan(page)
        digests.add(viewport_hash(page, "#ax"))
    assert len(digests) == len(SERIES)
    for case in ("02", "03", "06", "15", "05"):
        select_scan(page, case)
        assert page.locator("#mv-patient-title").inner_text() == f"sub-{case}"
        assert viewport_hash(page, "#ax") != original
    page.locator('[data-map-id="flair"]').click()
    for layout, count in (
        ("axial", 1),
        ("coronal", 1),
        ("sagittal", 1),
        ("multi_row", 3),
        ("three", 1),
        ("multi_3d", 4),
    ):
        choose_layout(page, layout)
        expect(page.locator(".mv-pane:visible")).to_have_count(count)
    choose_layout(page, "three")
    with page.expect_download() as download:
        page.locator("#mv-tool-capture").click()
    assert download.value.suggested_filename == "sub-05_tractogram.png"
    page.locator("#mv-tool-reset").click()
    expect(page.locator(".mv-pane:visible")).to_have_count(4)
    page.locator("#mv-methodology-btn").click()
    expect(page.locator("#mv-methodology-view")).to_be_visible()
    expect(page.locator("#mv-methodology-view")).to_contain_text("OpenNeuro ds004910")
    page.locator("#mv-methodology-btn").click()
    expect(page.locator(".mv-pane:visible")).to_have_count(4)
    assert "Opacity" not in page.locator("#mv-metrics-grid").inner_text()


def check_failed_scan(page, url):
    # Explicit failure and retry must never put fallback imagery under a real subject.
    def route_first_request(route):
        route.fulfill(status=503, body="Temporarily unavailable")

    page.route("**/sub-05/core.bin", route_first_request, times=1)
    page.goto(url, wait_until="domcontentloaded", timeout=90_000)
    expect(page.locator("#mv-loading-text")).to_contain_text("Could not load sub-05")
    expect(page.locator("#mv-loading")).to_be_visible()
    expect(page.locator("#mv-metrics-grid")).to_be_empty()
    page.locator("#retryLoad").click()
    await_scan(page)


def main():
    url = os.environ.get("VIEWER_URL")
    if not url:
        html = os.environ.get("VIEWER_HTML")
        if html:
            url = Path(html).resolve().as_uri()
        else:
            server = ThreadingHTTPServer(
                ("127.0.0.1", 0), partial(StaticHandler, directory=str(ROOT / "docs"))
            )
            Thread(target=server.serve_forever, daemon=True).start()
            url = f"http://127.0.0.1:{server.server_port}/"
    offline = urlsplit(url).scheme == "file"
    screenshots = Path(
        os.environ.get("VIEWER_SCREENSHOTS", ROOT / "results/intermediate")
    )
    screenshots.mkdir(exist_ok=True, parents=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(
            executable_path=os.environ.get("CHROMIUM_PATH"), headless=True
        )
        for width, height in VIEWPORTS:
            mobile = width == 390
            context = browser.new_context(
                viewport={"width": width, "height": height},
                has_touch=mobile,
                is_mobile=mobile,
                offline=offline,
            )
            page = context.new_page()
            page.set_default_timeout(15_000)
            errors, requests, remote_requests = [], [], []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.on(
                "console",
                lambda msg: errors.append(msg.text) if msg.type == "error" else None,
            )

            def track(request):
                if "/examples/" in request.url:
                    requests.append(request.url.split("/examples/", 1)[1])
                if offline and request.url.startswith(("http:", "https:")):
                    remote_requests.append(request.url)

            page.on("request", track)
            page.goto(url, wait_until="domcontentloaded", timeout=90_000)
            check_layout(page, width, height, screenshots)
            if width == 1440:
                check_interactions(page, requests, offline)
            if mobile:
                check_touch(context, page)
            assert not errors and not remote_requests, (errors, remote_requests)
            context.close()
            print(f"Passed {width}x{height}", flush=True)
        if not offline and not os.environ.get("VIEWER_URL"):
            check_failed_scan(browser.new_page(), url)
            print("Passed unavailable scan and retry", flush=True)
        browser.close()


if __name__ == "__main__":
    main()
