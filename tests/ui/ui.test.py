#!/usr/bin/python3
"""Browser test: every Network page in headless Chrome with the real scripts. The tailscale
command and the root helper are answered with sample output; the commands the pages run are recorded
and checked. Needs: pip install playwright, and Google Chrome."""
import json
import os
import functools
import http.server
import tempfile
import threading
from pathlib import Path

from playwright.sync_api import sync_playwright
VERSION = (Path(__file__).resolve().parents[2] / "VERSION").read_text().strip()

PREFIX = "network"

def shots(page, name, ready="h1", reload=True):
    """With UI_SHOTS set to a folder: screenshots at two widths, light and dark, for reviewing layout.
    reload=False keeps an open dialog."""
    folder = os.environ.get("UI_SHOTS")
    if not folder:
        return
    for scheme in ("light", "dark"):
        page.emulate_media(color_scheme=scheme)
        if reload:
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
const NOW = Math.floor(Date.now() / 1000);
let ticks = 0;
window.stubFiles = window.stubFiles || {};
Object.defineProperty(window.stubFiles, "/proc/net/dev", { get() { ticks++; return "Inter-|\n face |\n" +
    `  eth0: ${1000000 + ticks * 250000} 0 0 0 0 0 0 0 ${500000 + ticks * 40000} 0 0 0 0 0 0 0\n` +
    `tailscale0: ${2000 + ticks * 1000} 0 0 0 0 0 0 0 ${1000 + ticks * 500} 0 0 0 0 0 0 0\n    lo: 10 0 0 0 0 0 0 0 10 0 0 0 0 0 0 0\n` } });
const NETSTATUS = {hostname: "homeserver", fqdn: "homeserver.lan", forwarding: false, timezone: "Etc/UTC", tailscale: true, version: "1.6.0",
  routes: [{gateway: "192.0.2.1", dev: "eth0", family: "IPv4"}], dns: [{server: "192.0.2.1", scope: "eth0"}, {server: "1.1.1.1", scope: "Global"}],
  interfaces: [
   {name: "lo", kind: "Loopback", state: "unknown", up: true, mac: "", mtu: 65536, speed: null, addresses: [{address: "127.0.0.1", prefix: 8, family: "inet", scope: "host"}], rx: 10, tx: 10, rxErrors: 0, txErrors: 0},
   {name: "eth0", kind: "Ethernet", state: "up", up: true, mac: "52:54:00:12:34:56", mtu: 1500, speed: 1000, addresses: [{address: "192.0.2.10", prefix: 24, family: "inet", scope: "global"}], rx: 81234567890, tx: 9123456789, rxErrors: 0, txErrors: 0},
   {name: "tailscale0", kind: "Tailscale", state: "unknown", up: true, mac: "", mtu: 1280, speed: null, addresses: [{address: "100.64.0.1", prefix: 32, family: "inet", scope: "global"}], rx: 123456, tx: 65432, rxErrors: 0, txErrors: 0}]};
const day = (d, rx, tx) => ({year: 2026, month: 12, day: d, hour: null, rx, tx});
const USAGE = {installed: true, active: true, interfaces: [{name: "eth0", total: {rx: 900e9, tx: 120e9},
  hour: Array.from({length: 24}, (_, i) => ({year: 2026, month: 12, day: 15, hour: i, rx: 1e8 * (i % 5 + 1), tx: 2e7 * (i % 3 + 1)})),
  fiveminute: Array.from({length: 72}, (_, i) => ({year: 2026, month: 12, day: 15, hour: 8 + Math.floor(i / 12), minute: (i % 12) * 5, rx: 2e7 + 1.5e7 * Math.sin(i / 5) ** 2, tx: 3e6 + 2e6 * (i % 4)})),
  day: Array.from({length: 15}, (_, i) => day(i + 1, [3.1, 4.8, 2.2, 6.9, 5.4, 3.3, 2.8, 7.6, 4.1, 3.9, 5.2, 8.4, 2.6, 4.4, 1.7][i] * 1e9, [0.4, 0.6, 0.3, 1.1, 0.7, 0.5, 0.4, 0.9, 0.6, 0.5, 0.8, 1.3, 0.3, 0.6, 0.2][i] * 1e9)), month: [{year: 2026, month: 11, rx: 400e9, tx: 50e9}, {year: 2026, month: 12, rx: 500e9, tx: 70e9}]}]};
const CONNS = {connections: [{process: "EmbyServer", count: 3, remotes: [["203.0.113.9", 2], ["198.51.100.4", 1]], ports: ["8096/tcp"]},
  {process: "tailscaled", count: 2, remotes: [["192.0.2.50", 2]], ports: ["41641/udp"]}], listening: [{port: 22}, {port: 8096}]};
const FWD = {loaded: true, nft: true, ufw: true, forwarding: true, cockpitPort: 9090, interfaces: ["lo", "eth0", "tailscale0"], rules: [
  {name: "Web-HTTP-to-Cockpit", description: "Moved from Settings (standard web ports)", enabled: true, kind: "redirect", proto: "tcp", port: 80, toPort: 9090, iface: "", sources: [], toHost: "", conflict: "caddy also listens on port 80; this rule takes its traffic."},
  {name: "NAS-SSH", description: "", enabled: true, kind: "forward", proto: "tcp", port: 2222, toPort: 22, iface: "eth0", sources: ["100.64.0.0/10"], toHost: "192.0.2.20", conflict: ""},
  {name: "Old-game", description: "", enabled: false, kind: "redirect", proto: "both", port: 27015, toPort: 27016, iface: "", sources: [], toHost: "", conflict: ""}]};
const PROXY = {caddy: true, caddyState: "active", caddyVersion: "v2.6.2", socat: true, canInstall: true, tailscale: true,
  portsInUse: [], addresses: ["127.0.0.1", "192.0.2.10", "100.64.0.1"], redirects: [FWD.rules[0]],
  web: [{name: "emby", site: "media.example.com", path: "/", upstream: "http://127.0.0.1:8096", tls: "auto", insecure: false, description: "", enabled: true},
        {name: "qb", site: "media.example.com", path: "/qb", upstream: "http://127.0.0.1:8080", tls: "auto", insecure: false, description: "qBittorrent", enabled: false}],
  tcp: [{name: "ssh-to-nas", proto: "tcp", port: 2223, bind: "", host: "192.0.2.20", toPort: 22, description: "", enabled: true, state: "active"}]};
const SERVE = {TCP: {"443": {HTTPS: true}}, Web: {"homeserver.tail1234.ts.net:443": {Handlers: {"/": {Proxy: "http://127.0.0.1:8096"}}}},
  AllowFunnel: {"homeserver.tail1234.ts.net:443": true}};
const rule = (name, priority, direction, action, ports, protocol, source, extra = {}) => ({name, priority, direction, action,
    destinationPorts: ports, protocol, source, sourcePorts: "*", destination: {kind: "any"}, iface: "", description: "", ...extra});
const FW = {installed: true, canInstall: true, security: true, firewalld: false, active: true, cockpitPort: 9090, sshPort: 22, timezone: "Etc/UTC",
    interfaces: ["lo", "eth0", "tailscale0"], lockout: false, access: {cockpit: "some", ssh: "anywhere"},
    defaults: {incoming: "deny", outgoing: "allow", routed: "deny", ipv6: true, logging: "low"},
    counters: {available: true, since: Math.floor(Date.now() / 1000) - 3600, hits: {"inbound:ssh": {packets: 1234, bytes: 74040}, "inbound:Limit-2222-tcp": {packets: 7, bytes: 420}}},
    tags: {Tailscale: ["100.64.0.0/10"], PrivateNetworks: ["10.0.0.0/8"], LocalNetwork: ["192.0.2.0/24"]},
    rules: [rule("ssh", 100, "inbound", "allow", "22", "tcp", {kind: "any"}), rule("Limit-2222-tcp", 110, "inbound", "limit", "2222", "tcp", {kind: "any"}),
            rule("AllowTailscaleCockpit", 120, "inbound", "allow", "9090", "tcp", {kind: "tag", tag: "Tailscale"})],
    foreign: [{spec: "route allow in on wg0 out on eth0", route: true, comment: "", fromApp: ""}], ports: [{port: 22, proto: "tcp", process: "sshd", addresses: ["all"], allowed: "anywhere"}],
    blocked: [{at: NOW - 60, from: "203.0.113.50", to: "192.0.2.10", proto: "tcp", port: "3389", iface: "eth0"}]};
window.FW = FW;
window.kitTestConfirm = q => { (window.confirmed = window.confirmed || []).push(q.title); return true; };
window.stubSpawn = (argv, input, opts) => {
    argv = argv[0] === "timeout" ? argv.slice(2) : argv;
    window.ranCommands.push({ argv, admin: opts.superuser === "require", input });
    // GitHub, for the version panel: the main branch is newer than the latest release.
    if (argv[0] === "curl") return argv[argv.length - 1].includes("api.github.com") ? JSON.stringify({tag_name: "v1.0.0"}) : "9.9.9\n";
    if (argv[0] === "/usr/local/sbin/cockpit-plugins-update") return "== network\n  installing 9.9.9 from the main branch on GitHub\n";
    if (argv[0] === "/usr/local/sbin/cockpit-network-runner") {
        const c = argv[1], req = input ? JSON.parse(input) : null;
        if (c === "status") return JSON.stringify(NETSTATUS);
        if (c === "usage") return JSON.stringify(window.noVnstat ? {installed: false, interfaces: []} : USAGE);
        if (c === "connections") return JSON.stringify(CONNS);
        if (c === "checks") return JSON.stringify({publicIp: "203.0.113.77", at: NOW, checks: [{check: "Gateway", target: "192.0.2.1", ok: true, detail: "0.4 ms average"},
            {check: "Internet (1.1.1.1)", target: "1.1.1.1", ok: true, detail: "11.2 ms average"}, {check: "DNS", target: "one.one.one.one", ok: true, detail: "answered in 9 ms"},
            {check: "HTTPS", target: "one.one.one.one", ok: true, detail: "public address 203.0.113.77"}]});
        if (c === "forwarding") return JSON.stringify(FWD);
        if (c === "logs") { window.logArgs = argv.slice(2); return JSON.stringify({timezone: "Etc/UTC", hours: 24, truncated: false, entries: [
            {at: NOW - 300, type: "change", level: "info", title: "Firewall: added rule Allow-HTTPS", message: "by tester", ref: "20261215T101500Z-0a1b2c3d"},
            {at: NOW - 600, type: "service", level: "error", title: "caddy failed", message: "caddy.service: Failed with result 'exit-code'."},
            {at: NOW - 900, type: "firewall", level: "warning", title: "Blocked TCP from 198.51.100.20 to port 22", message: "IN=eth0 SRC=198.51.100.20 DPT=22"}]}); }
        if (c === "log") return JSON.stringify({text: "added rule Allow-HTTPS\nBy: tester\n"});
        if (c === "about") return JSON.stringify({version: NETSTATUS.version, runner: "/usr/local/sbin/cockpit-network-runner", settings: "/etc/cockpit-network",
            state: "/var/lib/cockpit-network", logs: "/var/log/cockpit-network", timezone: "Etc/UTC", systemd: true, notify: true});
        if (c === "proxy") return JSON.stringify(PROXY);
        if (c === "firewall") return JSON.stringify(FW);
        if (c === "firewall-rules") FW.pending = {expires: NOW + 60, seconds: 60, changes: ["firewall-rules save"]};
        if (c === "firewall-counters-reset") { window.countersReset = true; FW.counters = {available: true, since: Math.floor(Date.now() / 1000), hits: {"inbound:ssh": {packets: 0, bytes: 0}}}; return JSON.stringify(FW.counters); }
        if (c === "firewall-confirm" || c === "firewall-revert") { (window.changes = window.changes || []).push({c, req: {}}); delete FW.pending; return JSON.stringify({kept: true}); }
        if (c === "forwarding-change" || c === "proxy-change" || c === "firewall-rules" || c === "tailscale-key") { (window.changes = window.changes || []).push({c, req}); return JSON.stringify({changed: "done"}); }
        if (c === "vnstat-install") { window.noVnstat = false; return JSON.stringify({installed: "vnstat"}); }
        // Cloudflare Tunnel: starts not installed (unless a page says otherwise), then follows what is asked of it.
        const cfd = window.cfd = window.cfd || {installed: !window.noCloudflared, canInstall: true, systemd: true, version: "2026.12.2", unit: "", ours: false,
            state: "", enabled: false, tunnel: "", account: "", connections: null, hostnames: null, said: ""};
        if (c === "cloudflared") return JSON.stringify({...cfd, version: cfd.installed ? cfd.version : ""});
        if (c === "cloudflared-install") { cfd.installed = true; return JSON.stringify({installed: "cloudflared"}); }
        if (c === "cloudflared-update") { const from = cfd.version, to = cfd.latest || cfd.version; Object.assign(cfd, {version: to, latest: ""}); return JSON.stringify({from, to, updated: from !== to, restarted: from !== to && cfd.state === "active"}); }
        if (c === "cloudflared-setup") {
            window.cfdSetups = (window.cfdSetups || 0) + 1; window.cfdTokenLength = String(req.token || "").length;
            if (!/eyJ/.test(req.token || "")) return { fail: "That isn't a Cloudflare Tunnel token.", status: 1 };
            Object.assign(cfd, {unit: "cockpit-network-cloudflared.service", ours: true, state: "active", enabled: true, connections: 4,
                tunnel: "11111111-2222-3333-4444-555555555555", account: "0123456789abcdef0123456789abcdef",
                hostnames: [{hostname: "media.example.org", service: "http://localhost:8096", path: ""}, {hostname: "files.example.org", service: "https://192.0.2.20:8443", path: "/share"}]});
            return JSON.stringify({changed: "set up", tunnel: cfd.tunnel});
        }
        if (c === "cloudflared-off") { Object.assign(cfd, {state: "inactive", enabled: false, connections: null}); return JSON.stringify({changed: "off"}); }
        if (c === "cloudflared-on") { Object.assign(cfd, {state: "active", enabled: true, connections: 4}); return JSON.stringify({changed: "on"}); }
        if (c === "cloudflared-remove") { Object.assign(cfd, {unit: "", ours: false, state: "", enabled: false, tunnel: "", account: "", connections: null, hostnames: null}); return JSON.stringify({changed: "removed"}); }
        return JSON.stringify({});
    }
    if (argv[0] === "sh") return window.tsMissing ? { fail: "not found", status: 1 } : "/usr/bin/tailscale\n";
    if (argv[1] === "status") return JSON.stringify({ ...STATUS, BackendState: window.tsState });
    if (argv[1] === "debug") return JSON.stringify(argv[2] === "netmap" ? (window.noRules ? {} : NETMAP) : PREFS);
    // Pings: the router's own rules drop this server's ping, and cloud-vm can't be reached at all.
    if (argv[1] === "ping") return argv.includes("100.64.0.3") && argv.includes("--icmp") || argv.includes("100.64.0.5") ? { fail: "no reply", status: 1 } : "pong\n";
    if (argv[1] === "version") return "1.90.6\n";
    if (argv[1] === "serve" && argv[2] === "status") return JSON.stringify(SERVE);
    return "";
};
"""
PAGES = {"status": "Overview", "usage": "Usage", "firewall": "Firewall", "forwarding": "Port forwarding", "proxy": "Reverse proxy", "cloudflare": "Cloudflare Tunnel",
         "tailscale": "Connection", "devices": "Devices", "tailscale-settings": "Options", "logs": "Logs", "settings": "Settings"}

with tempfile.TemporaryDirectory() as folder:
    web = Path(folder)
    (web / "base1").mkdir()
    (web / "base1/cockpit.js").write_text((repo / "tests/ui/cockpit-stub.js").read_text())
    (web / "cockpit-network").symlink_to(repo)
    (web / "favicon.ico").write_bytes(b"")

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *args):
            pass

        def end_headers(self):
            # Cockpit's policy: styles and scripts only from files, never added inline (eval is allowed only for the test's own checks).
            self.send_header("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-eval'; connect-src 'self' ws: wss:; form-action 'self'; base-uri 'self'; object-src 'none'; font-src 'self' data:; img-src 'self' data:")
            super().end_headers()
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(web)))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{server.server_port}/cockpit-network/index.html"
    fixtures = (repo / "tests/fixtures.js").read_text()
    errors = []
    version = (repo / "VERSION").read_text().strip()
    with sync_playwright() as p:
        # UI_BROWSER=webkit runs the same checks in Safari's engine.
        browser = p.webkit.launch() if os.environ.get("UI_BROWSER") == "webkit" else \
            p.chromium.launch(channel=os.environ.get("UI_CHANNEL", "chrome"), args=["--no-sandbox"])

        def open_page(setup=""):
            page = browser.new_page(viewport={"width": 1280, "height": 900})
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
            page.on("dialog", lambda d: d.accept())
            page.add_init_script(fixtures + setup + SERVER)
            return page

        def commands(page, prefix):
            return [c for c in page.evaluate("window.ranCommands") if c["argv"][:len(prefix)] == prefix]

        def changes(page):
            return page.evaluate("window.changes || []")

        page = open_page()
        for n, (name, heading) in enumerate(PAGES.items()):
            page.goto(f"{base}?n={n}#/{name}")
            page.wait_for_selector(f"h1:has-text('{heading}')", timeout=10000)
            assert page.locator(".topbar .brand:has-text('Network')").count() == 1
            assert page.locator(f".topbar .brand:has-text('v{version}')").count() == 1
            assert (page.locator(".topbar .chip.state").count() == 1) == (name in ("tailscale", "devices", "tailscale-settings"))
            page.wait_for_timeout(300)
            shots(page, name)
        # Logs: Network's changes with details, its services and the firewall's blocks, filtered by type.
        page.goto(f"{base}?n=17#/logs")
        page.wait_for_selector(".log-table >> text=caddy failed", timeout=10000)
        assert page.evaluate("window.logArgs") == ["24"] and page.locator(".log-table tbody tr").count() == 3
        page.click(".seg button:text-is('Firewall')")
        assert page.locator(".log-table tbody tr").count() == 1
        page.click(".seg button:text-is('All')")
        page.click(".log-table button:text-is('Details')")
        page.wait_for_selector(".modal pre:has-text('By: tester')", timeout=10000)
        page.click(".modal button:text-is('Close')")
        # Settings: About and the link to the shared notifications.
        page.goto(f"{base}?n=18#/settings")
        page.wait_for_selector(".about-grid .mono:has-text('/var/log/cockpit-network')", timeout=10000)
        assert page.locator(".sidebar .sec:text-is('System')").count() == 1
        # Deleting a rule asks with the kit's dialog: Cancel keeps it.
        page.goto(f"{base}?n=18b#/forwarding")
        page.evaluate("delete window.kitTestConfirm")
        page.wait_for_selector(".panel button:text-is('Delete')", timeout=10000)
        before = len(page.evaluate("window.changes || []"))
        page.locator(".panel button:text-is('Delete')").first.click()
        page.click(".ck-dialog button.ck-cancel")
        page.wait_for_timeout(300)
        assert len(page.evaluate("window.changes || []")) == before, "cancelled: nothing changed"
        # The Overview's version panel: GitHub has a newer version; Update now runs the installer for this plugin only.
        page.goto(f"{base}?n=19#/status")
        page.wait_for_selector(".pu >> text=Update available: v9.9.9 (main branch)", timeout=10000)
        page.click(".pu button:text-is('Update now')")
        page.wait_for_selector(".pu >> text=Finished: reload Cockpit to load the new version", timeout=10000)
        ran = [c for c in page.evaluate("window.ranCommands") if c["argv"][0] == "/usr/local/sbin/cockpit-plugins-update"]
        assert ran and ran[0]["argv"] == ["/usr/local/sbin/cockpit-plugins-update", "--user", "tester", "--only", "network"] and ran[0]["admin"], ran
        page.evaluate("sessionStorage.clear()")
        # Status: interfaces, live traffic from /proc/net/dev, and the connectivity checks.
        page.goto(f"{base}?n=20#/status")
        page.wait_for_selector(".net-table tr:has-text('eth0') >> text=192.0.2.10/24", timeout=10000)
        assert page.locator(".net-table tr:has-text('lo')").count() == 0, "loopback is hidden until asked for"
        page.wait_for_selector(".net-table tr:has-text('eth0') div.rx:has-text('bit/s')", timeout=10000)
        page.wait_for_selector(".net-table tr:has-text('eth0') svg.spark polyline", state="attached", timeout=10000)
        # The graph's range: 1 to 30 minutes, remembered; long ranges are averaged into at most 120 points.
        assert page.locator("select[aria-label='Traffic graph range'] option").all_inner_texts() == \
            ["Last 1 minute", "Last 2 minutes", "Last 5 minutes", "Last 10 minutes", "Last 30 minutes"]
        assert page.input_value("select[aria-label='Traffic graph range']") == "2"
        page.select_option("select[aria-label='Traffic graph range']", "30")
        assert page.evaluate("localStorage.getItem('cockpit-network:traffic-range')") == "30"
        assert page.input_value("select[aria-label='Traffic graph range']") == "30"
        win = page.evaluate("""(() => { const t = Date.now(), s = Array.from({length: 900}, (_, i) => ({at: t - (899 - i) * 2000, rx: i, tx: 1}));
            const w30 = trafficWindow(s, 30), w1 = trafficWindow(s, 1); return [w30.shown.length, w1.shown.length, Math.round(w30.shown[0].rx)] })()""")
        assert win[0] <= 120 and win[0] >= 100 and win[1] == 31 and win[2] < 10, win
        page.wait_for_selector(".net-table tr:has-text('eth0') .spark-sub:has-text('peak')", timeout=10000)
        page.select_option("select[aria-label='Traffic graph range']", "2")
        page.click("button:text-is('Run checks')")
        page.wait_for_selector("text=203.0.113.77", timeout=10000)
        assert page.locator("table.grid >> text=Failed").count() == 0
        # Usage: bars per day, switching to hours; connections by program; installing vnStat when missing.
        page.goto(f"{base}?n=21#/usage")
        page.wait_for_selector(".uchart .uslot", timeout=10000)
        assert page.locator(".uchart .uslot").count() == 15 and page.locator(".uslot.current").count() == 1
        # The bars, gridlines and axis labels are drawn at their heights (the tallest bar near the top of the plot).
        tallest = page.evaluate("Math.max(...[...document.querySelectorAll('.ubar')].map(b => b.getBoundingClientRect().height))")
        spread = page.evaluate("(() => { const t = [...document.querySelectorAll('.uaxis span')].map(s => s.getBoundingClientRect().top); return Math.max(...t) - Math.min(...t) })()")
        assert tallest > 150 and spread > 150, (tallest, spread)
        assert page.locator(".ustat:has-text('Received (in)') >> text=66.4 GB").count() == 1, page.locator(".ustats").inner_text()
        assert page.locator(".ustat:has-text('Busiest day') >> text=9.7 GB").count() == 1
        ticks = page.locator(".uaxis span").all_inner_texts()
        assert ticks[0] == "0" and ticks[-1] == "10 GB", ticks  # round steps, the top at or above the largest bar
        page.hover(".uslot:nth-child(17)")  # the 12th day (the grid lines come first)
        page.wait_for_selector(".utip:not([hidden]) >> text=8.4 GB", timeout=5000)
        assert page.locator(".utip >> text=9.7 GB").count() == 1, "the tooltip shows in, out and the total"
        if os.environ.get("UI_SHOTS"):
            page.screenshot(path=os.path.join(os.environ["UI_SHOTS"], "network-usage-hover.png"))
        page.click("button:text-is('Show table')")
        assert page.locator(".utable tbody tr").count() == 15 and page.locator(".utable tbody tr").first.inner_text().find("so far") > 0
        page.click("button:text-is('Show chart')")
        page.click(".seg button:text-is('24 hours')")
        assert page.locator(".uchart .uslot").count() == 24
        page.click(".seg button:text-is('6 hours')")
        assert page.locator(".uchart .uslot").count() == 72
        labels = [t for t in page.locator(".uchart .ux").all_inner_texts() if t]
        assert 6 <= len(labels) <= 13 and labels[-1] == "13:55", labels
        overlap = page.evaluate("""(() => { const r = [...document.querySelectorAll('.uchart .ux')].filter(e => e.textContent).map(e => e.getBoundingClientRect());
            return r.some((b, i) => i && b.left < r[i - 1].right + 4) })()""")
        assert not overlap, "the time labels don't overlap"
        page.click(".seg button:text-is('30 days')")
        assert page.locator("td.name:text-is('EmbyServer')").count() == 1
        # Port forwarding: list, conflict, add a forward, toggle.
        page.goto(f"{base}?n=22#/forwarding")
        page.wait_for_selector(".fwd-table tr:has-text('NAS-SSH') >> text=192.0.2.20:22", timeout=10000)
        assert page.locator(".fwd-table tr:has-text('Web-HTTP-to-Cockpit') >> text=caddy also listens").count() == 1
        assert page.locator(".fwd-table tr:has-text('Old-game') >> text=Disabled").count() == 1
        for sel in (".fwd-table",):
            rows = page.locator(f"{sel} tbody .row-actions").evaluate_all("els => els.map(e => { const b = [...e.children].map(c => c.getBoundingClientRect()); return [Math.round(b[0].top), Math.round(b[b.length - 1].top), Math.round(b[b.length - 1].right)] })")
            assert rows and all(r[0] == r[1] for r in rows), f"row buttons stay on one line: {rows}"
            assert len({r[2] for r in rows}) == 1, f"row buttons end at the same edge: {rows}"
        page.click("button:text-is('Add')")
        page.click(".modal [aria-label='Kind'] button:has-text('Forward')")
        page.fill(".modal input[aria-label='Incoming port']", "8443")
        page.fill(".modal input[aria-label='Forward to address']", "192.0.2.30")
        page.fill(".modal input[aria-label='Destination port']", "443")
        page.fill(".modal input[aria-label='Name']", "NAS-web")
        shots(page, "forwarding-add", ready=".modal", reload=False) if False else None
        page.locator(".modal button:text-is('Add')").click()
        page.wait_for_function("(window.changes || []).length === 1", timeout=10000)
        req = changes(page)[0]
        assert req["c"] == "forwarding-change" and req["req"]["rule"]["kind"] == "forward" and req["req"]["rule"]["toHost"] == "192.0.2.30" \
            and req["req"]["rule"]["port"] == 8443 and req["req"]["rule"]["toPort"] == 443, req
        page.wait_for_selector(".overlay", state="detached", timeout=10000)
        page.click(".fwd-table tr:has-text('Old-game') button:text-is('Enable')")
        page.wait_for_function("(window.changes || []).length === 2", timeout=10000)
        assert changes(page)[1]["req"] == {"op": "toggle", "name": "Old-game", "enabled": True}
        # Proxy: Caddy sites, the port 80 warning, Serve/Funnel shares, TCP proxies; add one of each.
        page.goto(f"{base}?n=23#/proxy")
        page.wait_for_selector("td.mono:text-is('media.example.com/qb')", timeout=10000)
        assert page.locator("text=Port forwarding redirects 80").count() == 1
        page.wait_for_selector("text=https://homeserver.tail1234.ts.net", timeout=10000)
        assert page.locator("text=Internet (Funnel)").count() == 1
        assert page.locator("td.mono:text-is('TCP 2223')").count() == 1
        page.locator(".panel:has-text('Web reverse proxy') button:text-is('Add')").click()
        page.fill(".modal input[aria-label='Name']", "plex")
        page.fill(".modal input[aria-label='Address']", "plex.example.com")
        page.fill(".modal input[aria-label='Send to']", "127.0.0.1:32400")
        page.locator(".modal button:text-is('Add')").click()
        page.wait_for_function("(window.changes || []).length === 1", timeout=10000)
        item = changes(page)[0]["req"]
        assert item["kind"] == "web" and item["item"]["site"] == "plex.example.com" and item["item"]["tls"] == "internal", item
        page.wait_for_selector(".overlay", state="detached", timeout=10000)
        page.locator(".panel:has-text('Tailscale Serve') button:text-is('Share')").click()
        page.select_option(".modal select[aria-label='Share with']", "funnel")
        assert page.locator(".modal select[aria-label='Kind'] option[value=tcp]").is_disabled()
        page.select_option(".modal select[aria-label='Port']", "8443")
        page.fill(".modal input[aria-label='Send to']", "8096")
        page.locator(".modal button:text-is('Share')").click()
        page.wait_for_function("window.ranCommands.some(c => c.argv.join(' ') === 'tailscale funnel --bg --https=8443 http://127.0.0.1:8096')", timeout=10000)
        page.wait_for_selector(".overlay", state="detached", timeout=10000)
        page.click("tr:has-text('homeserver.tail1234.ts.net') button:text-is('Stop sharing')")
        page.wait_for_function("window.ranCommands.some(c => c.argv.join(' ') === 'tailscale funnel --https=443 off')", timeout=10000)
        page.locator(".panel:has-text('TCP and UDP') button:text-is('Add')").click()
        page.fill(".modal input[aria-label='Name']", "dns")
        page.select_option(".modal select[aria-label='Protocol']", "udp")
        page.fill(".modal input[aria-label='Listen on port']", "5353")
        page.fill(".modal input[aria-label='Send to host']", "192.0.2.1")
        page.fill(".modal input[aria-label='Send to port']", "53")
        page.locator(".modal button:text-is('Add')").click()
        page.wait_for_function("(window.changes || []).length === 2", timeout=10000)
        item = changes(page)[1]["req"]
        assert item["kind"] == "tcp" and item["item"]["proto"] == "udp" and item["item"]["toPort"] == 53, item
        # Firewall, read only: managed in Security now. Rules, counts and other ufw rules are shown; nothing can be changed here.
        page.goto(f"{base}?n=24#/firewall")
        page.wait_for_selector(".fw-table tr:has-text('AllowTailscaleCockpit') >> text=Tailscale", timeout=10000)
        assert page.locator(".fw-table tr:has-text('Limit-2222-tcp') >> text=\"Limit\"").count() == 1
        assert page.locator(".fw-table tr:has-text('ssh') td.num").first.inner_text() == f"{1234:,}"
        assert page.locator(".fw-table tr:has-text('AllowTailscaleCockpit') td.num").inner_text() == "0"
        assert page.locator(".fw-table tr:has-text('DenyAllInBound') td.num").inner_text() == "—"
        assert page.locator(".foreign >> text=ufw route allow in on wg0 out on eth0").count() == 1
        assert page.locator(".fw-managed >> text=The firewall is managed in Security now.").count() == 1
        for label in ("Add", "Edit", "Delete", "Disable", "Import", "Export", "Reset counts", "Turn off", "Turn on", "Import as security rules", "Add inbound rule", "Save"):
            assert page.locator(f"main button:text-is('{label}')").count() == 0, f"{label} is in Security now"
        assert page.locator(".fw-table input[type=checkbox]").count() == 0
        page.click(".fw-managed button:text-is('Manage in Security')")
        assert page.evaluate("window.jumped") == "/cockpit-security/firewall"
        shots(page, "firewall", ready=".fw-managed", reload=False)
        # Without Security installed, the button opens Updates > Plugins.
        page.evaluate("window.FW.security = false")
        page.click(".fw-toolbar button:text-is('Refresh')")
        page.wait_for_selector(".fw-managed button:text-is('Install Security')", timeout=10000)
        page.click(".fw-managed button:text-is('Install Security')")
        assert page.evaluate("window.jumped") == "/cockpit-updates/plugins"
        # A change made with Network 1.7 and still waiting to be kept can be kept here.
        page.evaluate("window.FW.security = true; window.FW.pending = {expires: Math.floor(Date.now() / 1000) + 60, seconds: 60, changes: ['firewall-rules save']}")
        page.click(".fw-toolbar button:text-is('Refresh')")
        page.wait_for_selector(".fw-pending >> text=Keep these firewall changes?", timeout=10000)
        page.click(".fw-pending button:text-is('Keep changes')")
        page.wait_for_selector(".fw-pending", state="detached", timeout=10000)
        assert any(c["c"] == "firewall-confirm" for c in changes(page))
        assert not any(c["c"] == "firewall-rules" for c in changes(page)), "nothing else changed"
        page.close()

        # Limited access: only the lock screen; nothing about the network is read or shown.
        page = open_page("window.limitedAccess = true;")
        for route in ("status", "firewall", "tailscale-settings"):
            page.goto(f"{base}?n=lim-{route}#/{route}")
            page.wait_for_selector("h1:text-is('Administrative access needed')", timeout=10000)
            assert page.locator(".sidebar").count() == 0 and page.locator(".topbar >> text=Limited access").count() == 1
            page.wait_for_timeout(2500)  # past the first traffic sample and status poll
            ran = page.evaluate("window.ranCommands || []")
            assert ran == [], f"nothing runs without administrative access: {ran}"
            assert page.locator("text=192.0.2.10").count() == 0
        shots(page, "locked")
        page.close()

        # vnStat missing: Install button.
        page = open_page("window.noVnstat = true;")
        page.goto(f"{base}#/usage")
        page.wait_for_selector("button:text-is('Install vnStat')", timeout=10000)
        page.click("button:text-is('Install vnStat')")
        page.wait_for_function("window.ranCommands.some(c => c.argv[1] === 'vnstat-install' && c.admin)", timeout=10000)
        page.close()

        # Tailscale pages (from the Tailscale plugin).
        page = open_page()
        page.goto(f"{base}?n=10#/tailscale")
        page.wait_for_selector("text=100.64.0.1", timeout=10000)
        assert page.locator("text=can't reach the configured DNS servers").count() == 1
        assert page.locator(".ck-tile:has-text('Exit node') >> text=router").count() == 1
        assert page.locator(".ck-tile:has-text('Devices online') >> text=3 of 4").count() == 1
        page.goto(f"{base}?n=11#/devices")
        page.wait_for_selector("text=laptop", timeout=10000)
        # Devices opens as a map: this server, then each online device under the path it is reached by.
        page.wait_for_selector(".tsmap .tsmap-dev", timeout=10000)
        assert page.locator("table.grid").count() == 0 and page.locator(".tsmap-dev").count() == 3 and page.locator(".tsmap-self").count() == 1
        kinds = page.evaluate("[...document.querySelectorAll('.tsmap-branch')].map(b => [b.className.replace('tsmap-branch ', ''), b.querySelector('.tsmap-pill').innerText.replace(/\\s+/g, ' ').trim(), b.querySelectorAll('.tsmap-dev').length])")
        assert sum(k[2] for k in kinds) == 3 and all(k[0] in ("direct", "relay", "idle") for k in kinds) and kinds == sorted(kinds, key=lambda k: {"direct": 0, "relay": 1, "idle": 2}[k[0]]), kinds
        assert page.locator(".ck-tile:has-text('Online') >> text=3 of 4").count() == 1 and page.locator(".ck-tile:has-text(\"Can't be reached\") >> text=Not tested").count() == 1
        assert page.locator(".tsmap-dot.none").count() >= 3 and page.locator(".tsmap-detail").count() == 0
        # Choosing a device shows its details under the map, with what it may reach here once the rules arrive.
        page.click(".tsmap-dev:has-text('router')")
        page.wait_for_selector(".tsmap-detail >> text=Some ports", timeout=10000)
        detail = page.locator(".tsmap-detail").inner_text()
        assert "22, 8000-8101" in detail and "100.64.0." in detail and page.locator(".tsmap-dev.on").count() == 1
        page.click("button:has-text('Test access')")
        page.wait_for_selector(".tsmap-detail >> text=its access rules or its own firewall drop the ping", timeout=15000)
        page.wait_for_selector("button:has-text('Test access'):not([disabled])", timeout=15000)
        assert page.locator(".tsmap-dev:has-text('laptop') .tsmap-dot.ok").count() == 1 and page.locator(".tsmap-dev:has-text('router') .tsmap-dot.bad").count() == 1
        assert page.locator(".ck-tile:has-text(\"Can't be reached\") >> text=of 3 tested").count() == 1
        shots(page, "devices-map", ".tsmap") if "shots" in globals() else None
        page.select_option("select[data-fk=show]", "all")
        assert page.locator(".tsmap-branch.offline .tsmap-dev").count() == 1 and page.locator(".tsmap-dev").count() == 4
        page.select_option("select[data-fk=show]", "online")
        # The table is one press away, and the choice is remembered.
        page.click(".seg button:has-text('Table')")
        page.wait_for_selector("table.grid tbody tr", timeout=5000)
        assert page.locator(".tsmap").count() == 0 and page.evaluate("localStorage.getItem('network:devices-view')") == "table"
        page.reload()
        page.wait_for_selector("text=laptop", timeout=10000)
        rows = page.locator("table.grid tbody tr")
        assert rows.count() == 3 and page.locator("tr:has-text('phone')").count() == 0 and page.locator("text=3 of 4 devices").count() == 1
        assert page.locator("select[data-fk=show] option").all_inner_texts() == ["Online (3)", "All devices (4)", "Offline (1)"]
        # What each device may reach here, from the rules Tailscale gave this server.
        page.wait_for_selector("tr:has-text('laptop') >> text=Everything", timeout=10000)
        router = page.locator("tr:has-text('router')")
        assert "Some ports" in router.inner_text() and "22, 8000-8101" in router.inner_text()
        cloud = page.locator("tr:has-text('cloud-vm')")
        assert "Nothing" in cloud.inner_text() and "Likely yes" in cloud.inner_text()
        assert commands(page, ["tailscale", "debug", "netmap"])[-1]["admin"]
        # Whether this server can reach them: tested with Tailscale's pings, for the devices listed.
        page.click("button:has-text('Test access')")
        page.wait_for_selector("tr:has-text('cloud-vm') >> text=No connection to it", timeout=15000)
        assert page.locator("tr:has-text('laptop') td").nth(5).inner_text() == "Yes"
        assert "its access rules or its own firewall drop the ping" in router.inner_text()
        pings = [c["argv"] for c in commands(page, ["tailscale", "ping"])]
        assert sorted(a[-1] for a in pings if "--icmp" in a) == ["100.64.0.2", "100.64.0.3", "100.64.0.5"] and not any(c["admin"] for c in commands(page, ["tailscale", "ping"]))
        shots(page, "devices-access") if "shots" in globals() else None
        page.select_option("select[data-fk=show]", "offline")
        assert rows.count() == 1 and "Ping only" in page.locator("tr:has-text('phone')").inner_text() and page.locator("text=Last seen 3 h ago").count() == 1
        page.select_option("select[data-fk=show]", "all")
        assert rows.count() == 4
        page.fill("input[type=search]", "phone")
        assert page.locator("table.grid tbody tr").count() == 1 and page.locator("text=Last seen 3 h ago").count() == 1
        page.fill("input[type=search]", "")
        page.select_option("select[data-fk=show]", "online")
        page.locator("tr:has-text('cloud-vm') >> button:has-text('Use as exit node')").click()
        page.locator(".modal button:has-text('Use exit node')").click()
        page.wait_for_function("window.ranCommands.some(c => c.argv.join(' ') === 'tailscale set --exit-node=100.64.0.5')", timeout=5000)
        assert commands(page, ["tailscale", "set"])[-1]["admin"]
        # Opened from another page, Devices still reads the access rules (they are asked for when it comes on screen).
        page.evaluate("localStorage.removeItem('network:devices-view')")
        page.goto(f"{base}?n=121#/tailscale")
        page.wait_for_selector(".ck-tile:has-text('Devices online')", timeout=10000)
        before = len(commands(page, ["tailscale", "debug", "netmap"]))
        page.click(".sidebar a[href='#/devices']")
        page.wait_for_selector(".tsmap-dev:has-text('laptop')", timeout=10000)
        page.click(".tsmap-dev:has-text('laptop')")
        page.wait_for_selector(".tsmap-detail >> text=Everything", timeout=10000)
        assert before == 0 and len(commands(page, ["tailscale", "debug", "netmap"])) >= 1
        page.goto(f"{base}?n=12#/tailscale-settings")
        page.wait_for_selector("text=Tailscale SSH", timeout=10000)
        page.locator(".opt:has-text('Tailscale SSH') .switch").click()
        page.wait_for_function("window.ranCommands.some(c => c.argv.join(' ') === 'tailscale set --ssh=true')", timeout=5000)
        before = len(commands(page, ["tailscale", "set"]))
        page.fill("[data-fk=routes]", "192.0.2.0/24, 10.0.0.0/33")
        page.click("button:has-text('Save')")
        page.wait_for_selector(".ck-toast.bad:has-text('not a network')", timeout=5000)
        assert len(commands(page, ["tailscale", "set"])) == before, "an invalid route ran nothing"
        page.fill("[data-fk=routes]", "192.0.2.0/24, 10.0.0.0/8")
        page.click("button:has-text('Save')")
        page.wait_for_function("window.ranCommands.some(c => c.argv.join(' ') === 'tailscale set --advertise-routes=192.0.2.0/24,10.0.0.0/8')", timeout=5000)
        # Auth key: logging in again with a key from the admin console; the key is cleared afterwards.
        assert page.locator(f".panel:has-text('About') >> text=Network {VERSION}").count() == 1
        page.fill("[data-fk=authkey]", "tskey-auth-kTEST123-abcdefghijklmnop")
        page.fill("[data-fk=authname]", "nas-2")
        page.click("button:has-text('Log in again with key')")
        page.wait_for_function("(window.changes || []).some(c => c.c === 'tailscale-key')", timeout=5000)
        sent = [c for c in changes(page) if c["c"] == "tailscale-key"][0]["req"]
        assert sent == {"key": "tskey-auth-kTEST123-abcdefghijklmnop", "hostname": "nas-2"}, sent
        page.wait_for_function("document.querySelector('[data-fk=authkey]').value === ''", timeout=5000)
        assert not any("tskey-" in " ".join(c["argv"]) for c in page.evaluate("window.ranCommands")), "the key never goes on a command line"
        page.click("button:has-text('Disconnect')")
        page.locator(".modal button:has-text('Disconnect')").click()
        page.wait_for_function("window.ranCommands.some(c => c.argv.join(' ') === 'tailscale down')", timeout=5000)
        page.close()
        # Cloudflare Tunnel: install, set up from a pasted token, see what it publishes, turn it off and on, remove it.
        page = open_page('window.noCloudflared = true;')
        page.goto(f"{base}#/cloudflare")
        page.wait_for_selector("text=1. Install cloudflared", timeout=10000)
        token = page.locator("#app input[type=password]")
        assert token.count() == 1, "the token box is on the page before cloudflared is installed"
        assert page.locator("button:has-text('Install cloudflared and set up')").count() == 1
        shots(page, "cloudflare-install") if "shots" in globals() else None
        token = page.locator("#app input[type=password]")
        page.click("button:text-is('Install cloudflared')")
        page.wait_for_selector("button:has-text('Set up and turn on')", timeout=10000)
        assert page.locator("text=cloudflared 2026.12.2 is installed").count() == 1
        page.click("button:has-text('Set up and turn on')")
        page.wait_for_selector("text=Paste the token first", timeout=5000)
        token.fill("not a token")
        page.click("button:has-text('Set up and turn on')")
        page.wait_for_selector("text=isn't a Cloudflare Tunnel token", timeout=5000)
        page.wait_for_selector("button:has-text('Set up and turn on'):not([disabled])", timeout=5000)
        assert token.input_value() == "not a token", "what was pasted stays in the box after an error"
        token.fill("sudo cloudflared service install eyJhIjoiMDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWYifQ")
        page.click("button:has-text('Set up and turn on')")
        page.wait_for_selector(".ck-tile:has-text('Tunnel') >> text=Connected", timeout=10000)
        assert page.locator("text=4 connections to Cloudflare").count() == 1
        sent = [c for c in page.evaluate("window.ranCommands") if c["argv"][-1] == "cloudflared-setup"]
        assert sent and all(c["admin"] for c in sent) and "eyJ" not in json.dumps([c["argv"] for c in page.evaluate("window.ranCommands")]), "the token is sent as input, never in a command line"
        assert "eyJ" not in page.content(), "and it isn't left on the page"
        body = page.inner_text("#app")
        assert "11111111-2222-3333-4444-555555555555" in body and "media.example.org" in body and "http://localhost:8096" in body and "files.example.org /share" in body
        assert page.locator("a[href='https://files.example.org/share']").count() == 1
        page.click("button:has-text('Turn off')")
        page.wait_for_selector(".ck-tile:has-text('Tunnel') >> text=Off", timeout=10000)
        page.click("button:has-text('Turn on')")
        page.wait_for_selector(".ck-tile:has-text('Tunnel') >> text=Connected", timeout=10000)
        page.click("button:has-text('Replace token…')")
        assert page.locator(".modal >> text=Replace the tunnel token").count() == 1
        page.click(".modal button:has-text('Cancel')")
        page.click("button:has-text('Remove…')")
        page.wait_for_selector("button:has-text('Set up and turn on')", timeout=10000)
        assert page.locator("#app input[type=password]").input_value() == "", "the box is empty again"
        assert page.evaluate("window.confirmed") == ["Turn the tunnel off", "Remove the tunnel from this server"], "both are asked first"
        asked = [c["argv"][-1] for c in page.evaluate("window.ranCommands") if str(c["argv"][-1]).startswith("cloudflared-")]
        assert asked == ["cloudflared-install", "cloudflared-setup", "cloudflared-setup", "cloudflared-off", "cloudflared-on", "cloudflared-remove"], asked
        page.close()
        # Token first: pasted before cloudflared is installed, one button installs and sets up.
        page = open_page('window.noCloudflared = true;')
        page.goto(f"{base}#/cloudflare")
        page.wait_for_selector("button:has-text('Install cloudflared and set up')", timeout=10000)
        page.fill("#app input[type=password]", "eyJhIjoiMDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWYifQ")
        page.click("button:has-text('Install cloudflared and set up')")
        page.wait_for_selector(".ck-tile:has-text('Tunnel') >> text=Connected", timeout=10000)
        asked = [c["argv"][-1] for c in page.evaluate("window.ranCommands") if str(c["argv"][-1]).startswith("cloudflared-")]
        assert asked == ["cloudflared-install", "cloudflared-setup"], asked
        # Updating cloudflared itself: offered by name when a newer one is known, asked first while the tunnel is on.
        assert page.locator("button:has-text('Update cloudflared')").count() == 0, "not offered when it can't be updated here"
        page.evaluate("Object.assign(window.cfd, {canUpdate: true, latest: '2026.12.3'})")
        page.click("button[title='Reload'], button[aria-label='Reload']")
        page.wait_for_selector("button:has-text('Update cloudflared to 2026.12.3')", timeout=10000)
        assert page.locator(".ck-tile:has-text('cloudflared') >> text=2026.12.3 is available").count() == 1
        page.click("button:has-text('Update cloudflared to 2026.12.3')")
        page.wait_for_selector("text=Updated cloudflared from 2026.12.2 to 2026.12.3. The tunnel restarted onto it.", timeout=10000)
        page.wait_for_selector("button:text-is('Update cloudflared')", timeout=10000)
        assert page.evaluate("window.confirmed") == ["Update cloudflared"]
        page.click("button:text-is('Update cloudflared')")
        page.wait_for_selector("text=cloudflared 2026.12.3 is already the newest.", timeout=10000)
        assert "eyJ" not in page.content() and "eyJ" not in json.dumps([c["argv"] for c in page.evaluate("window.ranCommands")])
        page.close()
        # A tunnel from cloudflared's own installer: shown and switched as it is, with no Replace or Remove.
        page = open_page("""window.cfd = {installed: true, canInstall: true, systemd: true, version: "2026.12.2", unit: "cloudflared.service", ours: false, state: "active",
            enabled: true, tunnel: "", account: "", connections: 4, said: "",
            hostnames: [{hostname: "media.example.org", service: "http://localhost:8096", path: ""}, {hostname: "files.example.org", service: "https://192.0.2.20:8443", path: "/share"}]};""")
        page.goto(f"{base}#/cloudflare")
        page.wait_for_selector("text=Set up with cloudflared's own installer", timeout=10000)
        assert page.locator("button:has-text('Turn off')").count() == 1 and page.locator("button:has-text('Replace token…'), button:has-text('Remove…')").count() == 0
        shots(page, "cloudflare", ".ck-tile")
        page.close()
        page = open_page('window.tsState = "Stopped";')
        page.goto(f"{base}#/tailscale")
        page.wait_for_selector("text=Tailscale is disconnected", timeout=10000)
        page.click(".banner button:has-text('Connect')")
        page.wait_for_function("window.ranCommands.some(c => c.argv.join(' ') === 'tailscale up')", timeout=5000)
        page.close()
        page = open_page('window.tsState = "NeedsLogin";')
        page.goto(f"{base}#/tailscale")
        page.wait_for_selector("text=isn't logged in to Tailscale", timeout=10000)
        page.close()
        page = open_page('window.tsMissing = true;')
        page.goto(f"{base}#/tailscale-settings")
        page.wait_for_selector("text=Tailscale isn't installed", timeout=10000)
        page.close()
        browser.close()
    server.shutdown()
    assert not errors, "\n".join(errors)
print("All 11 Network pages drew without errors; Cloudflare Tunnel install, set-up, on/off and removal, Logs (changes, services, firewall) and Settings, live traffic, checks, usage, port forwarding, web/TCP/Tailscale proxies, firewall and the Tailscale pages work.")
