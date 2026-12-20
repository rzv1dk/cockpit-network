#!/usr/bin/python3
"""Unit tests for cockpit-network-runner: validation and generated config only. Nothing is changed on this machine."""
import importlib.machinery
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
m = importlib.machinery.SourceFileLoader("cockpit_network_test", str(Path(__file__).resolve().parents[1] / "cockpit-network-runner")).load_module()

m.cockpit_port_number = lambda: 9090
m.network_choices = lambda: [{"interface": "eth0", "addresses": ["192.0.2.10"]}, {"interface": "tailscale0", "addresses": ["100.64.0.1"]}]


def fails(fn, text):
    try:
        fn()
    except RuntimeError as e:
        assert text in str(e), f"expected {text!r} in {e}"
        return
    raise AssertionError(f"expected an error containing {text!r}")


# Port forwarding rules
redirect = m.fwd_rule_clean({"name": "Web-HTTP", "kind": "redirect", "proto": "tcp", "port": 80, "toPort": 8080}, [])
assert redirect == {"name": "Web-HTTP", "description": "", "enabled": True, "kind": "redirect", "proto": "tcp", "port": 80,
                    "toPort": 8080, "iface": "", "sources": [], "toHost": ""}, redirect
forward = m.fwd_rule_clean({"name": "NAS-SSH", "kind": "forward", "proto": "both", "port": 2222, "toPort": 22, "toHost": "192.0.2.20",
                            "iface": "eth0", "sources": "100.64.0.0/10, 198.51.100.7"}, [redirect])
assert forward["sources"] == ["100.64.0.0/10", "198.51.100.7/32"] and forward["toHost"] == "192.0.2.20", forward
for request, text in [
    ({"name": "x", "kind": "redirect", "proto": "tcp", "port": 9090, "toPort": 1}, "Cockpit's own port"),
    ({"name": "x", "kind": "redirect", "proto": "tcp", "port": 80, "toPort": 80}, "different port"),
    ({"name": "x", "kind": "redirect", "proto": "both", "port": 80, "toPort": 81}, "Web-HTTP already handles port 80"),
    ({"name": "x", "kind": "forward", "proto": "tcp", "port": 81, "toHost": "nas.example.com"}, "IP address"),
    ({"name": "x", "kind": "forward", "proto": "tcp", "port": 81, "toHost": "2001:db8::5", "sources": ["192.0.2.0/24"]}, "same kind of address"),
    ({"name": "x", "kind": "forward", "proto": "tcp", "port": 81, "toHost": "192.0.2.5", "sources": ["any; drop"]}, "isn't an address"),
    ({"name": "x", "kind": "redirect", "proto": "tcp", "port": 82, "toPort": 83, "iface": "eth9"}, "isn't a network interface"),
    ({"name": "x", "kind": "nat", "proto": "tcp", "port": 82}, "Redirect"),
    ({"name": "x", "kind": "redirect", "proto": "sctp", "port": 82}, "TCP, UDP or both"),
]:
    fails(lambda r=request: m.fwd_rule_clean(r, [redirect]), text)
# A disabled rule may share a port, and Cockpit's port may be kept while disabled.
m.fwd_rule_clean({"name": "Spare", "kind": "redirect", "proto": "tcp", "port": 80, "toPort": 81, "enabled": False}, [redirect])

nft = m.fwd_nft([redirect, forward, dict(redirect, name="Off", port=81, enabled=False)])
assert nft.startswith("table inet cockpit_network\ndelete table inet cockpit_network\n"), nft
assert 'fib daddr type local tcp dport 80 redirect to :8080 comment "Web-HTTP"' in nft
assert nft.count("redirect to :8080") == 2, "the redirect also covers this server's own connections (output chain)"
assert 'iifname "eth0" ip saddr { 100.64.0.0/10, 198.51.100.7/32 } fib daddr type local meta l4proto { tcp, udp } th dport 2222 dnat ip to 192.0.2.20:22' in nft
assert "ip daddr 192.0.2.20 meta l4proto { tcp, udp } th dport 22 masquerade" in nft
assert '"Off"' not in nft, "disabled rules are left out"
v6 = m.fwd_rule_clean({"name": "V6", "kind": "forward", "proto": "udp", "port": 5000, "toHost": "[2001:db8::5]"}, [])
assert "dnat ip6 to [2001:db8::5]:5000" in m.fwd_nft([v6])

# Web reverse proxy (Caddy)
site = m.web_clean({"name": "emby", "site": "Media.Example.com", "upstream": "127.0.0.1:8096", "tls": "auto"}, [])
assert site["site"] == "media.example.com" and site["upstream"] == "http://127.0.0.1:8096" and site["path"] == "/", site
sub = m.web_clean({"name": "qb", "site": "media.example.com", "path": "/qb/", "upstream": "https://192.0.2.5:8443", "tls": "auto", "insecure": True}, [site])
assert sub["path"] == "/qb" and sub["insecure"] is True, sub
local = m.web_clean({"name": "lan", "site": ":8081", "upstream": "127.0.0.1:3000", "tls": "off"}, [])
for request, text in [
    ({"name": "a", "site": "media.example.com", "upstream": "127.0.0.1:1", "tls": "auto"}, "already proxied"),
    ({"name": "a", "site": "media.example.com", "path": "/x", "upstream": "127.0.0.1:1", "tls": "internal"}, "same one"),
    ({"name": "a", "site": "bad name.example", "upstream": "127.0.0.1:1", "tls": "auto"}, "Address"),
    ({"name": "a", "site": "b.example.com", "path": "/x;y", "upstream": "127.0.0.1:1", "tls": "auto"}, "Path starts with"),
    ({"name": "a", "site": "b.example.com", "upstream": "ftp://192.0.2.1", "tls": "auto"}, "Send to"),
    ({"name": "a", "site": "b.example.com", "upstream": "127.0.0.1:1/admin", "tls": "auto"}, "Send to"),
    ({"name": "a", "site": "b.example.com", "upstream": "127.0.0.1:1", "tls": "maybe"}, "HTTPS"),
]:
    fails(lambda r=request: m.web_clean(r, [site]), text)
config = m.caddy_config([site, sub, local, dict(site, name="off", site="off.example.com", enabled=False)])
assert config.index("handle_path /qb*") < config.index("\thandle {"), "longer paths are matched first"
assert "media.example.com {" in config and "reverse_proxy https://192.0.2.5:8443" in config and "tls_insecure_skip_verify" in config
assert ":8081 {" in config and "http://:8081" not in config
assert "off.example.com" not in config, "disabled sites are left out"
assert config.count("{") == config.count("}"), config
internal = m.caddy_config([dict(site, tls="internal")])
assert "\ttls internal" in internal

# TCP and UDP proxies (socat)
tcp = m.tcp_clean({"name": "ssh-to-nas", "proto": "tcp", "port": 2223, "toPort": 22, "host": "192.0.2.20"}, [])
udp = m.tcp_clean({"name": "dns", "proto": "udp", "port": 53, "toPort": 53, "host": "2001:db8::53", "bind": "192.0.2.10"}, [])
for request, text in [
    ({"name": "a", "proto": "tcp", "port": 9090, "toPort": 1, "host": "192.0.2.1"}, "Cockpit's own port"),
    ({"name": "a", "proto": "tcp", "port": 2223, "toPort": 1, "host": "192.0.2.1"}, "already listens"),
    ({"name": "a", "proto": "tcp", "port": 2224, "toPort": 1, "host": "192.0.2.1", "bind": "198.51.100.1"}, "isn't an address of this server"),
    ({"name": "a", "proto": "icmp", "port": 2224, "toPort": 1, "host": "192.0.2.1"}, "TCP or UDP"),
]:
    fails(lambda r=request: m.tcp_clean(r, [tcp]), text)
fails(lambda: m.tcp_clean({"name": "a", "proto": "tcp", "port": 2224, "toPort": 1, "host": "x;rm -rf /"}, []), "Send to")
unit = m.socat_unit(tcp)
assert "ExecStart=/usr/bin/socat TCP-LISTEN:2223,fork,reuseaddr TCP:192.0.2.20:22\n" in unit and "DynamicUser=yes" in unit
assert "CAP_NET_BIND_SERVICE" not in unit and "SuccessExitStatus=SIGTERM 143" in unit
unit = m.socat_unit(udp)
assert "UDP-RECVFROM:53,fork,reuseaddr,bind=192.0.2.10 UDP-SENDTO:[2001:db8::53]:53" in unit and "AmbientCapabilities=CAP_NET_BIND_SERVICE" in unit

# Names are shared rules for every kind of item.
fails(lambda: m.fwd_rule_clean({"name": "bad name", "kind": "redirect", "proto": "tcp", "port": 1, "toPort": 2}, []), "")
fails(lambda: m.web_clean({"name": "emby", "site": "x.example.com", "upstream": "127.0.0.1:1", "tls": "auto"}, [site]), "")

# An IPv6 zone (fe80::1%eth0) is free text to Python, newlines included: it must never reach a unit, nft or the Caddyfile.
zoned = "fe80::1%x\nExecStartPre=+sh -c 'id > pwned'\nX"
fails(lambda: m.tcp_clean({"name": "z", "proto": "tcp", "port": 2300, "toPort": 22, "host": zoned}, []), "Send to")
fails(lambda: m.tcp_clean({"name": "z", "proto": "tcp", "port": 2300, "toPort": 22, "host": "fe80::1%eth0"}, []), "Send to")
fails(lambda: m.tcp_clean({"name": "z", "proto": "tcp", "port": 2300, "toPort": 22, "host": "192.0.2.1", "bind": "fe80::1%eth0"}, []), "Listen on")
fails(lambda: m.tcp_clean({"name": "z", "proto": "tcp", "port": 2300, "toPort": 22, "host": ["192.0.2.1"]}, []), "Send to")
fails(lambda: m.fwd_rule_clean({"name": "z", "kind": "forward", "proto": "tcp", "port": 84, "toHost": "fe80::1%x\n}\ntable inet evil {"}, []), "IP address")
fails(lambda: m.fwd_rule_clean({"name": "z", "kind": "forward", "proto": "tcp", "port": 84, "toHost": "2001:db8::5",
                                "sources": ["fe80::%x\n}/64"]}, []), "isn't an address")
fails(lambda: m.fwd_rule_clean({"name": "z", "kind": "forward", "proto": "tcp", "port": 84, "toHost": "2001:db8::5", "sources": {"a": 1}}, []), "Allowed sources")
fails(lambda: m.web_clean({"name": "z", "site": "z.example.com", "upstream": "http://[fe80::1%x}{$HOME} b]:80", "tls": "auto"}, []), "Send to")
fails(lambda: m.web_clean({"name": "z", "site": "z.example.com", "upstream": "http://127.0.0.1:99999", "tls": "auto"}, []), "Send to")
fails(lambda: m.nsg_endpoint({"kind": "ip", "addresses": ["fe80::1%eth0"]}, "Source"), "isn't an IP address")
fails(lambda: m.nsg_endpoint({"kind": "ip", "addresses": [5]}, "Source"), "isn't an IP address")
assert m.web_clean({"name": "z", "site": "z.example.com", "upstream": "https://[2001:DB8::5]:8443", "tls": "auto"}, [])["upstream"] == \
    "https://[2001:db8::5]:8443"
# socat runs sandboxed: no capabilities beyond binding a low port.
assert "CapabilityBoundingSet=\n" in m.socat_unit(tcp) and "CapabilityBoundingSet=CAP_NET_BIND_SERVICE\n" in m.socat_unit(udp)
assert "RestrictNamespaces=yes" in m.socat_unit(tcp) and m.socat_unit(tcp).endswith("\n\n[Install]\nWantedBy=multi-user.target\n")

# A Forward rule's routed ufw rule allows only what the rule forwards: its interface and allowed sources.
added, deleted, real = [], [], (m.ufw_added, m.ufw, m.ufw_delete_spec, m.shutil.which)
m.shutil.which = lambda name: "/usr/sbin/" + name
m.ufw_added = lambda: ["route allow proto tcp to 192.0.2.20 port 22 comment 'cockpit-network:NAS-SSH'", "allow 22/tcp"]
m.ufw = lambda *a, timeout=120: added.append(list(a)) or ""
m.ufw_delete_spec = deleted.append
try:
    m.fwd_route_rules([forward, redirect])
    assert deleted == ["route allow proto tcp to 192.0.2.20 port 22 comment 'cockpit-network:NAS-SSH'"], deleted
    assert added == [["route", "allow", "in", "on", "eth0", "proto", proto, "from", source, "to", "192.0.2.20", "port", "22",
                      "comment", "cockpit-network:NAS-SSH"] for proto in ("tcp", "udp") for source in ("100.64.0.0/10", "198.51.100.7")], added
    # Already there (as ufw writes it back): nothing is changed.
    written = [" ".join(a[:-1]) + f" '{a[-1]}'" for a in added]
    m.ufw_added = lambda: written
    added.clear(); deleted.clear()
    m.fwd_route_rules([forward])
    assert not added and not deleted, (added, deleted)
    # No interface or sources: from anywhere, as before.
    m.ufw_added = lambda: []
    m.fwd_route_rules([dict(forward, iface="", sources=[], proto="tcp")])
    assert added == [["route", "allow", "proto", "tcp", "to", "192.0.2.20", "port", "22", "comment", "cockpit-network:NAS-SSH"]], added
finally:
    m.ufw_added, m.ufw, m.ufw_delete_spec, m.shutil.which = real
print("Address zones, socat sandbox and routed rules for Forward tests passed.")

# Deleting several rules at once: security rules in one apply; other ufw rules each checked before any is deleted.
saved = {k: getattr(m, k) for k in ("nsg_data", "firewall_status", "nsg_apply", "save_nsg", "log_change", "ufw_added", "ufw_delete_spec", "nsg_expand")}
data = {"rules": [{"name": n, "direction": "inbound", "priority": p} for n, p in (("ssh", 100), ("Web", 110), ("Old", 120))]}
applied, saved_rules, logged, gone = [], [], [], []
m.shutil.which = lambda name: "/usr/sbin/" + name
m.nsg_data = lambda: {"rules": list(data["rules"])}
m.firewall_status = lambda: {"active": False, "defaults": {}, "cockpitPort": 9090, "foreign": []}
m.nsg_apply = lambda new, old, keep=None: applied.append([r["name"] for r in new]) or []
m.save_nsg = lambda d: saved_rules.append([r["name"] for r in d["rules"]])
m.log_change = lambda *a, **k: logged.append(a[0])
m.ufw_added = lambda: ["allow 8080/tcp", "deny from 203.0.113.9", "allow 22/tcp comment 'nsg:ssh'"]
m.ufw_delete_spec = gone.append
m.nsg_expand = lambda r: []
try:
    result = m.nsg_change({"op": "delete", "names": ["Web", "Old"]})
    assert applied == [["ssh"]] and saved_rules == [["ssh"]] and result["changed"] == "deleted 2 rules: Web, Old", (applied, result)
    m.nsg_change({"op": "delete", "name": "ssh"})  # one rule, as before
    assert applied[-1] == ["Web", "Old"]
    for request in ({"op": "delete", "names": ["Web", "Gone"]}, {"op": "delete", "names": []}, {"op": "delete", "names": "Web"}):
        fails(lambda r=request: m.nsg_change(r), "")
    assert len(applied) == 2, "a refused request applies nothing"
    result = m.nsg_change({"op": "delete-other", "specs": ["allow 8080/tcp", "deny from 203.0.113.9"]})
    assert gone == ["allow 8080/tcp", "deny from 203.0.113.9"] and result["changed"] == "deleted 2 ufw rules" and "deleted 2 ufw rules" in logged
    gone.clear()
    for request in ({"op": "delete-other", "specs": ["allow 8080/tcp", "allow 9999/tcp"]}, {"op": "delete-other", "specs": ["allow 22/tcp comment 'nsg:ssh'"]},
                    {"op": "delete-other", "specs": ["allow 8080/tcp", "allow 8080/tcp"]}):
        fails(lambda r=request: m.nsg_change(r), "Reload the list")
    assert not gone, "nothing is deleted when one of them can't be"
finally:
    for k, v in saved.items():
        setattr(m, k, v)
print("Delete selected: several security rules in one change, several other ufw rules checked first tests passed.")

# Firewall: ufw rules read back, security rules expanded into ufw commands, and the lockout check.
rule = m.ufw_rule_parse("ufw allow in on eth0 from 10.0.0.0/8 port 1000:2000 to any port 9090 proto tcp comment 'nsg:Web'")
assert (rule["action"], rule["iface"], rule["from"], rule["fromPort"], rule["port"], rule["proto"], rule["comment"]) == \
    ("allow", "eth0", "10.0.0.0/8", "1000:2000", "9090", "tcp", "nsg:Web"), rule
assert m.ufw_rule_parse("ufw allow 22/tcp")["port"] == "22" and m.ufw_rule_parse("ufw allow OpenSSH")["app"] == "OpenSSH"
assert m.ufw_rule_parse("ufw route allow in on wg0 out on eth0")["route"] and m.ufw_rule_parse("echo hi") is None
m.ufw_defaults = lambda: {"incoming": "deny", "outgoing": "allow", "routed": "deny", "ipv6": True, "logging": "low"}
m.local_networks = lambda: ["192.0.2.0/24"]
web = {"name": "Web", "priority": 100, "direction": "inbound", "action": "allow", "protocol": "any", "iface": "", "enabled": True,
       "source": {"kind": "tag", "tag": "Tailscale"}, "sourcePorts": "*", "destination": {"kind": "ip", "addresses": ["192.0.2.10"]},
       "destinationPorts": "80,8000-8100"}
commands = m.nsg_expand(web) if Path("/proc/sys/net/ipv6").exists() else []
if commands:
    assert commands == [["allow", "in", "from", "100.64.0.0/10", "to", "192.0.2.10", "port", "80,8000:8100", "proto", "tcp", "comment", "nsg:Web"],
                        ["allow", "in", "from", "100.64.0.0/10", "to", "192.0.2.10", "port", "80,8000:8100", "proto", "udp", "comment", "nsg:Web"]], commands
rules = [{"name": "SSH", "priority": 100, "direction": "inbound", "action": "allow", "protocol": "tcp", "iface": "",
          "source": {"kind": "any"}, "sourcePorts": "*", "destination": {"kind": "any"}, "destinationPorts": "22"}]
d = m.ufw_defaults()
assert m.nsg_lockout(rules, d, 9090), "default deny with no Cockpit rule locks out"
cockpit = {**rules[0], "name": "Cockpit", "priority": 200, "destinationPorts": "9090", "source": {"kind": "tag", "tag": "Tailscale"}}
assert not m.nsg_lockout(rules + [cockpit], d, 9090)
assert m.nsg_lockout(rules + [{**cockpit, "enabled": False}], d, 9090), "a disabled rule doesn't count"
deny_all = {**rules[0], "name": "DenyAll", "priority": 150, "action": "deny", "protocol": "any", "destinationPorts": "*"}
assert m.nsg_lockout(rules + [deny_all, cockpit], d, 9090), "a deny for everyone before the allow locks out"
assert not m.nsg_lockout([], {**d, "incoming": "allow"}, 9090)
for bad in ({"destinationPorts": "70000"}, {"destinationPorts": "90-80"}, {"priority": 99}, {"name": "bad name"},
            {"source": {"kind": "tag", "tag": "Internet"}}, {"action": "maybe"}):
    try:
        m.nsg_rule_clean({**rules[0], "name": "X", "priority": 300, **bad}, rules)
    except RuntimeError:
        pass
    else:
        raise AssertionError(f"{bad} should be refused")
print("Firewall rule parsing, expansion and lockout tests passed.")

# Editing a ufw rule made outside the page: the text is checked word by word, then by ufw's dry run.
from types import SimpleNamespace
dry = []
m.tool = lambda argv, timeout=60: dry.append(argv) or SimpleNamespace(returncode=0, stdout="", stderr="")
assert m.ufw_spec_clean("sudo ufw allow in on eth0 to any port 8080 proto tcp comment 'Web app'") == \
    "allow in on eth0 to any port 8080 proto tcp comment 'Web app'"
assert dry[-1] == ["ufw", "--dry-run", "allow", "in", "on", "eth0", "to", "any", "port", "8080", "proto", "tcp", "comment", "Web app"]
assert m.ufw_spec_clean("route allow in on wg0 out on eth0") == "route allow in on wg0 out on eth0"
for text, message in [("", "Enter the ufw rule"), ("allow 22; reboot", "doesn't take"), ("delete allow 22", "Start with allow"),
                      ("allow 80 comment 'nsg:x'", "managed here"), ("allow 80 comment 'a' extra", "comment last"),
                      ("allow 80 comment", "comment last"), ("allow 'unterminated", "unmatched quote"), ("allow $(id)", "doesn't take"),
                      ("allow --force 80", "doesn't take"), ("allow from -x to any", "doesn't take")]:
    fails(lambda t=text: m.ufw_spec_clean(t), message)
m.tool = lambda argv, timeout=60: SimpleNamespace(returncode=1, stdout="ERROR: Bad port '99999'", stderr="")
fails(lambda: m.ufw_spec_clean("allow to any port 99999"), "ufw refused it: Bad port")
print("ufw rule editing checks passed.")

# Apply with rollback: a change made while the firewall is on is undone after 60 seconds unless it is kept.
import tempfile, time as _time
tmp = Path(tempfile.mkdtemp())
m.ROLLBACK, m.UFW_DIR, m.UFW_DEFAULTS = tmp / "state/rollback", tmp / "etc/ufw", tmp / "etc/default/ufw"
m.NSG_FILE, m.OPTIONS_FILE, m.ETC = tmp / "etc/cockpit-network/firewall.json", tmp / "etc/cockpit-network/firewall-options.json", tmp / "etc/cockpit-network"
m.ensure = lambda: m.ETC.mkdir(parents=True, exist_ok=True)
m.UFW_DIR.mkdir(parents=True); m.UFW_DEFAULTS.parent.mkdir(parents=True); m.ensure()
(m.UFW_DIR / "user.rules").write_text("before\n"); m.UFW_DEFAULTS.write_text("IPV6=yes\n"); m.NSG_FILE.write_text('{"rules": []}')
fw = {"active": True}
calls, logged = [], []
m.has_systemd = lambda: True
m.ufw_active = lambda: fw["active"]
m.tool = lambda argv, timeout=60: calls.append(argv) or SimpleNamespace(returncode=0, stdout="", stderr="")
m.ufw = lambda *a, timeout=120: calls.append(["ufw", *a]) or "Firewall is active"
m.log_change = lambda action, details, area="Network": logged.append(action)


def change():
    (m.UFW_DIR / "user.rules").write_text("after\n")
    m.NSG_FILE.write_text('{"rules": [1]}')
    return {"changed": "saved"}


result = m.with_rollback("firewall-rules save", change)
assert result["pending"]["seconds"] in (59, 60) and result["pending"]["changes"] == ["firewall-rules save"], result
timer = next(c for c in calls if c[0] == "systemd-run")
assert "--on-active=60s" in timer and timer[-3:] == [m.RUNNER, "firewall-revert", "timeout"], timer
assert m.rollback_pending()["changes"] == ["firewall-rules save"]
# A second change keeps the first copy and restarts the countdown.
m.with_rollback("firewall-settings", lambda: {"changed": []})
assert m.rollback_pending()["changes"] == ["firewall-rules save", "firewall-settings"]
# The countdown firing early (an old timer) does nothing; firing on time undoes everything.
assert m.firewall_revert("timeout") == {"reverted": False}
info = json.loads((m.ROLLBACK / "pending.json").read_text()); info["expires"] = int(_time.time()) - 1
(m.ROLLBACK / "pending.json").write_text(json.dumps(info))
calls.clear()
assert m.firewall_revert("timeout") == {"reverted": True}
assert (m.UFW_DIR / "user.rules").read_text() == "before\n" and m.NSG_FILE.read_text() == '{"rules": []}'
assert ["ufw", "--force", "enable"] in calls and m.rollback_pending() is None and "not kept" in logged[-1], (calls, logged)
# Kept: the copy is dropped and the change stays.
m.with_rollback("firewall-rules toggle", change)
assert m.firewall_confirm() == {"kept": True} and m.rollback_pending() is None and (m.UFW_DIR / "user.rules").read_text() == "after\n"
assert ["systemctl", "stop", f"{m.ROLLBACK_UNIT}.timer"] in calls and logged[-1] == "changes kept"
# Turning it on from off and asking to undo it at once turns it off again.
fw["active"] = False
(m.UFW_DIR / "user.rules").write_text("before\n")
def turn_on():
    fw["active"] = True
    return {"active": True, "added": []}
assert m.with_rollback("firewall-enable", turn_on)["pending"]
calls.clear()
assert m.firewall_revert() == {"reverted": True} and ["ufw", "disable"] in calls
# Nothing to undo: while the firewall is off, with confirmation turned off, or when the change fails.
fw["active"] = False
assert "pending" not in m.with_rollback("firewall-rules save", change) and m.rollback_pending() is None
fw["active"] = True
def broken():
    raise RuntimeError("ufw refused")
fails(lambda: m.with_rollback("firewall-rules save", broken), "ufw refused")
assert m.rollback_pending() is None
m.save_json(m.OPTIONS_FILE, {"confirmChanges": False})
assert "pending" not in m.with_rollback("firewall-rules save", change) and m.rollback_pending() is None
print("Firewall apply-with-rollback tests passed.")

print("Port forwarding, Caddy and socat validation and generated config tests passed.")

# Match counts: the n-th rule ufw's file adds to a chain is the n-th in the kernel; only security rules (nsg:) count.
import tempfile as _tf, types as _types
with _tf.TemporaryDirectory() as d:
    user = Path(d) / "user.rules"
    hexc = lambda t: t.encode().hex()
    user.write_text(f"""*filter
:ufw-user-input - [0:0]
### RULES ###

### tuple ### allow tcp 22 0.0.0.0/0 any 0.0.0.0/0 in comment={hexc('nsg:ssh')}
-A ufw-user-input -p tcp --dport 22 -j ACCEPT

### tuple ### allow tcp 8080 0.0.0.0/0 any 0.0.0.0/0 in comment={hexc('mine')}
-A ufw-user-input -p tcp --dport 8080 -j ACCEPT

### tuple ### limit tcp 2222 0.0.0.0/0 any 0.0.0.0/0 in comment={hexc('nsg:Limit-2222-tcp')}
-A ufw-user-input -p tcp --dport 2222 -m conntrack --ctstate NEW -m recent --set
-A ufw-user-input -p tcp --dport 2222 -m conntrack --ctstate NEW -m recent --update --seconds 30 --hitcount 6 -j ufw-user-limit
-A ufw-user-input -p tcp --dport 2222 -j ufw-user-limit-accept

### tuple ### allow any 53 0.0.0.0/0 any 0.0.0.0/0 out comment={hexc('nsg:DNS')}
-A ufw-user-output -p tcp --dport 53 -j ACCEPT
-A ufw-user-output -p udp --dport 53 -j ACCEPT

### END RULES ###
COMMIT
""")
    saved = """*filter
[3:180] -A ufw-user-input -p tcp -m tcp --dport 22 -j ACCEPT
[9:540] -A ufw-user-input -p tcp -m tcp --dport 8080 -j ACCEPT
[8:480] -A ufw-user-input -p tcp -m tcp --dport 2222 -m conntrack --ctstate NEW -m recent --set --name DEFAULT --mask 255.255.255.255 --rsource
[2:120] -A ufw-user-input -p tcp -m tcp --dport 2222 -m conntrack --ctstate NEW -m recent --update --seconds 30 --hitcount 6 --name DEFAULT --mask 255.255.255.255 --rsource -j ufw-user-limit
[6:360] -A ufw-user-input -p tcp -m tcp --dport 2222 -j ufw-user-limit-accept
[1:60] -A ufw-user-output -p tcp -m tcp --dport 53 -j ACCEPT
[4:240] -A ufw-user-output -p udp -m udp --dport 53 -j ACCEPT
COMMIT
"""
    real_tool, real_which, real_files = m.tool, m.shutil.which, m.UFW_USER_FILES
    m.UFW_USER_FILES = (user, Path(d) / "user6.rules")
    m.shutil.which = lambda name: "/usr/sbin/" + name
    m.tool = lambda argv, text=None, timeout=30: _types.SimpleNamespace(returncode=0, stdout=saved, stderr="")
    m.COUNTERS_FILE = Path(d) / "counters.json"
    try:
        c = m.rule_counters()
        assert c["available"] and c["hits"] == {"inbound:ssh": {"packets": 3, "bytes": 180}, "inbound:Limit-2222-tcp": {"packets": 8, "bytes": 480},
                                                "outbound:DNS": {"packets": 5, "bytes": 300}}, c
        saved = saved.replace("[1:60] -A ufw-user-output -p tcp -m tcp --dport 53 -j ACCEPT\n", "")  # the kernel lost a rule
        assert not m.rule_counters()["available"], "counts are not guessed when the kernel and the file disagree"
    finally:
        m.tool, m.shutil.which, m.UFW_USER_FILES = real_tool, real_which, real_files
print("Firewall match counts: matching ufw's rules to the kernel's counters tests passed.")
