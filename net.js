/* Network – system layer for everything except Tailscale: runs the root helper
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
                    ? "The Network helper isn't installed. Reinstall Network from Updates > Plugins." : message);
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
        logs: hours => { if (![1, 6, 24, 168, 720].includes(hours)) throw new Error("Invalid log filter."); return call(["logs", String(hours)]) },
        log: id => { if (!/^\d{8}T\d{6}Z-[0-9a-f]{8}$/.test(id || "")) throw new Error("Invalid log ID."); return call(["log", id]) },
        about: () => call(["about"]),
        status: () => call(["status"], { admin: false }),
        checks: () => call(["checks"]),
        usage: () => call(["usage"], { admin: false }),
        connections: () => call(["connections"]),
        vnstatInstall: () => call(["vnstat-install"]),
        firewall: () => call(["firewall"]),
        firewallConfirm: () => call(["firewall-confirm"]),
        firewallRevert: () => call(["firewall-revert"]),
        forwarding: () => call(["forwarding"]),
        forwardingChange: request => send("forwarding-change", request),
        proxy: () => call(["proxy"]),
        proxyChange: request => send("proxy-change", request),
        tailscaleKey: request => send("tailscale-key", request),
        caddyInstall: () => call(["caddy-install"]),
        cloudflared: () => call(["cloudflared"]),
        cloudflaredInstall: () => call(["cloudflared-install"]),
        cloudflaredUpdate: () => call(["cloudflared-update"]),
        cloudflaredSetup: token => send("cloudflared-setup", { token }),
        cloudflaredOn: () => call(["cloudflared-on"]),
        cloudflaredOff: () => call(["cloudflared-off"]),
        cloudflaredRemove: () => call(["cloudflared-remove"]),
        socatInstall: () => call(["socat-install"]),
    };
})();
