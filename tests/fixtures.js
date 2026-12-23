/* Sample Tailscale output (made-up devices and addresses in Tailscale's own 100.64.0.0/10 range). */
"use strict";
const now = new Date();
const STATUS = {
    Version: "1.90.6-t0000000-g0000000", BackendState: "Running", AuthURL: "", MagicDNSSuffix: "example-tailnet.ts.net",
    CurrentTailnet: { Name: "example@example.org", MagicDNSSuffix: "example-tailnet.ts.net", MagicDNSEnabled: true },
    Health: ["Tailscale can't reach the configured DNS servers."],
    Self: { ID: "n1", HostName: "nas", DNSName: "nas.example-tailnet.ts.net.", OS: "linux", Online: true,
            TailscaleIPs: ["100.64.0.1", "fd7a:115c:a1e0::1"] },
    Peer: {
        "k1": { ID: "n2", HostName: "laptop", DNSName: "laptop.example-tailnet.ts.net.", OS: "macOS", Online: true,
                TailscaleIPs: ["100.64.0.2", "fd7a:115c:a1e0::2"], CurAddr: "192.0.2.10:41641", RxBytes: 1048576, TxBytes: 2048 },
        "k2": { ID: "n3", HostName: "router", DNSName: "router.example-tailnet.ts.net.", OS: "linux", Online: true,
                TailscaleIPs: ["100.64.0.3"], ExitNodeOption: true, ExitNode: true, Relay: "syd", Tags: ["tag:server"] },
        "k3": { ID: "n4", HostName: "phone", DNSName: "phone.example-tailnet.ts.net.", OS: "iOS", Online: false,
                TailscaleIPs: ["100.64.0.4"], LastSeen: new Date(now - 3 * 3600 * 1000).toISOString() },
        "k4": { ID: "n5", HostName: "cloud-vm", DNSName: "cloud-vm.example-tailnet.ts.net.", OS: "linux", Online: true,
                TailscaleIPs: ["100.64.0.5"], ExitNodeOption: true },
    },
};
const PREFS = { RouteAll: true, CorpDNS: true, RunSSH: false, ShieldsUp: false, ExitNodeID: "n3", ExitNodeIP: "",
    ExitNodeAllowLANAccess: false, AdvertiseRoutes: ["192.0.2.0/24"], Hostname: "", WantRunning: true };
/* "tailscale debug netmap": the rules for what may reach this server. The laptop may reach everything, the router
   SSH and a web range, the phone only ping; cloud-vm has no rule, so it is listed because this server can reach it. */
const NETMAP = { Name: "nas.example-tailnet.ts.net.", PacketFilterRules: [
    { SrcIPs: ["100.64.0.2", "fd7a:115c:a1e0::2"], DstPorts: [{ IP: "100.64.0.1", Ports: { First: 0, Last: 65535 } }, { IP: "fd7a:115c:a1e0::1", Ports: { First: 0, Last: 65535 } }] },
    { SrcIPs: ["100.64.0.3/32"], DstPorts: [{ IP: "100.64.0.1/32", Ports: { First: 22, Last: 22 } }, { IP: "*", Ports: { First: 8000, Last: 8100 } }], IPProto: [6] },
    { SrcIPs: ["100.64.0.3"], DstPorts: [{ IP: "100.64.0.1", Ports: { First: 8101, Last: 8101 } }, { IP: "100.64.0.9", Ports: { First: 443, Last: 443 } }] },
    { SrcIPs: ["100.64.0.4"], DstPorts: [{ IP: "100.64.0.1", Ports: { First: 0, Last: 65535 } }], IPProto: [1, 58] },
    { SrcIPs: ["*"], CapGrant: [{ Dsts: ["100.64.0.1/32"], Caps: ["cap:file-sharing-target"] }] },
] };
if (typeof module !== "undefined") module.exports = { STATUS, PREFS, NETMAP };
