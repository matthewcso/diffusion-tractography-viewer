"""Headless regression check for the local static viewer."""

from pathlib import Path
import os
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
check = root / "results/intermediate"
check.mkdir(exist_ok=True, parents=True)
with sync_playwright() as p:
    b = p.chromium.launch(
        executable_path=os.environ.get("CHROMIUM_PATH"), headless=True
    )
    page = b.new_page(viewport={"width": 1440, "height": 950})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: print(m.text[:170]) if m.type == "error" else None)
    page.goto(
        Path(os.environ.get("VIEWER_HTML", root / "docs/index.html")).resolve().as_uri()
    )

    def awaitload(name):
        page.wait_for_function(
            "id=>window.document.querySelector('#loading').hidden && document.querySelector('#scan').value===id && vol.id===id",
            arg=name,
            timeout=15000,
        )
        page.evaluate(
            "()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))"
        )

    def img(k):
        return page.locator("#" + k).screenshot()

    def snap(k):
        page.screenshot(path=check / (k + ".png"))

    awaitload("05")
    snap("default")
    assert page.locator("#opacity").input_value() in ("0.4", ".4")
    original = img("three")
    initial = img("ax")
    page.locator("#synth").click()
    assert initial != img("ax") and original == img("three")
    dual = img("ax")
    page.locator("#tract").click()
    assert dual != img("ax")
    page.locator("#tract").click()
    page.locator("#segmented").click()
    assert img("three") != original
    snap("dual")
    page.select_option("#bundle", "15")
    snap("bundle")
    assert page.locator("#showMask").is_checked()
    for case in ["02", "03", "06", "15", "05"]:
        page.select_option("#scan", case)
        awaitload(case)
        assert page.evaluate(
            "vol.counts[15]>0 && vol.flair.length===192**3 && vol.masks.length===160*160*96*9"
        )
        print(
            case,
            page.evaluate(
                "[vol.id, starts.length,vol.counts[15], document.querySelector('#region').textContent]"
            ),
            flush=True,
        )
        page.locator("#reset").click()
        page.locator("#tract").click()
        page.select_option("#base", "dec")
        snap("dec" + case)
        page.locator("#synth").click()
        page.locator("#segmented").click()
        page.select_option("#bundle", "15")
    page.locator("#reset").click()
    page.locator("#tract").click()
    digests = []
    for base in ["flair", "fa", "dec", "dwi", "md", "rd", "b0", "ad"]:
        page.select_option("#base", base)
        digests.append(img("ax"))
    assert len(set(digests)) == 8
    for plane in ["axial", "coronal", "sagittal", "multi_row", "three", "multi_3d"]:
        page.locator('[data-plane="' + plane + '"]').click()
        assert page.locator("#stage section:visible").count() == {
            "multi_row": 3,
            "multi_3d": 4,
        }.get(plane, 1)
    page.locator("#reset").click()
    page.locator("#three").hover()
    page.mouse.down()
    page.mouse.move(500, 350, steps=4)
    page.mouse.up()
    assert page.locator("#angle").inner_text() != "55° / 15°"
    page.locator("#methodsTab").click()
    assert page.locator("#methods").is_visible()
    page.locator("#viewerTab").click()
    page.set_viewport_size({"width": 390, "height": 844})
    snap("mobile")
    assert page.evaluate("document.body.scrollWidth<=innerWidth")
    assert not errors, errors
    print("Viewer checks passed")
    b.close()
