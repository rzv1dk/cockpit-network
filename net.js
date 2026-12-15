/* Network Console – system layer for everything except Tailscale: runs the root helper
   (/usr/local/sbin/cockpit-network-runner) and reads live traffic counters. */
"use strict";

const NET = (() => {
    const RUNNER = "/usr/local/sbin/cockpit-network-runner";
    function call(args, { input = null, admin = true } = {}) {
        return new Promise((resolve, reject) => {
            const opts = { err: "message", environ: ["LC_ALL=C.UTF-8"], superuser: admin ? "require" : "try" };
            const proc = cockpit.spawn([RUNNER, ...args], opts);
            proc.then(out => {
                try { resolve(JSON.parse(out)) } catch (_) { reject(new Error("The helper gave an unexpected answer.")) }
            }, e => {
                const message = ((e && (e.message || e.problem)) || String(e)).trim();
                const error = new Error(e?.problem === "not-found" || e?.exit_status === 127
                    ? "The Network Console helper isn't installed. Reinstall Network Console from Settings > Plugins." : message);
                error.missing = e?.problem === "not-found" || e?.exit_status === 127;
                reject(error);
            });
            if (input !== null) proc.input(JSON.stringify(input));
        });
    }
    const send = (command, request) => call([command], { input: request });

    /* Byte counters per interface from /proc/net/dev (readable without administrative access). */
    async function counters() {
        const text = await cockpit.file("/proc/net/dev").read();
        const out = {};
        for (const line of (text || "").split("\n").slice(2)) {
            const [name, rest] = line.split(":");
            if (!rest) continue;
            const f = rest.trim().split(/\s+/).map(Number);
            out[name.trim()] = { rx: f[0], tx: f[8], at: Date.now() };
        }
        return out;
    }

    return {
        RUNNER, counters,
        status: () => call(["status"], { admin: false }),
        checks: () => call(["checks"]),
        usage: () => call(["usage"], { admin: false }),
        connections: () => call(["connections"]),
        vnstatInstall: () => call(["vnstat-install"]),
        firewall: () => call(["firewall"]),
        firewallRules: request => send("firewall-rules", request),
        firewallEnable: request => send("firewall-enable", request),
        firewallSettings: request => send("firewall-settings", request),
        firewallDisable: () => call(["firewall-disable"]),
        firewallInstall: () => call(["firewall-install"]),
        forwarding: () => call(["forwarding"]),
        forwardingChange: request => send("forwarding-change", request),
        proxy: () => call(["proxy"]),
        proxyChange: request => send("proxy-change", request),
        tailscaleKey: request => send("tailscale-key", request),
        caddyInstall: () => call(["caddy-install"]),
        socatInstall: () => call(["socat-install"]),
    };
})();
