/* Tailscale – system layer. Runs the tailscale command (never through a shell) and turns
   its JSON into plain objects. Reading needs no administrative access; changes do. */
"use strict";

const TS = (() => {
    const PLUGIN_VERSION = "1.1.0";
    const REPO = "rzv1dk/cockpit-network";

    function run(argv, { admin = false, timeout = 30 } = {}) {
        return new Promise((resolve, reject) => {
            const opts = { err: "message", environ: ["LC_ALL=C"] };
            if (admin) opts.superuser = "require";
            cockpit.spawn(["timeout", String(timeout), ...argv], opts).then(resolve, e => {
                const message = (e && (e.message || e.problem)) || String(e);
                const error = new Error(message.trim() || `${argv[1] || argv[0]} failed`);
                error.notFound = e?.problem === "not-found" || e?.exit_status === 127;
                reject(error);
            });
        });
    }

    async function installed() {
        try {
            await run(["sh", "-c", "command -v tailscale"]);
            return true;
        } catch {
            return false;
        }
    }

    async function version() {
        const out = await run(["tailscale", "version"]);
        return out.split("\n")[0].trim();
    }

    /* One device from "tailscale status --json", Self or a Peer. */
    function device(raw, self = false) {
        const ips = Array.isArray(raw?.TailscaleIPs) ? raw.TailscaleIPs.filter(ip => typeof ip === "string") : [];
        const dns = typeof raw?.DNSName === "string" ? raw.DNSName.replace(/\.$/, "") : "";
        return {
            id: String(raw?.ID || raw?.PublicKey || dns || ips[0] || ""),
            name: String(raw?.HostName || dns.split(".")[0] || "Unknown device"),
            dns,
            os: String(raw?.OS || ""),
            ipv4: ips.find(ip => !ip.includes(":")) || "",
            ipv6: ips.find(ip => ip.includes(":")) || "",
            online: self ? true : raw?.Online === true,
            lastSeen: typeof raw?.LastSeen === "string" && !raw.LastSeen.startsWith("0001") ? raw.LastSeen : "",
            exitNode: raw?.ExitNode === true,
            exitNodeOption: raw?.ExitNodeOption === true,
            relay: String(raw?.Relay || ""),
            direct: Boolean(raw?.CurAddr),
            rx: Number(raw?.RxBytes) || 0,
            tx: Number(raw?.TxBytes) || 0,
            tags: Array.isArray(raw?.Tags) ? raw.Tags.map(String) : [],
            routes: Array.isArray(raw?.PrimaryRoutes) ? raw.PrimaryRoutes.map(String) : [],
            keyExpiry: typeof raw?.KeyExpiry === "string" && !raw.KeyExpiry.startsWith("0001") ? raw.KeyExpiry : "",
            self,
        };
    }

    function parseStatus(text) {
        const raw = JSON.parse(text);
        const peers = Object.values(raw.Peer || {}).map(peer => device(peer));
        peers.sort((a, b) => (b.online - a.online) || a.name.localeCompare(b.name));
        return {
            state: String(raw.BackendState || "NoState"),
            authUrl: typeof raw.AuthURL === "string" && /^https:\/\//.test(raw.AuthURL) ? raw.AuthURL : "",
            self: raw.Self ? device(raw.Self, true) : null,
            peers,
            tailnet: String(raw.CurrentTailnet?.Name || ""),
            magicDNS: raw.CurrentTailnet?.MagicDNSEnabled === true,
            suffix: String(raw.CurrentTailnet?.MagicDNSSuffix || raw.MagicDNSSuffix || ""),
            health: Array.isArray(raw.Health) ? raw.Health.map(String) : [],
            version: String(raw.Version || "").split("-")[0],
        };
    }

    async function status() {
        return parseStatus(await run(["tailscale", "status", "--json"]));
    }

    const EXIT_ROUTES = ["0.0.0.0/0", "::/0"];
    function parsePrefs(text) {
        const raw = JSON.parse(text);
        const routes = Array.isArray(raw.AdvertiseRoutes) ? raw.AdvertiseRoutes.map(String) : [];
        return {
            acceptRoutes: raw.RouteAll === true,
            acceptDNS: raw.CorpDNS === true,
            ssh: raw.RunSSH === true,
            shieldsUp: raw.ShieldsUp === true,
            exitNodeId: String(raw.ExitNodeID || ""),
            exitNodeIp: String(raw.ExitNodeIP || ""),
            allowLan: raw.ExitNodeAllowLANAccess === true,
            advertiseExitNode: EXIT_ROUTES.every(route => routes.includes(route)),
            advertiseRoutes: routes.filter(route => !EXIT_ROUTES.includes(route)),
            hostname: String(raw.Hostname || ""),
            wantRunning: raw.WantRunning === true,
        };
    }

    async function prefs() {
        return parsePrefs(await run(["tailscale", "debug", "prefs"], { admin: true }));
    }

    /* Checked values for "tailscale set". */
    const CIDR4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}\/(3[0-2]|[12]?\d)$/;
    const CIDR6 = /^[0-9a-f:]+\/(12[0-8]|1[01]\d|[1-9]?\d)$/i;
    function routeList(text) {
        const routes = String(text || "").split(/[\s,]+/).filter(Boolean);
        for (const route of routes) {
            if (!(CIDR4.test(route) || (CIDR6.test(route) && route.includes(":"))))
                throw new Error(`${route} is not a network such as 192.0.2.0/24.`);
            if (["0.0.0.0/0", "::/0"].includes(route))
                throw new Error("To share all internet traffic, turn on \"Offer this server as an exit node\" instead of 0.0.0.0/0.");
        }
        return routes;
    }
    function hostname(text) {
        const value = String(text || "").trim();
        if (value && !/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$/.test(value))
            throw new Error("A device name uses letters, digits and hyphens, up to 63 characters.");
        return value;
    }

    const FLAGS = {
        acceptRoutes: "--accept-routes", acceptDNS: "--accept-dns", ssh: "--ssh", shieldsUp: "--shields-up",
        allowLan: "--exit-node-allow-lan-access", advertiseExitNode: "--advertise-exit-node",
    };
    function setArgs(change) {
        const argv = ["tailscale", "set"];
        for (const [key, value] of Object.entries(change)) {
            if (key in FLAGS) {
                if (typeof value !== "boolean") throw new Error(`Invalid value for ${key}.`);
                argv.push(`${FLAGS[key]}=${value}`);
            } else if (key === "advertiseRoutes") {
                argv.push(`--advertise-routes=${routeList(value).join(",")}`);
            } else if (key === "hostname") {
                argv.push(`--hostname=${hostname(value)}`);
            } else if (key === "exitNode") {
                if (value !== "" && !/^(\d{1,3}\.){3}\d{1,3}$|^[0-9a-f:]+$/i.test(value)) throw new Error("Choose an exit node from the list.");
                argv.push(`--exit-node=${value}`);
            } else {
                throw new Error(`Unknown setting ${key}.`);
            }
        }
        if (argv.length === 2) throw new Error("Nothing to change.");
        return argv;
    }

    const set = change => run(setArgs(change), { admin: true, timeout: 60 });
    const up = () => run(["tailscale", "up"], { admin: true, timeout: 60 });
    const down = () => run(["tailscale", "down"], { admin: true });
    const logout = () => run(["tailscale", "logout"], { admin: true, timeout: 60 });

    /* "tailscale login" prints a login link and waits until the device is approved. */
    function login(onUrl) {
        const process = cockpit.spawn(["tailscale", "login"], { superuser: "require", err: "out", environ: ["LC_ALL=C"] });
        let seen = "";
        process.stream(chunk => {
            const url = /https:\/\/login\.tailscale\.com\/[A-Za-z0-9/_-]+|https:\/\/[A-Za-z0-9.-]+\/a\/[A-Za-z0-9]+/.exec(chunk);
            if (url && url[0] !== seen) { seen = url[0]; onUrl(seen) }
        });
        return process;
    }

    function compareVersions(a, b) {
        const parse = v => /^v?(\d+)\.(\d+)\.(\d+)/.exec(v || "");
        const x = parse(a), y = parse(b);
        if (!x || !y) return null;
        for (let i = 1; i <= 3; i++) if (Number(x[i]) !== Number(y[i])) return Number(x[i]) > Number(y[i]) ? 1 : -1;
        return 0;
    }

    /* Tailscale Serve and Funnel: share a local service on the tailnet, or (Funnel) on the internet. */
    const FUNNEL_PORTS = [443, 8443, 10000];
    function parseServe(data, dnsName) {
        const rows = [];
        const funnel = data?.AllowFunnel || {};
        for (const [port, entry] of Object.entries(data?.TCP || {})) {
            if (entry?.TCPForward) rows.push({ kind: "tcp", port: Number(port), path: "", target: entry.TCPForward, funnel: false,
                url: dnsName ? `${dnsName}:${port}` : "" });
        }
        for (const [hostPort, web] of Object.entries(data?.Web || {})) {
            const port = Number(hostPort.split(":").pop());
            for (const [path, handler] of Object.entries(web?.Handlers || {})) {
                rows.push({ kind: "web", port, path, target: handler.Proxy || handler.Path || handler.Text || "", funnel: Boolean(funnel[hostPort]),
                    url: `https://${hostPort.replace(/:443$/, "")}${path === "/" ? "" : path}` });
            }
        }
        return rows.sort((a, b) => a.port - b.port || a.path.localeCompare(b.path));
    }
    async function serveStatus(dnsName) {
        const out = await run(["tailscale", "serve", "status", "--json"], { admin: true });
        return parseServe(out.trim() ? JSON.parse(out) : {}, dnsName);
    }
    function serveArgs(entry) {
        const port = Number(entry.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Choose a port from 1 to 65535.");
        if (entry.kind === "tcp") {
            if (entry.funnel) throw new Error("Funnel shares web (HTTPS) services only.");
            const m = /^(?:tcp:\/\/)?(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+):(\d{1,5})$/.exec((entry.target || "").trim());
            if (!m) throw new Error("Send to: host:port, such as 127.0.0.1:22.");
            return ["serve", "--bg", `--tcp=${port}`, `tcp://${m[1]}:${m[2]}`];
        }
        if (entry.funnel && !FUNNEL_PORTS.includes(port)) throw new Error("Funnel only works on ports 443, 8443 and 10000.");
        const path = entry.path || "/";
        if (!/^\/[A-Za-z0-9._~\/-]{0,100}$/.test(path)) throw new Error("The path starts with / and uses letters, numbers, . _ ~ - and /.");
        let target = (entry.target || "").trim();
        if (/^\d{1,5}$/.test(target)) target = `http://127.0.0.1:${target}`;
        if (!/^https?(\+insecure)?:\/\/(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)(:\d{1,5})?(\/[A-Za-z0-9._~\/-]*)?$/.test(target))
            throw new Error("Send to: a port such as 8096, or an address such as http://127.0.0.1:8096.");
        return [entry.funnel ? "funnel" : "serve", "--bg", `--https=${port}`, ...(path !== "/" ? [`--set-path=${path}`] : []), target];
    }
    async function serveAdd(entry) {
        return run(["tailscale", ...serveArgs(entry)], { admin: true, timeout: 60 });
    }
    async function serveRemove(entry) {
        const argv = entry.kind === "tcp" ? ["serve", `--tcp=${Number(entry.port)}`, "off"]
            : [entry.funnel ? "funnel" : "serve", `--https=${Number(entry.port)}`, ...(entry.path && entry.path !== "/" ? [`--set-path=${entry.path}`] : []), "off"];
        return run(["tailscale", ...argv], { admin: true, timeout: 60 });
    }

    return { PLUGIN_VERSION, REPO, installed, version, status, prefs, parseStatus, parsePrefs, setArgs, routeList,
        hostname, set, up, down, logout, login, compareVersions, FUNNEL_PORTS, parseServe, serveArgs, serveStatus, serveAdd, serveRemove };
})();
