#!/usr/bin/python3
"""Unit tests for cockpit-network-runner: validation and generated config only. Nothing is changed on this machine."""
import importlib.machinery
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
                      ("allow 80 comment", "comment last"), ("allow 'unterminated", "unmatched quote"), ("allow $(id)", "doesn't take")]:
    fails(lambda t=text: m.ufw_spec_clean(t), message)
m.tool = lambda argv, timeout=60: SimpleNamespace(returncode=1, stdout="ERROR: Bad port '99999'", stderr="")
fails(lambda: m.ufw_spec_clean("allow to any port 99999"), "ufw refused it: Bad port")
print("ufw rule editing checks passed.")

print("Port forwarding, Caddy and socat validation and generated config tests passed.")
