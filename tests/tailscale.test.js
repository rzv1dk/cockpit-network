"use strict";
// Simulated tests: the tailscale command is never run. Checks parsing, the "tailscale set"
// arguments built from settings, and that nothing unchecked reaches a command.
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const assert = require("assert");
const { STATUS, PREFS } = require("./fixtures.js");
const root = path.resolve(__dirname, "..");
const calls = [];
let reply = () => "";
const cockpit = {
    spawn(argv, opts) {
        calls.push({ argv: Array.from(argv), opts });
        try { return Promise.resolve(reply(Array.from(argv))) } catch (e) { return Promise.reject(e) }
    },
};
const ctx = vm.createContext({ cockpit, console });
vm.runInContext(fs.readFileSync(path.join(root, "ts.js"), "utf8") + ";this.TS=TS", ctx);
const TS = ctx.TS;
const plain = value => JSON.parse(JSON.stringify(value));  // values made in the vm, compared here

(async () => {
    // Versions agree across files.
    const version = fs.readFileSync(path.join(root, "VERSION"), "utf8").trim();
    assert.strictEqual(TS.PLUGIN_VERSION, version);
    assert.strictEqual(TS.compareVersions("0.1.0", "0.2.0"), -1);

    // Status: this device, peers sorted online first, exit node and health.
    const st = TS.parseStatus(JSON.stringify(STATUS));
    assert.strictEqual(st.state, "Running");
    assert.deepStrictEqual(plain([st.self.name, st.self.ipv4, st.self.ipv6, st.self.dns]), ["nas", "100.64.0.1", "fd7a:115c:a1e0::1", "nas.example-tailnet.ts.net"]);
    assert.deepStrictEqual(plain(st.peers.map(p => p.name)), ["cloud-vm", "laptop", "router", "phone"]);
    const router = st.peers.find(p => p.name === "router");
    assert(router.exitNode && router.exitNodeOption && router.relay === "syd" && !router.direct);
    assert(st.peers.find(p => p.name === "laptop").direct);
    assert.strictEqual(st.version, "1.90.6");
    assert.strictEqual(st.health.length, 1);
    assert.strictEqual(TS.parseStatus('{"BackendState":"NeedsLogin","AuthURL":"javascript:alert(1)"}').authUrl, "", "only https login links");
    assert.deepStrictEqual(plain(TS.parseStatus("{}").peers), []);

    // Prefs: exit node advertising is read from the 0.0.0.0/0 and ::/0 routes.
    const prefs = TS.parsePrefs(JSON.stringify({ ...PREFS, AdvertiseRoutes: ["192.168.1.0/24", "0.0.0.0/0", "::/0"] }));
    assert(prefs.acceptRoutes && prefs.acceptDNS && !prefs.ssh && prefs.advertiseExitNode);
    assert.deepStrictEqual(Array.from(prefs.advertiseRoutes), ["192.168.1.0/24"]);

    // "tailscale set" arguments.
    assert.deepStrictEqual(Array.from(TS.setArgs({ acceptRoutes: false, ssh: true })), ["tailscale", "set", "--accept-routes=false", "--ssh=true"]);
    assert.deepStrictEqual(Array.from(TS.setArgs({ exitNode: "100.64.0.3" })), ["tailscale", "set", "--exit-node=100.64.0.3"]);
    assert.deepStrictEqual(Array.from(TS.setArgs({ exitNode: "" })), ["tailscale", "set", "--exit-node="]);
    assert.deepStrictEqual(Array.from(TS.setArgs({ advertiseRoutes: "192.168.1.0/24, 10.0.0.0/8 fd00::/8" })),
        ["tailscale", "set", "--advertise-routes=192.168.1.0/24,10.0.0.0/8,fd00::/8"]);
    assert.deepStrictEqual(Array.from(TS.setArgs({ advertiseRoutes: "" })), ["tailscale", "set", "--advertise-routes="]);
    assert.deepStrictEqual(Array.from(TS.setArgs({ hostname: "nas-2" })), ["tailscale", "set", "--hostname=nas-2"]);
    for (const [change, message] of [
        [{ acceptRoutes: "yes" }, /Invalid value/], [{ advertiseRoutes: "192.168.1.0/33" }, /not a network/],
        [{ advertiseRoutes: "0.0.0.0/0" }, /Offer this server as an exit node/], [{ advertiseRoutes: "192.0.2.4/24;rm -rf /" }, /not a network/],
        [{ hostname: "bad name" }, /letters, digits and hyphens/], [{ hostname: "-x" }, /letters/],
        [{ exitNode: "--login-server=https://evil" }, /Choose an exit node/], [{ unknown: 1 }, /Unknown setting/], [{}, /Nothing to change/],
    ]) assert.throws(() => TS.setArgs(change), message, JSON.stringify(change));

    // Commands: reading runs without administrative access; changes ask for it; no shell.
    reply = argv => argv.includes("status") ? JSON.stringify(STATUS) : argv.includes("prefs") ? JSON.stringify(PREFS) : "1.90.6\n  tailscale commit: x";
    await TS.status();
    assert.deepStrictEqual(calls.at(-1).argv, ["timeout", "30", "tailscale", "status", "--json"]);
    assert.strictEqual(calls.at(-1).opts.superuser, undefined);
    await TS.prefs();
    assert.deepStrictEqual(calls.at(-1).argv.slice(2), ["tailscale", "debug", "prefs"]);
    assert.strictEqual(calls.at(-1).opts.superuser, "require");
    assert.strictEqual(await TS.version(), "1.90.6");
    for (const [fn, argv] of [[TS.up, ["tailscale", "up"]], [TS.down, ["tailscale", "down"]], [TS.logout, ["tailscale", "logout"]],
        [() => TS.set({ shieldsUp: true }), ["tailscale", "set", "--shields-up=true"]]]) {
        await fn();
        assert.deepStrictEqual(calls.at(-1).argv.slice(2), argv);
        assert.strictEqual(calls.at(-1).opts.superuser, "require");
    }
    assert(calls.every(c => !["sh", "bash"].includes(c.argv[2]) || c.argv.join(" ") === "timeout 30 sh -c command -v tailscale"),
        "the only shell command is the fixed check for tailscale");
    // Tailscale Serve and Funnel: parsing the JSON status, and building arguments (never a shell).
    const served = TS.parseServe({
        TCP: { "443": { HTTPS: true }, "2222": { TCPForward: "127.0.0.1:22" } },
        Web: { "host.example.ts.net:443": { Handlers: { "/": { Proxy: "http://127.0.0.1:8096" }, "/qb": { Proxy: "http://127.0.0.1:8080" } } },
            "host.example.ts.net:8443": { Handlers: { "/": { Proxy: "http://127.0.0.1:3000" } } } },
        AllowFunnel: { "host.example.ts.net:443": true },
    }, "host.example.ts.net");
    assert.deepStrictEqual(JSON.parse(JSON.stringify(served.map(r => [r.kind, r.port, r.path, r.target, r.funnel, r.url]))), [
        ["web", 443, "/", "http://127.0.0.1:8096", true, "https://host.example.ts.net"],
        ["web", 443, "/qb", "http://127.0.0.1:8080", true, "https://host.example.ts.net/qb"],
        ["tcp", 2222, "", "127.0.0.1:22", false, "host.example.ts.net:2222"],
        ["web", 8443, "/", "http://127.0.0.1:3000", false, "https://host.example.ts.net:8443"]]);
    assert.strictEqual(TS.parseServe({}, "x").length, 0);
    assert.deepStrictEqual(Array.from(TS.serveArgs({ kind: "web", port: 443, path: "/", target: "8096" })), ["serve", "--bg", "--https=443", "http://127.0.0.1:8096"]);
    assert.deepStrictEqual(Array.from(TS.serveArgs({ kind: "web", port: 8443, path: "/qb", target: "http://127.0.0.1:8080", funnel: true })),
        ["funnel", "--bg", "--https=8443", "--set-path=/qb", "http://127.0.0.1:8080"]);
    assert.deepStrictEqual(Array.from(TS.serveArgs({ kind: "tcp", port: 2222, target: "127.0.0.1:22" })), ["serve", "--bg", "--tcp=2222", "tcp://127.0.0.1:22"]);
    for (const [entry, message] of [
        [{ kind: "web", port: 444, target: "8096", funnel: true }, /Funnel only works/], [{ kind: "tcp", port: 22, target: "127.0.0.1:22", funnel: true }, /web \(HTTPS\)/],
        [{ kind: "web", port: 0, target: "1" }, /Choose a port/], [{ kind: "web", port: 443, path: "x", target: "1" }, /starts with \//],
        [{ kind: "web", port: 443, target: "file:///etc/passwd" }, /Send to/], [{ kind: "web", port: 443, target: "http://a b" }, /Send to/],
        [{ kind: "tcp", port: 22, target: "--evil" }, /host:port/],
    ]) assert.throws(() => TS.serveArgs(entry), message, JSON.stringify(entry));
    reply = () => "";
    await TS.serveRemove({ kind: "web", port: 443, path: "/qb", funnel: true });
    assert.deepStrictEqual(Array.from(calls.at(-1).argv.slice(2)), ["tailscale", "funnel", "--https=443", "--set-path=/qb", "off"]);
    assert.strictEqual(calls.at(-1).opts.superuser, "require");
    await TS.serveRemove({ kind: "tcp", port: 2222 });
    assert.deepStrictEqual(Array.from(calls.at(-1).argv.slice(2)), ["tailscale", "serve", "--tcp=2222", "off"]);
    console.log("Status and prefs parsing, set arguments and validation, Serve/Funnel and command tests passed.");
})().catch(e => { console.error(e); process.exit(1) });
