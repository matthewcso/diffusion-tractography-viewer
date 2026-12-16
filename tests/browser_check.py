"""Headless regression check for the local static viewer."""

from pathlib import Path
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
import os

from playwright.sync_api import sync_playwright


class StaticHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


root = Path(__file__).resolve().parents[1]
check = root / "results/intermediate"
check.mkdir(exist_ok=True, parents=True)
url = os.environ.get("VIEWER_URL")
if not url:
    local_html = os.environ.get("VIEWER_HTML")
    if local_html:
        url = Path(local_html).resolve().as_uri()
    else:
        server = ThreadingHTTPServer(
            ("127.0.0.1", 0), partial(StaticHandler, directory=str(root / "docs"))
        )
        Thread(target=server.serve_forever, daemon=True).start()
        url = f"http://127.0.0.1:{server.server_port}/"
with sync_playwright() as p:
    b = p.chromium.launch(
        executable_path=os.environ.get("CHROMIUM_PATH"), headless=True
    )
    page = b.new_page(viewport={"width": 1440, "height": 950})
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: print(m.text[:170]) if m.type == "error" else None)
    page.set_default_timeout(90000)
    requests = []
    page.on(
        "request", lambda r: requests.append(r.url) if "/examples/" in r.url else None
    )
    page.goto(url)

    def awaitload(name):
        page.wait_for_function(
            "id=>window.document.querySelector('#loading').hidden && document.querySelector('#scan').value===id && vol.id===id",
            arg=name,
            timeout=90000,
        )
        page.evaluate(
            "()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(1))))"
        )

    def img(k):
        return page.locator("#" + k).screenshot()

    def snap(k):
        page.screenshot(path=check / (k + ".png"))

    def hover(mode):
        awaitload(page.locator("#scan").input_value())
        x, y, name = page.evaluate(
            """mode=>{
          const c=document.getElementById(mode===3?'three':views[mode]),
            r=c.getBoundingClientRect(), w=Math.min(r.width,r.height),
            ox=r.left+(r.width-w)/2, oy=r.top+(r.height-w)/2
          for(let y=Math.ceil(oy+w*.32);y<oy+w*.7;y++)
            for(let x=Math.ceil(ox+w*.3);x<ox+w*.7;x++){
              let u=(x-ox)*c.width/w,v=(y-oy)*c.width/w;
              if(u%1<.1||u%1>.9||v%1<.1||v%1>.9)continue
              const id=picks[mode][Math.floor(v)*c.width+Math.floor(u)]
              if(id)return [x,y,longName(BUNDLES[id-1])]
            }
          }""",
            mode,
        )
        page.mouse.move(x, y)
        tip = page.locator("#tractTip")
        assert tip.is_visible() and tip.inner_text() == name, [
            mode,
            name,
            tip.text_content(),
        ]
        page.mouse.move(1, 1)
        assert not tip.is_visible()

    awaitload("05")
    assert page.locator("#stage").get_attribute("class") == "multi_3d"
    assert (
        page.locator('[data-plane="multi_3d"]').get_attribute("aria-pressed")
        == "true"
    )
    assert page.evaluate("!vol.labels && !vol[bundleMaskKey(15)] && !vol.fa")
    if not url.startswith("file:"):
        assert [u.split("/examples/")[1] for u in requests] == ["sub-05/core.bin"]
    assert page.locator("#length").input_value() == "65"
    assert page.locator("#segmented").get_attribute("aria-pressed") == "true"
    assert "Open-source" in page.locator("body").inner_text()
    assert page.evaluate("""BUNDLES.every((b,i)=>!b.endsWith('_right') ||
        rgb(i+1)===rgb(BUNDLES.indexOf(b.replace('_right','_left'))+1))""")
    for mode in range(4):
        hover(mode)
    snap("default")
    assert page.locator("#opacity").input_value() in ("0.4", ".4")
    original = img("three")
    initial = img("ax")
    page.locator("#synth").click()
    awaitload("05")
    if not url.startswith("file:"):
        assert [u.rsplit("/", 1)[1] for u in requests] == ["core.bin", "labels.bin"]
    assert initial != img("ax") and original == img("three")
    dual = img("ax")
    page.locator("#tract").click()
    assert dual != img("ax")
    page.locator("#tract").click()
    snap("dual")
    page.locator("#standard").click()
    tracts = img("three")
    ax_rgb = img("ax")
    assert tracts != original and ax_rgb != dual
    page.locator("#voxel").click()
    voxels = img("three")
    assert voxels not in [tracts, original] and img("ax") not in [ax_rgb, dual]
    assert page.evaluate("voxelCache.active.length>1000 && voxelCache.cut===65")
    snap("voxel")
    page.locator("#length").press("ArrowRight")
    assert img("three") != voxels and page.evaluate("voxelCache.cut===70")
    page.locator("#length").press("ArrowLeft")
    page.locator("#segmented").click()
    assert img("three") == original

    def bundle_filter():
        return page.evaluate("""() => ({
          buttons: [...document.querySelectorAll('#key button')]
            .filter(b => !b.hidden).map(b => b.textContent.trim()),
          options: [...document.querySelectorAll('#bundle option')]
            .filter(o => !o.hidden && o.value !== '0')
            .map(o => Number(o.value)),
          status: document.querySelector('#bundleResults').textContent,
        })""")

    search = page.locator("#bundleSearch")
    search.fill("CoRtIcOsPiNaL")
    assert bundle_filter() == {
        "buttons": ["CST left", "CST right"],
        "options": [15, 16],
        "status": "2 matching tracts",
    }
    search.fill("CC")
    cc = bundle_filter()
    assert cc["buttons"] == [
        "CC 1",
        "CC 2",
        "CC 3",
        "CC 4",
        "CC 5",
        "CC 6",
        "CC 7",
        "CC",
    ]
    assert len(cc["options"]) == 8 and cc["status"] == "8 matching tracts"
    search.fill("cc1")
    assert bundle_filter() == {
        "buttons": ["CC 1"],
        "options": [6],
        "status": "1 matching tract",
    }
    search.fill("no such tract")
    assert bundle_filter() == {
        "buttons": [],
        "options": [],
        "status": "No matching tracts",
    }
    search.fill("")
    assert len(bundle_filter()["buttons"]) == 72 and bundle_filter()["status"] == ""
    search.fill("Corticospinal")
    page.locator("#key button:visible").nth(1).click()
    awaitload("05")
    assert page.evaluate("chosen===16 && $('showMask').checked")
    search.fill("")
    assert page.locator("#key").is_hidden()
    page.select_option("#bundle", "15")
    awaitload("05")
    assert page.evaluate("vol[bundleMaskKey(15)].length===160*160*96/8")
    snap("bundle")
    assert page.locator("#showMask").is_checked()
    for case in ["02", "03", "06", "15", "05"]:
        page.select_option("#scan", case)
        awaitload(case)
        assert (
            page.locator("#diagnosis").inner_text()
            == {
                "02": "Glioma · WHO grade II",
                "03": "Meningioma · WHO grade I",
                "05": "Healthy control",
                "06": "Diffuse large B-cell lymphoma",
                "15": "Healthy control",
            }[case]
        )
        assert page.evaluate("vol.counts[15]>0 && vol.flair.length===192**3")
        print(
            case,
            page.evaluate(
                "[vol.id, starts.length,vol.counts[15], document.querySelector('#region').textContent]"
            ),
            flush=True,
        )
        page.locator("#reset").click()
        assert page.evaluate("segmented && !voxelMode && $('length').value==='65'")
        hover(3)
        page.locator("#tract").click()
        page.select_option("#base", "dec")
        awaitload(case)
        snap("dec" + case)
        page.locator("#synth").click()
        page.locator("#segmented").click()
        page.select_option("#bundle", "15")
    page.locator("#reset").click()
    page.locator("#tract").click()
    digests = []
    for base in ["flair", "fa", "dec", "dwi", "md", "rd", "b0", "ad"]:
        page.select_option("#base", base)
        awaitload("05")
        digests.append(img("ax"))
    assert len(set(digests)) == 8
    for plane in ["axial", "coronal", "sagittal", "multi_row", "three", "multi_3d"]:
        page.locator('[data-plane="' + plane + '"]').click()
        assert page.locator("#stage section:visible").count() == {
            "multi_row": 3,
            "multi_3d": 4,
        }.get(plane, 1)
    page.locator("#reset").click()
    target = page.evaluate("""() => {
      const z = pos[2], map = picks[2], labels = vol.labels;
      for (let y = 72; y < 132; y++)
        for (let x = 60; x < 150; x++) {
          const px = Math.round((191.5 - x) * 3),
            py = Math.round((191.5 - y) * 3),
            label = map[py * 576 + px],
            k = (x * 192 + y) * 192 + z;
          if (label && labels?.[k])
            return {
              x,
              y,
              region: lmap[labels[k]].name,
              tract: longName(BUNDLES[label - 1]),
            };
        }
    }""")
    assert target
    point = page.evaluate("""({x, y}) => {
      const r = document.getElementById('ax').getBoundingClientRect(),
        s = Math.min(r.width, r.height);
      return {
        x: r.width / 2 + (95.5 - x) * s / 192,
        y: r.height / 2 + (95.5 - y) * s / 192,
      };
    }""", target)
    page.locator("#ax").click(position=point)
    assert page.evaluate("[pos[0], pos[1]]") == [target["x"], target["y"]]
    readout = page.locator("#region").inner_text()
    assert target["region"] in readout and target["tract"] in readout, [
        target,
        readout,
    ]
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
    page.set_viewport_size({"width": 320, "height": 844})
    assert page.evaluate("document.body.scrollWidth<=innerWidth")
    assert not errors, errors
    mobile = b.new_page(viewport={"width": 390, "height": 844})
    mobile.set_default_timeout(90000)
    mobile_errors = []
    mobile.on("pageerror", lambda e: mobile_errors.append(str(e)))
    mobile.goto(url)
    mobile.wait_for_function(
        "()=>document.querySelector('#loading').hidden && vol.id==='05'"
    )
    assert mobile.locator("#stage").get_attribute("class") == "axial"
    assert (
        mobile.locator('[data-plane="axial"]').get_attribute("aria-pressed")
        == "true"
    )
    visible = mobile.locator("#stage section:visible")
    assert visible.count() == 1 and visible.first.get_attribute("id") == "axial"
    mobile.locator('[data-plane="multi_3d"]').click()
    assert mobile.locator("#stage").get_attribute("class") == "multi_3d"
    mobile.locator("#reset").click()
    assert mobile.locator("#stage").get_attribute("class") == "axial"
    assert mobile.evaluate("document.body.scrollWidth<=innerWidth")
    assert not mobile_errors, mobile_errors
    mobile.close()
    print("Viewer checks passed")
    b.close()
