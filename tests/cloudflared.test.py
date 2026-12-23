#!/usr/bin/python3
"""Cloudflare Tunnel tests for cockpit-network-runner, with stand-in commands and temporary folders: which tokens are
accepted, that the token only ever lands in a root-only file (never a unit, a command line or the change record), the
service that is written, status from systemd, cloudflared's readiness answer and its log, on/off, removal, an existing
tunnel from cloudflared's own installer, and the package source added on install. Nothing is changed on this machine."""
import base64
import http.server
import importlib.machinery
import json
import stat
import sys
import tempfile
import threading
from pathlib import Path

sys.dont_write_bytecode = True
m = importlib.machinery.SourceFileLoader("cockpit_network_cfd_test", str(Path(__file__).resolve().parents[1] / "cockpit-network-runner")).load_module()


def fails(fn, text):
    try:
        fn()
    except RuntimeError as error:
        assert text in str(error), f"expected {text!r} in {error}"
        return
    raise AssertionError(f"expected an error containing {text!r}")


def make_token(tunnel="11111111-2222-3333-4444-555555555555", account="0123456789abcdef0123456789abcdef", secret="c2VjcmV0LXNlY3JldC1zZWNyZXQtc2VjcmV0LXNlY3JldA=="):
    return base64.b64encode(json.dumps({"a": account, "t": tunnel, "s": secret}).encode()).decode()


TOKEN = make_token()
real_key = m.cfd_key
# What is accepted: the token, or the whole command Cloudflare shows, in either base64 alphabet and without padding.
assert m.cfd_token(TOKEN) == (TOKEN, "11111111-2222-3333-4444-555555555555", "0123456789abcdef0123456789abcdef")
assert m.cfd_token(f"  sudo cloudflared service install {TOKEN}\n")[0] == TOKEN
assert m.cfd_token(f"cloudflared.exe service install {TOKEN.rstrip('=')}")[1].startswith("11111111")
assert m.cfd_token(TOKEN.replace("+", "-").replace("/", "_"))[2] == "0123456789abcdef0123456789abcdef"
for bad in ("", None, 5, "sudo cloudflared service install", "tskey-auth-abcdefgh-ijklmnopqrstuvwxyz0123456789ABCDEFGHIJ", "A" * 80,
            base64.b64encode(b'{"a": "x", "t": "y", "s": "z"}' + b" " * 20).decode(), make_token(tunnel="not-a-tunnel-id-not-a-tunnel-id-xxxx"),
            make_token(account="short" * 4), make_token(secret=""), base64.b64encode(b"[1, 2, 3]" + b" " * 40).decode(),
            f"{TOKEN}; reboot"[:20], "$(reboot)" + "x" * 50):
    fails(lambda: m.cfd_token(bad), "isn't a Cloudflare Tunnel token")

tmp = Path(tempfile.mkdtemp())
m.ETC, m.UNITS, m.STATE, m.LOGS = tmp / "etc/cockpit-network", tmp / "systemd", tmp / "state", tmp / "logs"
m.CFD_ENV, m.CFD_KEYRING, m.CFD_SOURCE = m.ETC / "cloudflared.env", tmp / "keyrings/cloudflare-main.gpg", tmp / "apt/cloudflared.list"
for folder in (m.ETC, m.UNITS, m.STATE, m.LOGS, tmp / "apt"):
    folder.mkdir(parents=True)
m.ensure = lambda: None
records = []
m.log_change = lambda action, details, area="Network": records.append((action, details, area))
ran, state = [], {"installed": True, "systemd": True, "active": "inactive", "enabled": "disabled", "journal": "", "apt": 0}
m.shutil.which = lambda name: f"/usr/bin/{name}" if name != "cloudflared" or state["installed"] else None
m.has_systemd = lambda: state["systemd"]
m.systemctl = lambda verb, unit: state["active"] if verb == "is-active" else state["enabled"]


def tool(argv, text=None, timeout=30):
    ran.append(list(argv))
    out, code = "", 0
    if argv[1:] == ["--version"]:
        out = f"cloudflared version {state.get('version', '2026.12.2')} (built 2026-12-17-17:19 UTC)\n"
    elif argv[0] == "dpkg-query":
        out = "install ok installed" if state.get("packaged") else ""
    elif argv[0] == "apt-cache":
        out = f"cloudflared:\n  Installed: {state.get('version', '2026.12.2')}\n  Candidate: {state.get('offered', '2026.12.2')}\n"
    elif argv[0] == "journalctl":
        out = state["journal"]
    elif argv[0] == "apt-get":
        code = state["apt"]
        if "install" in argv and not code:
            state["installed"] = True
            if "--only-upgrade" in argv:
                state["version"] = state.get("offered", state.get("version", "2026.12.2"))
    return m.subprocess.CompletedProcess(argv, code, out, "apt said no" if code else "")


m.tool = tool
everything = lambda: json.dumps([ran, records]) + "".join(p.read_text(errors="replace") for p in tmp.rglob("*") if p.is_file() and p != m.CFD_ENV)  # noqa: E731

# Nothing set up yet.
status = m.cfd_status()
assert (status["installed"], status["version"], status["unit"], status["ours"], status["tunnel"], status["connections"], status["hostnames"]) == (
    True, "2026.12.2", "", False, "", None, None), status
fails(lambda: m.cfd_switch(True), "No tunnel is set up yet")
fails(m.cfd_remove, "didn't set this tunnel up")
fails(lambda: m.cfd_setup({"token": "nonsense"}), "isn't a Cloudflare Tunnel token")
fails(lambda: m.cfd_setup({}), "isn't a Cloudflare Tunnel token")
assert not list(m.UNITS.iterdir()) and not m.CFD_ENV.exists(), "a refused token writes nothing"

# Set up: the token goes into a file only root can read, and nowhere else.
ran.clear()
result = m.cfd_setup({"token": f"sudo cloudflared service install {TOKEN}"})
assert result == {"changed": "set up", "tunnel": "11111111-2222-3333-4444-555555555555"}
assert m.CFD_ENV.read_text() == f"TUNNEL_TOKEN={TOKEN}\n" and stat.S_IMODE(m.CFD_ENV.stat().st_mode) == 0o600
unit = (m.UNITS / m.CFD_UNIT).read_text()
assert f"EnvironmentFile={m.CFD_ENV}" in unit and "ExecStart=/usr/bin/cloudflared --no-autoupdate tunnel --metrics 127.0.0.1:20241 run\n" in unit
assert "DynamicUser=yes" in unit and "NoNewPrivileges=yes" in unit and "WantedBy=multi-user.target" in unit and "Type=notify" in unit
assert TOKEN not in everything() and "c2VjcmV0" not in everything(), "the token is in no unit, command line or record"
assert ran == [["systemctl", "daemon-reload"], ["systemctl", "enable", m.CFD_UNIT], ["systemctl", "restart", "--no-block", m.CFD_UNIT]], ran
assert records[-1] == ("set up a Cloudflare Tunnel", "Tunnel 11111111-2222-3333-4444-555555555555\nThe token itself isn't recorded.", "Cloudflare Tunnel")

# Status: connected, with what Cloudflare last sent the tunnel; its readiness answer comes from cloudflared itself.
answers = {"code": 200, "body": b'{"status":200,"readyConnections":4,"connectorId":"3b42654f-4190-4c4c-95f7-ca68e2603942"}'}


class Ready(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(answers["code"] if self.path == "/ready" else 404)
        self.end_headers()
        self.wfile.write(answers["body"])

    def log_message(self, *args):
        pass


server = http.server.HTTPServer(("127.0.0.1", 0), Ready)
threading.Thread(target=server.serve_forever, daemon=True).start()
port = server.server_address[1]
assert m.cfd_ready([1, port]) == 4, "a port nothing listens on is passed over"
answers.update(code=503, body=b'{"status":503,"readyConnections":0,"connectorId":"x"}')
assert m.cfd_ready([port]) == 0, "503 with no connection is an answer too"
for body in (b"not json", b"[]", b'{"readyConnections": "4"}', b'{"readyConnections": true}'):
    answers.update(code=200, body=body)
    assert m.cfd_ready([port]) is None
assert m.cfd_ready([1]) is None
answers.update(code=200, body=b'{"status":200,"readyConnections":2}')
m.cfd_ready = (lambda real: lambda ports: real([port]) if list(ports) == [20241] else real([port]) + 1)(m.cfd_ready)
config = json.dumps({"ingress": [{"hostname": "media.example.org", "originRequest": {}, "service": "http://localhost:8096"},
                                 {"hostname": "files.example.org", "path": "/share", "service": "https://192.0.2.20:8443"},
                                 {"service": "http_status:404"}], "warp-routing": {"enabled": False}})
line = f'2026-12-23T05:15:27Z INF Updated to new configuration config={json.dumps(config)} version=3'
older = '2026-12-23T05:15:20Z INF Updated to new configuration config="{\\"ingress\\":[{\\"hostname\\":\\"old.example.org\\",\\"service\\":\\"http://localhost:1\\"}]}" version=2'
state.update(active="active", enabled="enabled", journal=f"INF Starting tunnel tunnelID=1111\n{older}\n{line}\nINF Registered tunnel connection connIndex=0\n")
status = m.cfd_status()
assert (status["unit"], status["ours"], status["state"], status["enabled"], status["connections"]) == (m.CFD_UNIT, True, "active", True, 2), status
assert (status["tunnel"], status["account"]) == ("11111111-2222-3333-4444-555555555555", "0123456789abcdef0123456789abcdef")
assert status["hostnames"] == [{"hostname": "media.example.org", "service": "http://localhost:8096", "path": ""},
                               {"hostname": "files.example.org", "service": "https://192.0.2.20:8443", "path": "/share"}], status["hostnames"]
assert TOKEN not in json.dumps(status) and "c2VjcmV0" not in json.dumps(status), "status never carries the token"
assert m.cfd_published("nothing here\n") is None and m.cfd_published('Updated to new configuration config="{broken" version=1') is None
assert m.cfd_published('Updated to new configuration config="{\\"ingress\\":[{\\"service\\":\\"http_status:404\\"}]}" version=1') == []
# Failed: its last error is shown, with anything of a token's shape cut.
state.update(active="failed", journal=f"2026-12-23T05:15:27Z INF ok\n2026-12-23T05:15:28Z ERR Unauthorized: Invalid tunnel secret {TOKEN}\n")
said = m.cfd_status()["said"]
assert said.startswith("ERR Unauthorized: Invalid tunnel secret") and TOKEN not in said, said

# On and off; a new token replaces the old one; removal takes the service and the token.
ran.clear()
assert m.cfd_switch(False) == {"changed": "off"} and m.cfd_switch(True) == {"changed": "on"}
assert ran == [["systemctl", "disable", "--now", "--no-block", m.CFD_UNIT], ["systemctl", "enable", "--now", "--no-block", m.CFD_UNIT]], ran
other = make_token(tunnel="99999999-8888-7777-6666-555555555555")
assert m.cfd_setup({"token": other})["tunnel"].startswith("99999999") and m.CFD_ENV.read_text() == f"TUNNEL_TOKEN={other}\n"
assert records[-1][0] == "replaced the Cloudflare Tunnel token" and TOKEN not in m.CFD_ENV.read_text()
assert m.cfd_remove() == {"changed": "removed"} and not m.CFD_ENV.exists() and not (m.UNITS / m.CFD_UNIT).exists()
assert m.cfd_status()["unit"] == ""

# A tunnel from cloudflared's own installer is switched on and off as it is, never replaced or removed here.
(m.UNITS / m.CFD_OWN_UNIT).write_text("[Service]\nExecStart=/usr/bin/cloudflared tunnel run --token elsewhere\n")
state.update(active="active", journal="")
status = m.cfd_status()
assert (status["unit"], status["ours"], status["tunnel"], status["connections"]) == ("cloudflared.service", False, "", 3), status
fails(lambda: m.cfd_setup({"token": TOKEN}), "cloudflared's own installer")
fails(m.cfd_remove, "didn't set this tunnel up")
ran.clear()
m.cfd_switch(False)
assert ran == [["systemctl", "disable", "--now", "--no-block", "cloudflared.service"]]
(m.UNITS / m.CFD_OWN_UNIT).unlink()

# Without systemd or cloudflared, changes are refused plainly.
state["systemd"] = False
fails(lambda: m.cfd_setup({"token": TOKEN}), "needs systemd")
state.update(systemd=True, installed=False)
fails(lambda: m.cfd_setup({"token": TOKEN}), "isn't installed")
assert m.cfd_status()["installed"] is False

# Install: Cloudflare's signing key, for its package source only; then the package. A wrong download installs nothing.
key = bytes([0x99, 0x02, 0x0D]) + b"k" * 400


class Reply:
    def __init__(self, data):
        self.data = data

    def read(self, limit):
        return self.data[:limit]

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


fetched = []
m.cfd_key = lambda: fetched.append(1) or b"<html>Sign in</html>" + b" " * 400
ran.clear()
fails(m.cfd_install, "isn't a signing key")
assert ran == [] and not m.CFD_KEYRING.exists() and not m.CFD_SOURCE.exists() and fetched == [1]
m.cfd_key = lambda: key
assert m.cfd_install() == {"installed": "cloudflared"}
assert m.CFD_KEYRING.read_bytes() == key and stat.S_IMODE(m.CFD_KEYRING.stat().st_mode) == 0o644
assert m.CFD_SOURCE.read_text() == f"deb [signed-by={m.CFD_KEYRING}] https://pkg.cloudflare.com/cloudflared any main\n"
assert ran[0][:4] == ["apt-get", "-o", "DPkg::Lock::Timeout=300", "update"] and f"Dir::Etc::sourcelist={m.CFD_SOURCE}" in ran[0], ran[0]
assert ran[1][-3:] == ["install", "-y", "cloudflared"], ran[1]
ran.clear()
assert m.cfd_install() == {"installed": "cloudflared"} and ran == [], "already installed: nothing to do"
state.update(installed=False, apt=100)
fails(m.cfd_install, "apt said no")

# The key comes by curl, as Cloudflare's own instructions fetch it: its package site refuses Python's downloader (403).
m.cfd_key = real_key
curls = []


def fake_curl(argv, **options):
    curls.append(list(argv))
    return m.subprocess.CompletedProcess(argv, curl["code"], key if not curl["code"] else b"", curl["said"])


curl = {"code": 0, "said": b""}
m.subprocess.run = fake_curl
assert m.cfd_key() == key and curls[0][0] == "/usr/bin/curl" and curls[0][-1] == "https://pkg.cloudflare.com/cloudflare-main.gpg" and "=https" in curls[0]
curl.update(code=22, said=b"curl: (22) The requested URL returned error: 403\n")
fails(m.cfd_key, "couldn't be downloaded: curl: (22) The requested URL returned error: 403")
# With no curl here, Python fetches it, naming itself as curl.
m.shutil.which = lambda name: None if name == "curl" else f"/usr/bin/{name}"
asked = []


def opened(request, timeout=0):
    asked.append((request.full_url, request.get_header("User-agent")))
    return Reply(key)


m.urllib.request.urlopen = opened
assert m.cfd_key() == key and asked == [("https://pkg.cloudflare.com/cloudflare-main.gpg", "curl/8")], asked


def down(request, timeout=0):
    raise OSError("network is unreachable")


m.urllib.request.urlopen = down
fails(m.cfd_key, "couldn't be downloaded")
print("Cloudflare Tunnel: tokens, the root-only token file, the service, status, readiness, published hostnames, on/off, removal and install tests passed.")

# Updating cloudflared itself: only a packaged one, from its source, and a running tunnel restarts onto the new version.
m.shutil.which = lambda name: f"/usr/bin/{name}" if name != "cloudflared" or state["installed"] else None
state.update(installed=True, apt=0, packaged=False, version="2026.12.2", offered="2026.12.3", active="active")
status = m.cfd_status()
assert status["canUpdate"] is False and status["latest"] == "", "one that isn't a package has no Update"
fails(m.cfd_update, "didn't come from a package")
state["packaged"] = True
status = m.cfd_status()
assert status["canUpdate"] is True and status["latest"] == "2026.12.3", status
assert m.cfd_newer("2026.12.10", "2026.12.9") and not m.cfd_newer("2026.12.2", "2026.12.2") and not m.cfd_newer("2026.9.0", "2026.12.2")
(m.UNITS / m.CFD_UNIT).write_text("[Unit]\n")
m.CFD_SOURCE.parent.mkdir(parents=True, exist_ok=True)
m.CFD_SOURCE.write_text("deb x\n")
ran.clear()
records.clear()
assert m.cfd_update() == {"from": "2026.12.2", "to": "2026.12.3", "updated": True, "restarted": True}
apt = [c for c in ran if c[0] == "apt-get"]
assert len(apt) == 2 and "update" in apt[0] and f"Dir::Etc::sourcelist={m.CFD_SOURCE}" in apt[0], apt
assert apt[1][-4:] == ["install", "-y", "--only-upgrade", "cloudflared"], apt[1]
assert ran[-1] == ["systemctl", "restart", "--no-block", m.CFD_UNIT], ran[-1]
assert records[-1][0] == "updated cloudflared from 2026.12.2 to 2026.12.3" and "restarted" in records[-1][1]
assert m.cfd_status()["latest"] == ""
ran.clear()
records.clear()
assert m.cfd_update() == {"from": "2026.12.3", "to": "2026.12.3", "updated": False, "restarted": False}
assert not records and not [c for c in ran if c[0] == "systemctl"], "nothing newer: nothing restarted or recorded"
state["apt"] = 100
fails(m.cfd_update, "apt said no")
state["apt"] = 0
state["installed"] = False
fails(m.cfd_update, "isn't installed")
print("Updating cloudflared: packaged only, from its own source, restart onto the new version.")
