#!/usr/bin/env python3
"""Check the Offline panel through normal Roshan browser controls."""
import argparse
import functools
import http.server
import json
import pathlib
import threading
from playwright.sync_api import sync_playwright, Error

CASES = [
    ("compact portrait", 360, 640, "auto", True, 100),
    ("compact short", 320, 420, "auto", True, 125),
    ("compact landscape", 740, 360, "mobile", True, 100),
    ("desktop", 1280, 800, "desktop", False, 100),
]
GEOMETRY = """(panel) => {
  const r = panel.getBoundingClientRect(), v = window.visualViewport;
  const clipping = [];
  for(let el = panel.parentElement; el && el !== document.body; el = el.parentElement) {
    const c = getComputedStyle(el), a = el.getBoundingClientRect();
    if (/^hidden$|^clip$/.test(c.overflowY) &&
        (r.top < a.top - 2 || r.bottom > a.bottom + 2)) clipping.push(el.id || el.className);
  }
  return {top:r.top, bottom:r.bottom, left:r.left, right:r.right,
          height:v.height, width:v.width, clipping,
          clientHeight:panel.clientHeight, scrollHeight:panel.scrollHeight};
}"""

class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

def check(browser, base, case, artifacts):
    name, w, h, mode, touch, size = case
    ctx = browser.new_context(viewport={"width": w, "height": h}, is_mobile=touch,
                              has_touch=touch, service_workers="block",
                              reduced_motion="reduce")
    try:
        # All requests stay in this disposable app instance.
        ctx.route("**/*", lambda route: route.continue_() if route.request.url.startswith(base) else route.abort())
        ctx.add_init_script(f"localStorage.setItem('roshan.layout.v1', {json.dumps(mode)})")
        page = ctx.new_page()
        page.set_default_timeout(5000)
        page.goto(base + "/Roshan.html#home", wait_until="load")
        if size != 100:
            page.add_style_tag(content=f"html {{font-size:{size}% !important}}")
        # Don't let optional onboarding intercept the exact interaction under test.
        skip = page.get_by_role("button", name="Skip tour", exact=True).or_(page.locator(".quick-start-links button").first).first
        if skip.is_visible():
            skip.click()
        if touch:
            page.get_by_role("button", name="Menu", exact=True).tap()
        opener = page.locator("#roshan-offline").evaluate("(e)=>e.tagName")
        trigger = page.locator("#roshan-offline summary" if opener == "DETAILS" else "#roshan-offline")
        trigger.tap() if touch else trigger.click()
        panel = page.locator(".roshan-offline-panel")
        panel.wait_for(state="visible")
        box = panel.evaluate(GEOMETRY)
        if artifacts:
            page.screenshot(path=str(artifacts / (name.replace(" ", "-") + ".png")))
        assert box["left"] >= -2 and box["right"] <= box["width"] + 2, f"Panel outside horizontal viewport: {box}"
        assert box["top"] >= -2 and box["bottom"] <= box["height"] + 2 and not box["clipping"], f"Panel clipped vertically: {box}"
        close = page.get_by_role("button", name="Close", exact=True)
        assert close.is_visible(), "Close is missing or hidden"
        assert page.get_by_role("dialog", name="Offline").is_visible(), "Offline dialog is not named and visible"
        target = page.locator("#roshan-audio-download")
        target.wait_for(state="visible")
        if box["scrollHeight"] > box["clientHeight"] + 2:
            if touch:
                coords = panel.bounding_box()
                x, y = int(coords["x"] + coords["width"] * .65), int(coords["y"] + coords["height"] * .7)
                session = ctx.new_cdp_session(page)
                session.send("Input.dispatchTouchEvent", {"type": "touchStart", "touchPoints": [{"x": x, "y": y}]})
                for shift in (15, 35, 60, 85):
                    session.send("Input.dispatchTouchEvent", {"type": "touchMove", "touchPoints": [{"x": x, "y": y - shift}]})
                session.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
            else:
                panel.hover()
                page.mouse.wheel(0, 120)
            page.wait_for_function("document.querySelector('.roshan-offline-panel').scrollTop > 0")
        target.scroll_into_view_if_needed()
        assert target.evaluate("""e => {
          const r=e.getBoundingClientRect();
          return r.top>=0 && r.bottom<=innerHeight &&
            e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
        }"""), "Download action cannot be reached"
        close.tap() if touch else close.click()
        panel.wait_for(state="hidden")
        page.wait_for_function("document.activeElement === document.querySelector('#roshan-offline')")
        # Escape and focus return are separate paths from using the Close button.
        trigger.tap() if touch else trigger.click()
        panel.wait_for(state="visible")
        page.keyboard.press("Escape")
        panel.wait_for(state="hidden")
        page.wait_for_function("document.activeElement === document.querySelector('#roshan-offline')")
        return f"panel {round(box['top'])}–{round(box['bottom'])} px, viewport {h} px"
    finally:
        ctx.close()

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("app", type=pathlib.Path)
    ap.add_argument("--chromium", help="Optional Chromium executable path")
    ap.add_argument("--artifacts", type=pathlib.Path)
    args = ap.parse_args()
    if not (args.app / "Roshan.html").is_file():
        ap.error("app directory must contain Roshan.html")
    if args.artifacts:
        args.artifacts.mkdir(parents=True, exist_ok=True)
    factory = functools.partial(QuietHandler, directory=str(args.app.resolve()))
    with http.server.ThreadingHTTPServer(("127.0.0.1", 0), factory) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        bad = 0
        try:
            with sync_playwright() as pw:
                opts = {"executable_path": args.chromium} if args.chromium else {}
                browser = pw.chromium.launch(**opts)
                for case in CASES:
                    try:
                        detail = check(browser, f"http://127.0.0.1:{server.server_port}", case, args.artifacts)
                        print(f"PASS {case[0]}: {detail}", flush=True)
                    except (AssertionError, Error) as exc:
                        print(f"FAIL {case[0]}: {exc}", flush=True)
                        bad += 1
                browser.close()
        finally:
            server.shutdown()
    return bool(bad)

if __name__ == "__main__":
    raise SystemExit(main())
