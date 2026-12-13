#!/usr/bin/python3
"""Browser test: every Tailscale page in headless Chrome with the real app.js and ts.js.
The tailscale command is answered with sample output (tests/fixtures.js); the commands the
page runs are recorded and checked. Needs: pip install playwright, and Google Chrome."""
import os
import functools
import http.server
import tempfile
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright

PREFIX = "tailscale"

def shots(page, name, ready="h1"):
    """With UI_SHOTS set to a folder: screenshots at two widths, light and dark, for reviewing layout."""
    folder = os.environ.get("UI_SHOTS")
    if not folder:
        return
    for scheme in ("light", "dark"):
        page.emulate_media(color_scheme=scheme)
        page.reload()
        page.wait_for_selector(ready, timeout=10000)
        page.wait_for_timeout(600)
        for width in (1280, 1700):
            page.set_viewport_size({"width": width, "height": 900})
            tall = page.evaluate("Math.max(900, ...[...document.querySelectorAll('*')].map(e => e.scrollHeight))")
            page.set_viewport_size({"width": width, "height": min(int(tall) + 40, 6000)})
            page.wait_for_timeout(200)
            page.screenshot(path=f"{folder}/{PREFIX}-{name}-{scheme}-{width}.png", full_page=True)
    page.emulate_media(color_scheme="light")
    page.set_viewport_size({"width": 1280, "height": 900})

repo = Path(__file__).resolve().parents[2]
SERVER = r"""
window.ranCommands = [];
window.tsState = window.tsState || "Running";
window.stubSpawn = (argv, input, opts) => {
    argv = argv[0] === "timeout" ? argv.slice(2) : argv;
    window.ranCommands.push({ argv, admin: opts.superuser === "require" });
    if (argv[0] === "sh") return window.tsMissing ? { fail: "not found", status: 1 } : "/usr/bin/tailscale\n";
    if (argv[1] === "status") return JSON.stringify({ ...STATUS, BackendState: window.tsState });
    if (argv[1] === "debug") return JSON.stringify(PREFS);
    if (argv[1] === "version") return "1.90.6\n";
    return "";
};
"""
PAGES = {"overview": "Overview", "devices": "Devices", "settings": "Settings"}

with tempfile.TemporaryDirectory() as folder:
    web = Path(folder)
    (web / "base1").mkdir()
    (web / "base1/cockpit.js").write_text((repo / "tests/ui/cockpit-stub.js").read_text())
    (web / "tailscale").symlink_to(repo)
    (web / "favicon.ico").write_bytes(b"")

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(web)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}/tailscale/index.html"
    fixtures = (repo / "tests/fixtures.js").read_text()
    errors = []
    with sync_playwright() as p:
        browser = p.chromium.launch(channel="chrome", args=["--no-sandbox"])

        def open_page(setup=""):
            page = browser.new_page(viewport={"width": 1280, "height": 900})
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.on("dialog", lambda d: d.accept())
            page.add_init_script(fixtures + setup + SERVER)
            return page

        def commands(page, prefix):
            return [c for c in page.evaluate("window.ranCommands") if c["argv"][:len(prefix)] == prefix]

        page = open_page()
        for n, (name, heading) in enumerate(PAGES.items()):
            page.goto(f"{base}?n={n}#/{name}")
            page.wait_for_selector(f"h1:has-text('{heading}')", timeout=10000)
            page.wait_for_selector(".topbar .chip.state:has-text('Connected')", timeout=10000)
            assert page.locator(".topbar .chip:has-text('Administrator')").count() == 1
            assert page.locator(".topbar .brand:has-text('v0.1.2')").count() == 1
            shots(page, name)
        # Overview: this server, health warning, exit node in use.
        page.goto(f"{base}?n=10#/overview")
        page.wait_for_selector("text=100.64.0.1", timeout=10000)
        assert page.locator("text=can't reach the configured DNS servers").count() == 1
        assert page.locator(".tile:has-text('Exit node') >> text=router").count() == 1
        assert page.locator(".tile:has-text('Devices') >> text=3 of 4 online").count() == 1
        # Devices: filter, then choose another exit node.
        page.goto(f"{base}?n=11#/devices")
        page.wait_for_selector("text=laptop", timeout=10000)
        page.fill("input[type=search]", "phone")
        assert page.locator("table.grid tbody tr").count() == 1 and page.locator("text=Last seen 3 h ago").count() == 1
        page.fill("input[type=search]", "")
        page.locator("tr:has-text('cloud-vm') >> button:has-text('Use as exit node')").click()
        page.locator(".modal button:has-text('Use exit node')").click()
        page.wait_for_function("window.ranCommands.some(c => c.argv.join(' ') === 'tailscale set --exit-node=100.64.0.5')", timeout=5000)
        assert commands(page, ["tailscale", "set"])[-1]["admin"]
        # Settings: a switch runs tailscale set; routes are checked before anything runs.
        page.goto(f"{base}?n=12#/settings")
        page.wait_for_selector("text=Tailscale SSH", timeout=10000)
        page.locator(".opt:has-text('Tailscale SSH') .switch").click()
        page.wait_for_function("window.ranCommands.some(c => c.argv.join(' ') === 'tailscale set --ssh=true')", timeout=5000)
        before = len(commands(page, ["tailscale", "set"]))
        page.fill("[data-fk=routes]", "192.168.1.0/24, 10.0.0.0/33")
        page.click("button:has-text('Save')")
        page.wait_for_selector(".toast.bad:has-text('not a network')", timeout=5000)
        assert len(commands(page, ["tailscale", "set"])) == before, "an invalid route ran nothing"
        page.fill("[data-fk=routes]", "192.168.1.0/24, 10.0.0.0/8")
        page.click("button:has-text('Save')")
        page.wait_for_function("window.ranCommands.some(c => c.argv.join(' ') === 'tailscale set --advertise-routes=192.168.1.0/24,10.0.0.0/8')", timeout=5000)
        page.click("button:has-text('Disconnect')")
        page.locator(".modal button:has-text('Disconnect')").click()
        page.wait_for_function("window.ranCommands.some(c => c.argv.join(' ') === 'tailscale down')", timeout=5000)
        page.close()

        # Disconnected, needing login, and not installed.
        page = open_page('window.tsState = "Stopped";')
        page.goto(f"{base}#/overview")
        page.wait_for_selector("text=Tailscale is disconnected", timeout=10000)
        page.click(".banner button:has-text('Connect')")
        page.wait_for_function("window.ranCommands.some(c => c.argv.join(' ') === 'tailscale up')", timeout=5000)
        page.close()
        page = open_page('window.tsState = "NeedsLogin";')
        page.goto(f"{base}#/overview")
        page.wait_for_selector("text=isn't logged in to Tailscale", timeout=10000)
        assert page.locator(".banner button:has-text('Log in')").count() == 1
        page.close()
        page = open_page('window.tsMissing = true;')
        page.goto(f"{base}#/settings")
        page.wait_for_selector("text=Tailscale isn't installed", timeout=10000)
        assert page.locator("text=Settings → Plugins").count() == 1
        page.close()
        browser.close()
    server.shutdown()
    assert not errors, "\n".join(errors)
print("Overview, Devices and Settings rendered; exit node, switches, route checks, disconnect, connect, login and not-installed states work.")
