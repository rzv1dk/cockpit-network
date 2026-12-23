/* Network – the Overview (status), Usage, Port forwarding and Reverse proxy pages. */
"use strict";

/* ---------- loading ---------- */
async function loadNet() {
    try { S.net = await NET.status(); delete S.err.net } catch (e) { S.err.net = e.message }
    render();
}
async function loadUsage() {
    try { S.usage = await NET.usage(); delete S.err.usage } catch (e) { S.err.usage = e.message }
    if (S.admin === true) {
        try { S.conns = await NET.connections(); delete S.err.conns } catch (e) { S.err.conns = e.message }
    }
    render();
}
async function loadForwarding() {
    if (S.admin !== true) { render(); return }
    try { S.fwd = await NET.forwarding(); delete S.err.fwd } catch (e) { S.err.fwd = e.message }
    render();
}
async function loadProxy() {
    if (S.admin !== true) { render(); return }
    try { S.proxy = await NET.proxy(); delete S.err.proxy } catch (e) { S.err.proxy = e.message }
    S.serveLoaded = false;
    render();
}
async function loadServe() {
    S.serveLoaded = true;
    try { S.serve = await TS.serveStatus(S.status.self?.dnsName); delete S.err.serve } catch (e) { S.err.serve = e.message; S.serve = null }
    render();
}

/* Live traffic: counters every 2 seconds while Network is open (on any of its pages, so the history builds up),
   kept for 30 minutes per interface. The Overview page graphs the range chosen in its dropdown. */
const TRAFFIC_KEEP = 30 * 60 * 1000;
const TRAFFIC_RANGES = [[1, "1 minute"], [2, "2 minutes"], [5, "5 minutes"], [10, "10 minutes"], [30, "30 minutes"]];
let trafficTimer = null, trafficRun = 0;
async function sampleTraffic() {
    clearTimeout(trafficTimer);
    const run = ++trafficRun;  // only the newest loop keeps going
    if (document.hidden || S.admin !== true) return;  // restarted when the page is shown again, or access is turned on
    try {
        const now = await NET.counters();
        if (run !== trafficRun) return;
        for (const [name, c] of Object.entries(now)) {
            const prev = S.counters?.[name];
            if (prev && c.at > prev.at && c.rx >= prev.rx && c.tx >= prev.tx) {
                const secs = (c.at - prev.at) / 1000;
                const series = S.rates[name] || (S.rates[name] = []);
                series.push({ at: c.at, rx: (c.rx - prev.rx) / secs, tx: (c.tx - prev.tx) / secs });
                while (series.length && series[0].at < c.at - TRAFFIC_KEEP) series.shift();
            }
        }
        S.counters = now;
        if (S.page === "status") render();
    } catch (_) { /* counters unavailable: the table still shows totals */ }
    if (run === trafficRun) trafficTimer = setTimeout(sampleTraffic, 2000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && S.admin === true) void sampleTraffic() });
function trafficMinutes() {
    if (!S.trafficRange) {
        let saved = 2;
        try { saved = Number(localStorage.getItem("cockpit-network:traffic-range")) || 2 } catch (_) { /* storage unavailable */ }
        S.trafficRange = TRAFFIC_RANGES.some(([m]) => m === saved) ? saved : 2;
    }
    return S.trafficRange;
}
function setTrafficMinutes(minutes) {
    S.trafficRange = minutes;
    try { localStorage.setItem("cockpit-network:traffic-range", String(minutes)) } catch (_) { /* storage unavailable */ }
    render();
}
/* The samples in the chosen range, averaged into at most `points` buckets so long ranges stay readable. */
function trafficWindow(series, minutes, points = 120) {
    const end = series.length ? series[series.length - 1].at : Date.now();
    const start = end - minutes * 60 * 1000;
    const shown = series.filter(s => s.at >= start);
    if (shown.length <= points) return { start, end, shown };
    const size = (end - start) / points, buckets = [];
    for (const s of shown) {
        const i = Math.min(points - 1, Math.floor((s.at - start) / size));
        const b = buckets[i] || (buckets[i] = { at: 0, rx: 0, tx: 0, n: 0 });
        b.at += s.at; b.rx += s.rx; b.tx += s.tx; b.n += 1;
    }
    return { start, end, shown: buckets.filter(Boolean).map(b => ({ at: b.at / b.n, rx: b.rx / b.n, tx: b.tx / b.n })) };
}
function sparkline(series, minutes) {
    const w = 160, hgt = 30;
    const { start, end, shown } = trafficWindow(series || [], minutes);
    if (shown.length < 2) return h("span", { class: "sub" }, "—");
    const max = Math.max(1, ...shown.map(s => Math.max(s.rx, s.tx)));
    // x follows time across the whole range, so a range that isn't full yet fills in from the right.
    const x = at => ((at - start) / Math.max(1, end - start) * w).toFixed(1);
    const pts = key => shown.map(s => `${x(s.at)},${(hgt - 2 - s[key] / max * (hgt - 4)).toFixed(1)}`).join(" ");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", `0 0 ${w} ${hgt}`); svg.setAttribute("class", "spark"); svg.setAttribute("aria-hidden", "true");
    for (const [key, cls] of [["rx", "rx"], ["tx", "tx"]]) {
        const line = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
        line.setAttribute("points", pts(key)); line.setAttribute("class", cls);
        svg.append(line);
    }
    const raw = (series || []).filter(s => s.at >= start);
    const peak = key => Math.max(...raw.map(s => s[key]));
    const avg = key => raw.reduce((t, s) => t + s[key], 0) / raw.length;
    const have = Math.round((end - raw[0].at) / 60000);
    return h("div", { class: "spark-cell", title: `Last ${minutes} min${have < minutes ? ` (${have || "<1"} min collected so far)` : ""}\n` +
            `In: average ${fmtRate(avg("rx"))}, peak ${fmtRate(peak("rx"))}\nOut: average ${fmtRate(avg("tx"))}, peak ${fmtRate(peak("tx"))}` },
        svg, h("div", { class: "spark-sub sub" }, `peak ↓ ${fmtRate(peak("rx"))} ↑ ${fmtRate(peak("tx"))}`));
}

/* ---------- Status ---------- */
const KIND_BADGE = { Ethernet: "", "Wi-Fi": "", Tailscale: "info", VPN: "info", Containers: "", Bridge: "", Loopback: "" };
PAGES.status = () => {
    const n = S.net;
    const head = title("Overview", "This server's network: interfaces and their addresses, live traffic, the way out to the internet, and name servers.",
        iconBtn("refresh", "Reload", () => loadNet()));
    if (!n) return [head, S.err.net ? note("bad", S.err.net) : loading()];
    const gw = n.routes.find(r => r.family === "IPv4");
    const fact = (label, value) => h("div", {}, h("div", { class: "sub" }, label), h("div", { class: "fact-v" }, value));
    const showLo = S.showLoopback;
    const list = n.interfaces.filter(i => showLo || i.kind !== "Loopback");
    const checks = S.checks;
    const minutes = trafficMinutes();
    const go = page => cockpit.location.go([page]);
    const fw = S.fw, fwd = S.fwd, px = S.proxy, ts = S.status;
    const up = n.interfaces.filter(i => i.state === "up" && i.kind !== "Loopback").length;
    const fwdOn = fwd ? (fwd.rules || []).filter(r => r.enabled !== false).length : null;
    const proxies = px ? [...(px.web || []), ...(px.tcp || [])] : null;
    const tsState = S.installed === false ? "Not installed" : !ts ? "…" : ts.state === "Running" ? "Connected" : ts.state === "NeedsLogin" ? "Needs login" : ts.state || "Off";
    return [head,
        Kit.tiles([
            { icon: icon("pulse"), color: up ? "blue" : "amber", label: "Interfaces up", value: String(up), sub: n.forwarding ? "IP forwarding on" : "IP forwarding off", onclick: null },
            { icon: icon("shield"), color: !fw ? "slate" : !fw.installed ? "amber" : fw.active ? "green" : "red", label: "Firewall",
              value: !fw ? "…" : !fw.installed ? "Not installed" : fw.active ? "On" : "Off", sub: fw?.rules ? `${fw.rules.length} security rule${fw.rules.length === 1 ? "" : "s"}` : "", onclick: () => go("firewall") },
            { icon: icon("forward"), color: "teal", label: "Port forwarding", value: fwdOn === null ? "…" : String(fwdOn), sub: fwdOn === null ? "" : `rule${fwdOn === 1 ? "" : "s"} on`, onclick: () => go("forwarding") },
            { icon: icon("proxy"), color: "violet", label: "Reverse proxies", value: proxies === null ? "…" : String(proxies.filter(p => p.enabled !== false).length),
              sub: proxies === null ? "" : `${(px.web || []).length} web · ${(px.tcp || []).length} TCP/UDP`, onclick: () => go("proxy") },
            { icon: icon("tailscale"), color: tsState === "Connected" ? "green" : tsState === "Not installed" ? "slate" : "amber", label: "Tailscale", value: tsState,
              sub: ts?.self?.ipv4 || "", onclick: () => go("tailscale") }], "Status"),
        panel("This server", h("div", { class: "fw-overview net-facts" },
            fact("Host name", n.fqdn ? h("span", {}, n.hostname, h("div", { class: "sub" }, n.fqdn)) : n.hostname),
            fact("Default gateway", gw ? h("span", { class: "mono" }, gw.gateway, h("span", { class: "sub" }, ` via ${gw.dev}`)) : badge("None", "warn")),
            fact("Name servers", n.dns.length ? h("span", { class: "mono", title: n.dns.map(d => `${d.server} (${d.scope})`).join("\n") },
                n.dns.slice(0, 2).map(d => d.server).join(", "), n.dns.length > 2 ? h("span", { class: "sub" }, ` +${n.dns.length - 2}`) : "") : "—"),
            fact("Interfaces up", String(n.interfaces.filter(i => i.state === "up" && i.kind !== "Loopback").length)),
            fact("IP forwarding", n.forwarding ? badge("On", "info") : "Off"),
            fact("Public address", checks?.publicIp ? h("span", { class: "mono" }, checks.publicIp) : h("span", { class: "sub" }, "Run the checks")))),
        panel("Interfaces",
            h("table", { class: "grid net-table" },
                h("colgroup", {}, h("col", { class: "c-if" }), h("col"), h("col", { class: "c-st" }), h("col", { class: "c-rate" }), h("col", { class: "c-spark" }), h("col", { class: "c-tot" })),
                h("thead", {}, h("tr", {}, h("th", {}, "Interface"), h("th", {}, "Addresses"), h("th", {}, "State"), h("th", {}, "Now (in / out)"),
                    h("th", { class: "range-th" }, h("select", { class: "range-select", "aria-label": "Traffic graph range", onchange: e => setTrafficMinutes(Number(e.target.value)) },
                        TRAFFIC_RANGES.map(([m, label]) => h("option", { value: m, selected: m === minutes ? "" : null }, `Last ${label}`)))),
                    h("th", {}, "Since start (in / out)"))),
                h("tbody", {}, list.map(i => {
                    const series = S.rates[i.name] || [];
                    const now = series[series.length - 1];
                    return h("tr", {},
                        h("td", {}, h("div", { class: "name" }, i.name), h("div", { class: "sub" }, i.kind, i.speed ? ` · ${i.speed >= 1000 ? i.speed / 1000 + " Gbit/s" : i.speed + " Mbit/s"}` : "")),
                        h("td", { class: "mono" }, i.addresses.length ? i.addresses.filter(a => a.scope !== "link" || showLo).map(a => h("div", {}, `${a.address}/${a.prefix}`)) : h("span", { class: "sub" }, "None"),
                            i.mac ? h("div", { class: "sub" }, i.mac) : null),
                        h("td", {}, i.state === "up" ? badge("Up", "ok") : i.state === "unknown" && i.up ? badge("Up", "ok") : badge(i.state === "down" ? "Down" : i.state, i.state === "down" ? "bad" : ""),
                            i.rxErrors + i.txErrors ? h("div", { class: "sub" }, `${i.rxErrors + i.txErrors} errors`) : null),
                        h("td", { class: "mono" }, now ? [h("div", { class: "rx" }, `↓ ${fmtRate(now.rx)}`), h("div", { class: "tx" }, `↑ ${fmtRate(now.tx)}`)] : h("span", { class: "sub" }, "Measuring…")),
                        h("td", {}, sparkline(series, minutes)),
                        h("td", { class: "mono" }, h("div", {}, `↓ ${fmtBytes(i.rx)}`), h("div", {}, `↑ ${fmtBytes(i.tx)}`)));
                }))),
            h("div", { class: "toolbar" }, h("label", { class: "check" }, h("input", { type: "checkbox", checked: showLo, onchange: e => { S.showLoopback = e.target.checked; render() } }), " Show loopback and link-local addresses"),
                h("span", { class: "spacer" }), h("span", { class: "sub" }, "Interfaces are configured in Cockpit's Networking page."),
                button("Open Networking", () => cockpit.jump("/network")))),
        panel("Connectivity checks",
            h("p", { class: "help" }, "Pings the gateway and 1.1.1.1, looks up a name, and makes an HTTPS request to one.one.one.one (Cloudflare), which also tells this server's public address. Nothing is sent until you run them."),
            checks?.checks ? h("table", { class: "grid" }, h("thead", {}, h("tr", {}, ["Check", "Target", "Result", ""].map(t => h("th", {}, t)))),
                h("tbody", {}, checks.checks.map(c => h("tr", {}, h("td", {}, c.check), h("td", { class: "mono" }, c.target),
                    h("td", {}, c.ok ? badge("OK", "ok") : badge("Failed", "bad")), h("td", { class: "sub" }, c.detail))))) : null,
            h("div", { class: "toolbar" }, button(S.busy.checks ? "Checking…" : checks ? "Run again" : "Run checks", () => void doChange("checks",
                async () => { S.checks = await NET.checks() }, null), { kind: checks ? "" : "primary", disabled: S.busy.checks || S.admin !== true }),
                S.admin !== true ? h("span", { class: "sub" }, "Needs administrative access.") : null)),
        typeof PluginUpdate === "undefined" ? null : panel("Network version", PluginUpdate.panel({ name: "Network",
            repo: "rzv1dk/cockpit-network", installer: "network", version: TS.PLUGIN_VERSION, versionFile: "VERSION" }))];
};

/* ---------- Usage ---------- */
/* ---------- Usage history chart: In and Out side by side per period, on one byte axis ---------- */
const USAGE_CHART_H = 220;  // the plot's height in pixels
const USAGE_PERIODS = [["fiveminute", "6 hours"], ["hour", "24 hours"], ["day", "30 days"], ["month", "12 months"]];
const USAGE_UNIT = { fiveminute: "5 minutes", hour: "hour", day: "day", month: "month" };
function usageWhen(r, period, long) {
    const two = n => String(n ?? 0).padStart(2, "0");
    if (period === "fiveminute") {
        const end = new Date(r.year, r.month - 1, r.day, r.hour, (r.minute ?? 0) + 5);
        return long ? `${new Date(r.year, r.month - 1, r.day).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}, ${two(r.hour)}:${two(r.minute)}–${two(end.getHours())}:${two(end.getMinutes())}`
            : `${two(r.hour)}:${two(r.minute)}`;
    }
    if (period === "hour") return long ? `${new Date(r.year, r.month - 1, r.day).toLocaleDateString([], { weekday: "short", day: "numeric", month: "short" })}, ${two(r.hour)}:00–${two((r.hour + 1) % 24)}:00`
        : `${two(r.hour)}:00`;
    if (period === "day") return new Date(r.year, r.month - 1, r.day).toLocaleDateString([], long ? { weekday: "short", day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" });
    return new Date(r.year, r.month - 1, 1).toLocaleDateString([], long ? { month: "long", year: "numeric" } : { month: "short" });
}
/* Round axis steps (1, 2, 2.5 or 5 × a power of 10 bytes) giving 3 to 5 gridlines. */
function usageTicks(max) {
    if (max <= 0) return [0, 1];
    const raw = max / 4, power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(s => s >= raw);
    const ticks = [];
    for (let v = 0; v < max + step * 0.999; v += step) ticks.push(v);
    return ticks;
}
function usageChart(iface, period) {
    const rows = (iface[period] || []).slice(period === "fiveminute" ? -72 : period === "hour" ? -24 : period === "day" ? -30 : -12);
    if (!rows.length) return h("p", { class: "empty" }, period === "fiveminute"
        ? "No 5-minute data yet. vnStat records it every 5 minutes (vnStat 2.x keeps about two days of it)." : "No data for this period yet.");
    const unit = USAGE_UNIT[period];
    const total = rows.reduce((a, r) => ({ rx: a.rx + r.rx, tx: a.tx + r.tx }), { rx: 0, tx: 0 });
    const complete = rows.length > 1 ? rows.slice(0, -1) : rows;  // the last period is still being counted
    const avg = complete.reduce((a, r) => a + r.rx + r.tx, 0) / complete.length;
    const busiest = rows.reduce((b, r) => (r.rx + r.tx > b.rx + b.tx ? r : b), rows[0]);
    const stat = (label, value, sub) => h("div", { class: "ustat" }, h("div", { class: "sub" }, label), h("div", { class: "ustat-v" }, value), sub ? h("div", { class: "sub" }, sub) : null);
    const stats = h("div", { class: "ustats" },
        stat("Received (in)", fmtBytes(total.rx), `over the last ${period === "fiveminute" ? `${Math.round(rows.length / 12 * 10) / 10} hours` : `${rows.length} ${unit}${rows.length === 1 ? "" : "s"}`}`),
        stat("Sent (out)", fmtBytes(total.tx), `${total.rx + total.tx ? Math.round(total.tx / (total.rx + total.tx) * 100) : 0}% of all traffic`),
        stat(`Average per ${unit}`, fmtBytes(avg), "in and out, complete periods"),
        stat(`Busiest ${unit}`, fmtBytes(busiest.rx + busiest.tx), usageWhen(busiest, period, true)));
    if (S.usageTable) return [stats, h("table", { class: "grid utable" },
        h("thead", {}, h("tr", {}, ["When", "In", "Out", "Total"].map(t => h("th", {}, t)))),
        h("tbody", {}, [...rows].reverse().map((r, i) => h("tr", {}, h("td", {}, usageWhen(r, period, true), i === 0 ? h("span", { class: "sub" }, " (so far)") : ""),
            h("td", { class: "mono" }, fmtBytes(r.rx)), h("td", { class: "mono" }, fmtBytes(r.tx)), h("td", { class: "mono" }, fmtBytes(r.rx + r.tx))))))];
    const max = Math.max(...rows.map(r => Math.max(r.rx, r.tx)), 1);
    const ticks = usageTicks(max), top = ticks[ticks.length - 1];
    // Pixel heights, not percentages: Safari ignores percentage heights inside stretched flex and grid boxes.
    const px = v => `${(v / top * USAGE_CHART_H).toFixed(1)}px`;
    const every = Math.ceil(rows.length / (period === "fiveminute" ? 12 : 10));
    const tip = h("div", { class: "utip", role: "status", hidden: "" });
    const show = (slot, r, last) => {
        tip.replaceChildren(
            h("div", { class: "utip-when" }, usageWhen(r, period, true), last ? h("span", { class: "sub" }, " · so far") : ""),
            ...[["In", r.rx, "rx"], ["Out", r.tx, "tx"]].map(([label, v, cls]) => h("div", { class: "utip-row" }, h("span", { class: `ukey line ${cls}` }), h("b", {}, fmtBytes(v)), h("span", { class: "sub" }, label))),
            h("div", { class: "utip-row total" }, h("b", {}, fmtBytes(r.rx + r.tx)), h("span", { class: "sub" }, "Total")));
        tip.hidden = false;
        const plot = slot.parentElement, box = slot.getBoundingClientRect(), outer = plot.getBoundingClientRect();
        // Beside the hovered period, never over it: to its right, or to its left near the right edge.
        const w = tip.offsetWidth, right = box.right - outer.left + 8, left = box.left - outer.left - w - 8;
        tip.style.left = `${right + w <= outer.width ? right : Math.max(0, left)}px`;
        plot.querySelectorAll(".uslot.on").forEach(s => s.classList.remove("on")); slot.classList.add("on");
    };
    const hide = () => { tip.hidden = true; tip.parentElement?.querySelectorAll(".uslot.on").forEach(s => s.classList.remove("on")) };
    return [stats,
        h("div", { class: "ulegend" }, h("span", { class: "ukey rx" }), "In (received)", h("span", { class: "ukey tx" }), "Out (sent)"),
        h("div", { class: "uchart", role: "img", "aria-label": `Data in and out per ${unit} on ${iface.name}. Show table lists every value.` },
            h("div", { class: "uaxis" }, ticks.map(t => h("span", { style: `bottom:${px(t)}` }, t ? fmtBytes(t).replace(".0 ", " ") : "0"))),
            h("div", { class: "uplot", onpointerleave: hide },
                ticks.map(t => h("div", { class: `ugrid${t ? "" : " base"}`, style: `bottom:${px(t)}` })),
                rows.map((r, i) => {
                    const last = i === rows.length - 1;
                    return h("div", { class: `uslot${last ? " current" : ""}`, tabindex: "0",
                        "aria-label": `${usageWhen(r, period, true)}${last ? " (so far)" : ""}: in ${fmtBytes(r.rx)}, out ${fmtBytes(r.tx)}`,
                        onpointerenter: e => show(e.currentTarget, r, last), onfocus: e => show(e.currentTarget, r, last), onblur: hide },
                        h("div", { class: "upair" }, h("span", { class: "ubar rx", style: `height:${px(r.rx)}` }), h("span", { class: "ubar tx", style: `height:${px(r.tx)}` })),
                        h("div", { class: "ux" }, (rows.length - 1 - i) % every === 0 ? usageWhen(r, period, false) : ""));
                }),
                tip))];
}

PAGES.usage = () => {
    const u = S.usage;
    const head = title("Usage", "How much data each interface has used, and which programs are talking to other machines right now.",
        iconBtn("refresh", "Reload", () => loadUsage()));
    if (!u) return [head, S.err.usage ? note("bad", S.err.usage) : loading()];
    const parts = [head];
    if (!u.installed) {
        parts.push(panel("Usage history", h("p", {}, "Usage history is kept by vnStat, a small traffic counter from Ubuntu's packages (about 1 MB, almost no load). It counts from when it is installed, and keeps the history across restarts."),
            h("div", { class: "toolbar" }, button(S.busy.vnstat ? "Installing…" : "Install vnStat", () => void doChange("vnstat", () => NET.vnstatInstall(),
                "Installed vnStat. Usage appears within a few minutes.", loadUsage), { kind: "primary", disabled: S.busy.vnstat || S.admin !== true }))));
    } else {
        const ifaces = u.interfaces.filter(i => i.name !== "lo");
        if (!ifaces.length) parts.push(panel("Usage history", h("p", {}, "vnStat has no data yet. It counts from when it was installed; check back in a few minutes."),
            u.active ? null : note("warn", "vnStat isn't running. Start vnstat.service in Cockpit's Services page.")));
        else {
            const name = ifaces.some(i => i.name === S.usageIface) ? S.usageIface : ifaces[0].name;
            const iface = ifaces.find(i => i.name === name);
            const period = USAGE_PERIODS.some(p => p[0] === S.usagePeriod) ? S.usagePeriod : "day";
            parts.push(panel("Usage history",
                h("div", { class: "toolbar fw-toolbar" },
                    ifaces.length > 1 ? h("div", { class: "seg", role: "group", "aria-label": "Interface" },
                        ifaces.map(i => button(i.name, () => { S.usageIface = i.name; render() }, { kind: i.name === name ? "on" : "" }))) : h("span", { class: "name" }, name),
                    h("div", { class: "seg", role: "group", "aria-label": "Period" }, USAGE_PERIODS.map(([k, l]) =>
                        button(l, () => { S.usagePeriod = k; render() }, { kind: k === period ? "on" : "" }))),
                    h("span", { class: "spacer" }),
                    button(S.usageTable ? "Show chart" : "Show table", () => { S.usageTable = !S.usageTable; render() })),
                usageChart(iface, period),
                h("p", { class: "help" }, `Since vnStat started counting on ${name}: in ${fmtBytes(iface.total?.rx)}, out ${fmtBytes(iface.total?.tx)}. In is data this server received; out is data it sent.`),
                u.active ? null : note("warn", "vnStat isn't running, so new traffic isn't being counted. Start vnstat.service in Cockpit's Services page.")));
        }
    }
    if (S.admin !== true) parts.push(panel("Connections", h("p", {}, "Turn on administrative access to see which programs have connections open.")));
    else if (S.conns) parts.push(panel("Connections",
        S.conns.connections.length ? h("table", { class: "grid" }, h("thead", {}, h("tr", {}, ["Program", "Connections", "Talking to", "Local ports"].map(t => h("th", {}, t)))),
            h("tbody", {}, S.conns.connections.map(c => h("tr", {}, h("td", { class: "name" }, c.process), h("td", {}, String(c.count)),
                h("td", { class: "mono" }, c.remotes.map(([host, count]) => h("div", {}, host, count > 1 ? h("span", { class: "sub" }, ` ×${count}`) : ""))),
                h("td", { class: "mono sub" }, c.ports.join(", ")))))) : h("p", { class: "empty" }, "No connections to other machines right now."),
        h("p", { class: "help" }, `Open connections to other machines, by program. ${S.conns.listening.length} programs are waiting for connections: see Firewall → Open ports.`)));
    else if (S.err.conns) parts.push(note("bad", S.err.conns));
    return parts;
};

/* ---------- Port forwarding ---------- */
const PROTO_LABEL = { tcp: "TCP", udp: "UDP", both: "TCP and UDP" };
function fwdDo(call, done) { return doChange("fwd", call, done, loadForwarding) }
function fwdEditor(f, r) {
    const v = r || { kind: "redirect", proto: "tcp", port: "", toPort: "", toHost: "", iface: "", sources: [], description: "", enabled: true };
    const row = (label, ...control) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...control));
    const seg = (label, value, options, onchange) => {
        const box = h("div", { class: "seg", role: "radiogroup", "aria-label": label }); box.value = value;
        const draw = () => box.querySelectorAll("button").forEach(b => b.classList.toggle("on", b.dataset.v === box.value));
        box.append(...options.map(([val, text]) => h("button", { type: "button", class: "btn", "data-v": val, onclick: () => { box.value = val; draw(); onchange?.() } }, text)));
        draw(); return box;
    };
    const kind = seg("Kind", v.kind, [["redirect", "Redirect on this server"], ["forward", "Forward to another machine"]], () => show());
    const proto = seg("Protocol", v.proto, [["tcp", "TCP"], ["udp", "UDP"], ["both", "Both"]]);
    const port = h("input", { type: "number", class: "short", min: 1, max: 65535, value: v.port, "aria-label": "Incoming port" });
    const toHost = h("input", { type: "text", value: v.toHost, placeholder: "192.0.2.20", "aria-label": "Forward to address" });
    const toPort = h("input", { type: "number", class: "short", min: 1, max: 65535, value: v.toPort, "aria-label": "Destination port" });
    const iface = h("select", { "aria-label": "Arriving on" }, [["", "Any interface"], ...f.interfaces.filter(i => i !== "lo").map(i => [i, i])]
        .map(([val, l]) => h("option", { value: val, selected: val === v.iface }, l)));
    const sources = h("textarea", { rows: 2, class: "mono", placeholder: "Any. Or addresses and ranges: 192.0.2.0/24, 100.64.0.0/10", "aria-label": "Allowed sources" }, (v.sources || []).join(", "));
    const name = h("input", { type: "text", value: v.name || "", maxlength: 63, placeholder: "Web-to-Emby", "aria-label": "Name" });
    const description = h("input", { type: "text", value: v.description, maxlength: 140, "aria-label": "Description" });
    const enabled = h("input", { type: "checkbox", checked: v.enabled !== false });
    const hostRow = row("Forward to", toHost, h("span", { class: "help" }, "The other machine's IP address. This server forwards and masquerades the traffic, and turns on IP forwarding."));
    const toPortLabel = h("span", {});
    const show = () => { hostRow.hidden = kind.value !== "forward"; toPortLabel.textContent = kind.value === "forward" ? "Port on that machine" : "To port on this server" };
    const form = h("div", { class: "form" },
        row("Kind", kind), row("Protocol", proto), row("Incoming port", port),
        hostRow, h("div", { class: "frow" }, h("label", { class: "lbl" }, toPortLabel), h("div", { class: "ctl" }, toPort)),
        row("Arriving on", iface), row("Allowed sources", sources, h("span", { class: "help" }, "Leave empty for any source.")),
        row("Name", name), row("Description", description), row("", h("label", { class: "check" }, enabled, " Enabled")),
        h("p", { class: "full help" }, `Redirect sends traffic for a port to another port here (for example 80 to 8080). Forward sends it on to another machine. Cockpit's own port (${f.cockpitPort}) can't be used.`));
    show();
    modal(r ? `Edit ${r.name}` : "Add a port forward", form, r ? "Save" : "Add", async () => {
        const rule = { name: name.value.trim(), kind: kind.value, proto: proto.value, port: Number(port.value), toPort: Number(toPort.value),
            toHost: toHost.value.trim(), iface: iface.value, sources: sources.value, description: description.value.trim(), enabled: enabled.checked };
        const result = await NET.forwardingChange({ op: "save", old: r?.name, rule });
        toast(`Saved: ${result.changed}.`);
        await loadForwarding();
    });
}
PAGES.forwarding = () => {
    const f = S.fwd;
    const head = title("Port forwarding", "Send traffic arriving on a port to another port on this server, or on to another machine.", iconBtn("refresh", "Reload", () => loadForwarding()));
    if (S.admin !== true) return [head, note("info", "Turn on administrative access in Cockpit's top bar to manage port forwarding.")];
    if (!f) return [head, S.err.fwd ? note("bad", S.err.fwd) : loading()];
    const busy = Boolean(S.busy.fwd);
    const anyForward = f.rules.some(r => r.enabled !== false && r.kind === "forward");
    return [head,
        !f.nft ? note("bad", "nftables (the nft command) isn't installed, so port forwarding can't work.") : null,
        anyForward && f.ufw ? note("info", "Forwarded traffic is allowed through the firewall with a routed ufw rule for each Forward rule (labelled cockpit-network:NAME), for its interface and allowed sources only. Inbound security rules don't apply to forwarded traffic, so use Allowed sources to limit who can reach the other machine. A Redirect is checked by the inbound security rules for the port it redirects to.") : null,
        panel("Rules",
            h("div", { class: "toolbar" }, h("span", { class: "spacer" }), button("Add", () => fwdEditor(f, null), { kind: "primary", disabled: busy })),
            f.rules.length ? h("table", { class: "grid fwd-table" },
                h("thead", {}, h("tr", {}, ["Name", "Incoming", "Goes to", "Sources", "Status", ""].map(t => h("th", {}, t)))),
                h("tbody", {}, f.rules.map(r => {
                    const off = r.enabled === false;
                    return h("tr", { class: off ? "paused" : "" },
                        h("td", {}, h("div", { class: "name" }, r.name), r.description ? h("div", { class: "sub" }, r.description) : null),
                        h("td", { class: "mono" }, `${PROTO_LABEL[r.proto]} ${r.port}`, r.iface ? h("div", { class: "sub" }, `on ${r.iface}`) : null),
                        h("td", { class: "mono" }, r.kind === "forward" ? `${r.toHost}:${r.toPort}` : h("span", {}, `port ${r.toPort}`, h("span", { class: "sub" }, " on this server"))),
                        h("td", { class: "mono" }, r.sources.length ? r.sources.join(", ") : h("span", { class: "sub" }, "Any")),
                        h("td", {}, off ? badge("Disabled") : f.loaded ? badge("Active", "ok") : badge("Not loaded", "bad"),
                            r.conflict && !off ? h("div", { class: "sub warn-text", title: r.conflict }, r.conflict) : null),
                        h("td", { class: "act" }, h("div", { class: "row-actions" },
                            button("Edit", () => fwdEditor(f, r), { disabled: busy }),
                            button(off ? "Enable" : "Disable", () => void fwdDo(() => NET.forwardingChange({ op: "toggle", name: r.name, enabled: off }), `${off ? "Enabled" : "Disabled"} ${r.name}.`), { disabled: busy }),
                            button("Delete", async () => { if (await ask("", { title: `Delete ${r.name}`, label: "Delete", danger: true })) void fwdDo(() => NET.forwardingChange({ op: "delete", name: r.name }), `Deleted ${r.name}.`) }, { kind: "danger", disabled: busy }))));
                }))) : h("p", { class: "empty" }, "No port forwarding yet. Add redirects a port or forwards it to another machine."),
            h("p", { class: "help" }, `The rules are an nftables table (inet cockpit_network) loaded at start-up by cockpit-network-forwarding.service. IP forwarding is ${f.forwarding ? "on" : "off"}; Forward rules turn it on.`))];
};

/* ---------- Proxy ---------- */
function proxyDo(call, done) { return doChange("proxy", call, done, loadProxy) }
const TLS_LABEL = { auto: "Automatic (Let's Encrypt)", internal: "Caddy's own certificate", off: "HTTP only" };
function webEditor(p, s) {
    const v = s || { site: "", path: "/", upstream: "", tls: "internal", insecure: false, description: "", enabled: true };
    const row = (label, ...control) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...control));
    const name = h("input", { type: "text", value: v.name || "", maxlength: 63, placeholder: "emby", "aria-label": "Name" });
    const site = h("input", { type: "text", value: v.site, placeholder: "media.example.com or :8443", "aria-label": "Address" });
    const path = h("input", { type: "text", value: v.path, placeholder: "/", "aria-label": "Path" });
    const upstream = h("input", { type: "text", value: v.upstream, placeholder: "127.0.0.1:8096", "aria-label": "Send to" });
    const tls = h("select", { "aria-label": "HTTPS" }, Object.entries(TLS_LABEL).map(([k, l]) => h("option", { value: k, selected: k === v.tls }, l)));
    const insecure = h("input", { type: "checkbox", checked: v.insecure });
    const description = h("input", { type: "text", value: v.description, maxlength: 140, "aria-label": "Description" });
    const enabled = h("input", { type: "checkbox", checked: v.enabled !== false });
    modal(s ? `Edit ${s.name}` : "Add a web proxy", h("div", { class: "form" },
        row("Name", name),
        row("Address", site, h("span", { class: "help" }, "The name people use, such as media.example.com (its DNS must point here), or :PORT for any name on that port.")),
        row("Path", path, h("span", { class: "help" }, "/ for everything, or a path such as /qbittorrent, which is removed before passing it on.")),
        row("Send to", upstream, h("span", { class: "help" }, "The service: 127.0.0.1:8096, or https://192.0.2.5:8443.")),
        row("HTTPS", tls, h("span", { class: "help" }, "Automatic needs a public DNS name and ports 80 and 443 reachable from the internet. Caddy's own certificate works anywhere, but browsers warn until you trust it.")),
        row("", h("label", { class: "check" }, insecure, " The service uses a self-signed certificate (don't check it)")),
        row("Description", description), row("", h("label", { class: "check" }, enabled, " Enabled"))), s ? "Save" : "Add", async () => {
        const item = { name: name.value.trim(), site: site.value.trim(), path: path.value.trim() || "/", upstream: upstream.value.trim(), tls: tls.value,
            insecure: insecure.checked, description: description.value.trim(), enabled: enabled.checked };
        const r = await NET.proxyChange({ op: "save", kind: "web", old: s?.name, item });
        toast(`Saved: ${r.changed}. Caddy reloaded.`);
        await loadProxy();
    });
}
function tcpEditor(p, t) {
    const v = t || { proto: "tcp", port: "", host: "", toPort: "", bind: "", description: "", enabled: true };
    const row = (label, ...control) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...control));
    const name = h("input", { type: "text", value: v.name || "", maxlength: 63, placeholder: "ssh-to-nas", "aria-label": "Name" });
    const proto = h("select", { "aria-label": "Protocol" }, [["tcp", "TCP"], ["udp", "UDP"]].map(([k, l]) => h("option", { value: k, selected: k === v.proto }, l)));
    const port = h("input", { type: "number", class: "short", min: 1, max: 65535, value: v.port, "aria-label": "Listen on port" });
    const bind = h("select", { "aria-label": "Listen on address" }, [["", "All addresses"], ...p.addresses.map(a => [a, a])].map(([k, l]) => h("option", { value: k, selected: k === v.bind }, l)));
    const host = h("input", { type: "text", value: v.host, placeholder: "192.0.2.20 or nas.lan", "aria-label": "Send to host" });
    const toPort = h("input", { type: "number", class: "short", min: 1, max: 65535, value: v.toPort, "aria-label": "Send to port" });
    const description = h("input", { type: "text", value: v.description, maxlength: 140, "aria-label": "Description" });
    const enabled = h("input", { type: "checkbox", checked: v.enabled !== false });
    modal(t ? `Edit ${t.name}` : "Add a TCP or UDP proxy", h("div", { class: "form" },
        row("Name", name), row("Protocol", proto), row("Listen on port", port), row("Listen on address", bind),
        row("Send to", host), row("Port there", toPort), row("Description", description), row("", h("label", { class: "check" }, enabled, " Enabled")),
        h("p", { class: "full help" }, "A proxy makes its own connection to the destination, so the destination can be a name, reachable only from this server, or on another network. The destination sees this server's address, not the original one; Port forwarding keeps it.")),
        t ? "Save" : "Add", async () => {
        const item = { name: name.value.trim(), proto: proto.value, port: Number(port.value), bind: bind.value, host: host.value.trim(),
            toPort: Number(toPort.value), description: description.value.trim(), enabled: enabled.checked };
        const r = await NET.proxyChange({ op: "save", kind: "tcp", old: t?.name, item });
        toast(`Saved: ${r.changed}.`);
        await loadProxy();
    });
}
function serveEditor() {
    const row = (label, ...control) => h("div", { class: "frow" }, h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...control));
    const share = h("select", { "aria-label": "Share with" }, [["serve", "My tailnet (Serve)"], ["funnel", "The internet (Funnel)"]].map(([k, l]) => h("option", { value: k }, l)));
    const kind = h("select", { "aria-label": "Kind" }, [["web", "Web service (HTTPS)"], ["tcp", "TCP port"]].map(([k, l]) => h("option", { value: k }, l)));
    const port = h("select", { "aria-label": "Port" });
    const tcpPort = h("input", { type: "number", class: "short", min: 1, max: 65535, placeholder: "2222", "aria-label": "TCP port" });
    const path = h("input", { type: "text", value: "/", "aria-label": "Path" });
    const target = h("input", { type: "text", placeholder: "8096 or http://127.0.0.1:8096", "aria-label": "Send to" });
    const portRow = row("HTTPS port", port), tcpRow = row("Port on the tailnet", tcpPort), pathRow = row("Path", path, h("span", { class: "help" }, "/ for everything, or a path such as /qbittorrent."));
    const show = () => {
        const funnel = share.value === "funnel";
        if (funnel) kind.value = "web";
        kind.querySelector("option[value=tcp]").disabled = funnel;
        const ports = funnel ? TS.FUNNEL_PORTS : [443, 8443, 10000, 8080];
        const keep = port.value;
        port.replaceChildren(...ports.map(p => h("option", { value: p }, String(p))));
        if (ports.map(String).includes(keep)) port.value = keep;
        portRow.hidden = pathRow.hidden = kind.value !== "web"; tcpRow.hidden = kind.value !== "tcp";
        target.placeholder = kind.value === "tcp" ? "127.0.0.1:22" : "8096 or http://127.0.0.1:8096";
    };
    share.addEventListener("change", show); kind.addEventListener("change", show); show();
    modal("Share with Tailscale", h("div", { class: "form" }, row("Share with", share), row("Kind", kind), portRow, tcpRow, pathRow, row("Send to", target),
        h("p", { class: "full help" }, "Serve makes a service reachable at this server's name on your tailnet, with Tailscale's HTTPS certificate. Funnel also makes it reachable from the whole internet (ports 443, 8443 and 10000), so only funnel things meant to be public. Needs Tailscale 1.52 or newer, and HTTPS (and Funnel) turned on for your tailnet.")),
        "Share", async () => {
        const entry = { kind: kind.value, funnel: share.value === "funnel", port: kind.value === "tcp" ? Number(tcpPort.value) : Number(port.value), path: path.value.trim() || "/", target: target.value.trim() };
        await TS.serveAdd(entry);
        toast(entry.funnel ? "Shared on the internet with Funnel." : "Shared on your tailnet.");
        await loadServe();
    });
}
PAGES.proxy = () => {
    const p = S.proxy;
    const head = title("Reverse proxy", "Put services behind a name or port: web addresses with HTTPS (Caddy), sharing with Tailscale Serve and Funnel, and plain TCP/UDP relays.", iconBtn("refresh", "Reload", () => loadProxy()));
    if (S.admin !== true) return [head, note("info", "Turn on administrative access in Cockpit's top bar to manage proxies.")];
    if (!p) return [head, S.err.proxy ? note("bad", S.err.proxy) : loading()];
    const busy = Boolean(S.busy.proxy);
    const actions = (kind, item, edit) => h("div", { class: "row-actions" },
        button("Edit", edit, { disabled: busy }),
        button(item.enabled === false ? "Enable" : "Disable", () => void proxyDo(() => NET.proxyChange({ op: "toggle", kind, name: item.name, enabled: item.enabled === false }), `${item.enabled === false ? "Enabled" : "Disabled"} ${item.name}.`), { disabled: busy }),
        button("Delete", async () => { if (await ask("", { title: `Delete ${item.name}`, label: "Delete", danger: true })) void proxyDo(() => NET.proxyChange({ op: "delete", kind, name: item.name }), `Deleted ${item.name}.`) }, { kind: "danger", disabled: busy }));
    const install = (what, call) => button(S.busy.proxy ? "Installing…" : `Install ${what}`, () => void proxyDo(call, `Installed ${what}.`), { kind: "primary", disabled: busy || !p.canInstall });
    const ts = S.installed && S.status?.state === "Running";
    if (ts && !S.serveLoaded) void loadServe();  // Tailscale's status can arrive after this page's own data
    return [head,
        panel("Web reverse proxy (Caddy)",
            !p.caddy ? [h("p", {}, "Caddy is a web server that proxies names and paths to your services and gets HTTPS certificates by itself. It comes from Ubuntu's packages."), h("div", { class: "toolbar" }, install("Caddy", () => NET.caddyInstall()))] : [
                h("div", { class: "toolbar" }, h("span", {}, "Caddy ", p.caddyVersion, " · ", p.caddyState === "active" ? badge("Running", "ok") : badge(p.caddyState, "warn")),
                    h("span", { class: "spacer" }), button("Add", () => webEditor(p, null), { kind: "primary", disabled: busy })),
                p.portsInUse.length ? note("warn", `${p.portsInUse.map(x => `${x.process || "Another program"} uses port ${x.port}`).join("; ")}. Caddy needs ports 80 and 443 for named addresses.`) : null,
                p.redirects.length ? note("warn", `Port forwarding redirects ${p.redirects.map(r => r.port).join(" and ")} (${p.redirects.map(r => r.name).join(", ")}), so Caddy won't get that traffic. Disable those rules on the Port forwarding page to use Caddy for web addresses.`) : null,
                p.web.length ? h("table", { class: "grid" }, h("thead", {}, h("tr", {}, ["Name", "Address", "Sends to", "HTTPS", ""].map(t => h("th", {}, t)))),
                    h("tbody", {}, p.web.map(s => h("tr", { class: s.enabled === false ? "paused" : "" },
                        h("td", {}, h("div", { class: "name" }, s.name), s.description ? h("div", { class: "sub" }, s.description) : null),
                        h("td", { class: "mono" }, `${s.site}${s.path === "/" ? "" : s.path}`),
                        h("td", { class: "mono" }, s.upstream, s.insecure ? h("div", { class: "sub" }, "certificate not checked") : null),
                        h("td", {}, s.enabled === false ? badge("Disabled") : TLS_LABEL[s.tls]),
                        h("td", { class: "act" }, actions("web", s, () => webEditor(p, s))))))) : h("p", { class: "empty" }, "No web proxies yet.")]),
        panel("Tailscale Serve and Funnel",
            !S.installed ? h("p", {}, "Tailscale isn't installed. See the Tailscale pages.") : !ts ? h("p", {}, "Connect Tailscale first (Tailscale → Connection).") : [
                h("div", { class: "toolbar" }, h("span", { class: "sub" }, S.status.self?.dnsName ? `This server on your tailnet: ${S.status.self.dnsName}` : ""),
                    h("span", { class: "spacer" }), button("Share", () => serveEditor(), { kind: "primary", disabled: busy })),
                S.err.serve ? note("warn", S.err.serve) : null,
                S.serve?.length ? h("table", { class: "grid" }, h("thead", {}, h("tr", {}, ["Shared as", "Sends to", "Who can reach it", ""].map(t => h("th", {}, t)))),
                    h("tbody", {}, S.serve.map(e => h("tr", {},
                        h("td", { class: "mono" }, e.url || `${e.kind} ${e.port}${e.path}`),
                        h("td", { class: "mono" }, e.target),
                        h("td", {}, e.funnel ? badge("Internet (Funnel)", "warn") : badge("Tailnet", "info")),
                        h("td", { class: "act" }, button("Stop sharing", async () => { if (await ask("", { title: `Stop sharing ${e.url || e.port}`, label: "Stop sharing", danger: true })) void doChange("proxy", () => TS.serveRemove(e), "Stopped sharing.", loadServe) }, { kind: "danger", disabled: busy })))))) : h("p", { class: "empty" }, "Nothing shared yet.")]),
        panel("TCP and UDP proxies",
            !p.socat ? [h("p", {}, "TCP and UDP proxies use socat, a small relay from Ubuntu's packages. Each proxy runs as its own service."), h("div", { class: "toolbar" }, install("socat", () => NET.socatInstall()))] : [
                h("div", { class: "toolbar" }, h("span", { class: "spacer" }), button("Add", () => tcpEditor(p, null), { kind: "primary", disabled: busy })),
                p.tcp.length ? h("table", { class: "grid" }, h("thead", {}, h("tr", {}, ["Name", "Listens on", "Sends to", "Status", ""].map(t => h("th", {}, t)))),
                    h("tbody", {}, p.tcp.map(t => h("tr", { class: t.enabled === false ? "paused" : "" },
                        h("td", {}, h("div", { class: "name" }, t.name), t.description ? h("div", { class: "sub" }, t.description) : null),
                        h("td", { class: "mono" }, `${t.proto.toUpperCase()} ${t.bind ? t.bind + ":" : ""}${t.port}`),
                        h("td", { class: "mono" }, `${t.host}:${t.toPort}`),
                        h("td", {}, t.enabled === false ? badge("Disabled") : t.state === "active" ? badge("Running", "ok") : badge(t.state, "bad")),
                        h("td", { class: "act" }, actions("tcp", t, () => tcpEditor(p, t))))))) : h("p", { class: "empty" }, "No TCP or UDP proxies yet.")])];
};

/* ---------------- Logs: Network's changes, its services, and what the firewall blocked ---------------- */
const NET_LOG_TYPES = { all: "All", change: "Changes", service: "Services", firewall: "Firewall" };
const NET_TYPE_BADGES = { change: ["Change", "info"], service: ["Service", ""], firewall: ["Firewall", "warn"] };
const NET_LOG_HOURS = [[1, "Last hour"], [6, "6 hours"], [24, "24 hours"], [168, "7 days"], [720, "30 days"]];
async function loadLogs() {
    if (S.busy.logs) return;
    S.busy.logs = true; render();
    try { S.logs = await NET.logs(S.logHours || 24); S.err.logs = "" }
    catch (e) { S.err.logs = e.message }
    finally { S.busy.logs = false; render() }
}
async function showChangeLog(entry) {
    const out = h("pre", { class: "task-output" }, "Loading…");
    modal(entry.title, out, null, null);
    try { out.textContent = (await NET.log(entry.ref)).text } catch (e) { out.textContent = e.message }
}
PAGES.logs = () => {
    const data = S.logs, type = S.logType || "all", q = (S.logSearch || "").trim().toLowerCase();
    const list = (data?.entries || []).filter(e => (type === "all" || e.type === type) && (!q || `${e.title} ${e.message}`.toLowerCase().includes(q)));
    const zone = data?.timezone;
    const when = at => new Date(at * 1000).toLocaleString([], { timeZone: zone || undefined, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    return [
        pageHead("Logs", "Every change made in Network with who made it, its services starting and failing, and what the firewall blocked."),
        zone ? h("p", { class: "help zone-note" }, `Times are in the server's time zone, ${zone}.`) : null,
        S.err.logs ? h("div", { class: "banner bad" }, h("div", { class: "txt" }, S.err.logs)) : null,
        panel("Activity",
            h("div", { class: "toolbar log-toolbar" },
                h("div", { class: "seg", role: "group", "aria-label": "Show" }, Object.entries(NET_LOG_TYPES).map(([key, label]) =>
                    h("button", { type: "button", class: `btn ${type === key ? "on" : ""}`, "aria-pressed": String(type === key),
                        onclick: () => { S.logType = key; render() } }, label))),
                h("select", { "aria-label": "Time", onchange: e => { S.logHours = Number(e.target.value); void loadLogs() } },
                    NET_LOG_HOURS.map(([v, l]) => h("option", { value: v, selected: v === (S.logHours || 24) ? "" : null }, l))),
                h("input", { type: "search", placeholder: "Search", value: S.logSearch || "", "aria-label": "Search logs", "data-fk": "logsearch",
                    oninput: e => { S.logSearch = e.target.value; render() } }),
                h("span", { class: "spacer" }),
                button(S.busy.logs ? "Loading…" : "Refresh", () => void loadLogs(), { disabled: S.busy.logs })),
            !data ? h("p", {}, S.busy.logs ? "Loading…" : "")
                : list.length ? h("table", { class: "grid log-table" },
                    h("colgroup", {}, h("col", { class: "c-logwhen" }), h("col", { class: "c-logtype" }), h("col")),
                    h("thead", {}, h("tr", {}, h("th", {}, "When"), h("th", {}, "Type"), h("th", {}, "What"))),
                    h("tbody", {}, list.slice(0, 500).map(e => h("tr", { class: e.level === "error" ? "log-error" : "" },
                        h("td", { class: "nowrap" }, when(e.at)),
                        h("td", {}, badge(...NET_TYPE_BADGES[e.type]), e.level === "error" ? [" ", badge("Failed", "bad")] : null),
                        h("td", {}, h("div", { class: "name" }, e.title),
                            e.message ? h("div", { class: "sub" }, e.message) : null,
                            e.ref ? h("button", { type: "button", class: "linkbtn", onclick: () => void showChangeLog(e) }, "Details") : null)))))
                : h("p", { class: "empty" }, "Nothing in this time range."),
            data?.truncated || list.length > 500 ? h("p", { class: "help" }, "Showing the newest 500 entries. Choose a shorter time or search to narrow it.") : null),
        h("p", { class: "help" }, "Changes from every plugin, sign-ins and the whole system journal are together in Updates > Logs."),
        h("div", { class: "panel" }, h("div", { class: "panel-title" }, "Keep logs"), h("div", { class: "panel-body" }, Kit.logControls({ name: "Network", helper: ["/usr/local/sbin/cockpit-network-runner"], onChange: () => void loadLogs() }))),
    ];
};

/* ---------------- Settings: alerts, and where Network keeps things ---------------- */
async function loadAbout() {
    try { S.about = await NET.about() } catch (e) { S.about = { error: e.message } }
    render();
}
PAGES.settings = () => {
    const a = S.about;
    const row = (label, value) => h("div", { class: "about-row" }, h("div", { class: "sub" }, label), h("div", { class: "mono" }, value || "—"));
    return [
        pageHead("Settings", "Alerts, and where Network keeps its settings and records. Tailscale's own options are under Tailscale > Options."),
        panel("Alerts", h("p", {}, "Updates' notifications send Network's alerts with the other plugins' (Updates > Settings > Notifications). Firewall alerts come from Security."),
            a && a.notify === false ? h("p", { class: "help" }, "Updates' notification helper isn't installed; update Updates to add it.") : null,
            h("div", { class: "toolbar" }, button("Open Notifications", () => cockpit.jump("/cockpit-updates/settings")))),
        panel("About",
            a?.error ? h("div", { class: "banner bad" }, h("div", { class: "txt" }, a.error)) : null,
            h("div", { class: "about-grid" },
                row("This page", `Network ${TS.PLUGIN_VERSION}`),
                row("Helper", a ? `${a.runner || ""}${a.version ? ` (${a.version})` : ""}` : "Loading…"),
                row("Settings", a?.settings), row("State", a?.state), row("Change records", a?.logs)),
            a?.version && a.version !== TS.PLUGIN_VERSION ? h("div", { class: "banner warn" }, h("div", { class: "txt" }, "This page and its helper are different versions. Update Network in Updates > Plugins.")) : null,
            h("p", { class: "help" }, "Network is installed, updated and removed in ",
                h("a", { href: "#", onclick: e => { e.preventDefault(); cockpit.jump("/cockpit-updates/plugins") } }, "Updates > Plugins"),
                ". Removing it leaves forwarding, proxies and Tailscale running as they are; the firewall is Security's.")),
    ];
};

/* ---------- Cloudflare Tunnel (cloudflared) ---------- */
let cloudflareTimer = null;
async function loadCloudflare() {
    if (S.admin !== true) return;
    try { S.cfd = await NET.cloudflared(); delete S.err.cfd } catch (e) { S.err.cfd = e.message }
    render();
    // While it is starting, or on with no connection yet, look again shortly.
    clearTimeout(cloudflareTimer);
    const settling = S.cfd && (S.cfd.state === "activating" || (S.cfd.state === "active" && !S.cfd.connections));
    if (S.page === "cloudflare") cloudflareTimer = setTimeout(() => { if (S.page === "cloudflare" && !document.hidden) void loadCloudflare() }, settling ? 3000 : 15000);
}
function cloudflareDo(call, done) { return doChange("cfd", call, done, loadCloudflare) }

/* The token is typed here and sent straight to the helper, which keeps it in a root-only file. It is never shown again. */
function cloudflareSetup(replacing) {
    const token = h("input", { type: "password", autocomplete: "off", spellcheck: "false", placeholder: "sudo cloudflared service install eyJ…", "aria-label": "Tunnel token or install command" });
    modal(replacing ? "Replace the tunnel token" : "Set up the tunnel", h("div", { class: "form" },
        ...field("Token", token, helpText("Paste the install command Cloudflare shows for Debian, or just its long token. ",
            "The token is saved in a file only root can read, and isn't shown again or written to any log.")),
        ...field("", helpText(replacing ? "The tunnel restarts with the new token. Use this to move this server to another tunnel, or after refreshing the token in Cloudflare."
            : "The tunnel is turned on straight away and starts with the server from then on."))),
    replacing ? "Replace and restart" : "Set up and turn on", async () => {
        if (!token.value.trim()) throw new Error("Paste the token first.");
        const result = await NET.cloudflaredSetup(token.value);
        token.value = "";
        toast(`Tunnel ${result.tunnel.slice(0, 8)}… is set up and starting.`);
        await loadCloudflare();
    });
}

/* The token box on the page itself. One box is kept across redraws, so what was pasted stays while cloudflared installs or the page refreshes. */
const cfdToken = h("input", { type: "password", autocomplete: "off", spellcheck: "false", placeholder: "sudo cloudflared service install eyJ…", "aria-label": "Tunnel token or install command", "data-fk": "cfd-token" });
function cloudflareApply() {
    if (!cfdToken.value.trim()) return toast("Paste the token first.", true);
    return cloudflareDo(async () => {
        if (!S.cfd.installed) { await NET.cloudflaredInstall(); S.cfd = await NET.cloudflared() }
        const result = await NET.cloudflaredSetup(cfdToken.value);
        cfdToken.value = "";
        return result;
    }, result => `Tunnel ${result.tunnel.slice(0, 8)}… is set up and starting.`);
}
function cloudflareTokenForm(c, busy) {
    if (!c.systemd) return note("warn", "This needs systemd, which isn't running on this server.");
    const needsInstall = !c.installed;
    return [h("div", { class: "form" },
            ...field("Tunnel token", cfdToken, helpText("Paste the install command Cloudflare shows for Debian, or just its long token. ",
                "The token is saved in a file only root can read, and isn't shown again or written to any log."))),
        h("div", { class: "toolbar" },
            button(busy ? "Working…" : needsInstall ? "Install cloudflared and set up" : "Set up and turn on", () => void cloudflareApply(), { kind: "primary", disabled: busy || (needsInstall && !c.canInstall) }),
            h("span", { class: "sub" }, needsInstall ? "cloudflared is installed first, then the tunnel is turned on." : "The tunnel is turned on straight away and starts with the server from then on."))];
}

/* Update cloudflared itself from its package source. A running tunnel is restarted onto the new version. */
async function cloudflareUpdate(c) {
    const on = c.state === "active" || c.state === "activating";
    if (on && !await ask("If a newer cloudflared is found it is installed and the tunnel restarts onto it, so what it publishes drops for a few seconds.", { title: "Update cloudflared", label: "Update" })) return;
    void cloudflareDo(() => NET.cloudflaredUpdate(), r => !r.updated ? `cloudflared ${r.to} is already the newest.`
        : `Updated cloudflared from ${r.from || "?"} to ${r.to}.${r.restarted ? " The tunnel restarted onto it." : ""}`);
}
function cloudflareUpdateButton(c, busy) {
    return c.canUpdate ? button(busy ? "Working…" : c.latest ? `Update cloudflared to ${c.latest}` : "Update cloudflared", () => void cloudflareUpdate(c), { disabled: busy, kind: c.latest ? "primary" : undefined }) : null;
}

PAGES.cloudflare = () => {
    const c = S.cfd;
    const head = title("Cloudflare Tunnel", "Publish services on this server through Cloudflare, with no ports opened on your router: cloudflared connects out to Cloudflare, and Cloudflare sends visitors down that connection.",
        iconBtn("refresh", "Reload", () => loadCloudflare()));
    if (S.admin !== true) return [head, note("info", "Turn on administrative access in Cockpit's top bar to manage the tunnel.")];
    if (!c) return [head, S.err.cfd ? note("bad", S.err.cfd) : loading()];
    const busy = Boolean(S.busy.cfd);
    const dash = h("a", { href: "https://one.dash.cloudflare.com/", target: "_blank", rel: "noopener noreferrer" }, "Cloudflare's dashboard ↗");
    const steps = h("ol", { class: "steps" },
        h("li", {}, "In ", dash, ", open Networks, then Tunnels, and create a tunnel of the Cloudflared kind (or open one you have)."),
        h("li", {}, "Choose Debian as the system. Cloudflare shows an install command ending in a long token: copy it."),
        h("li", {}, "Paste it here. Then, back in the dashboard, add a public hostname for each service, such as http://localhost:8096."));
    if (!c.installed) return [head,
        panel("1. Install cloudflared", h("p", {}, "cloudflared is Cloudflare's connector. It is installed from Cloudflare's own package source (pkg.cloudflare.com), which is added to this server with its signing key, so it is kept up to date with your other packages."),
            h("div", { class: "toolbar" }, button(busy ? "Installing…" : "Install cloudflared", () => void cloudflareDo(() => NET.cloudflaredInstall(), "Installed cloudflared."), { disabled: busy || !c.canInstall }),
                c.canInstall ? null : h("span", { class: "sub" }, "This server has no apt: install cloudflared with its own package manager, then reload."))),
        panel("2. Set up the tunnel", steps, cloudflareTokenForm(c, busy))];
    if (!c.unit) return [head,
        panel("Set up the tunnel", h("p", {}, `cloudflared ${c.version} is installed. A tunnel is made in Cloudflare's dashboard and runs here from its token.`), steps,
            cloudflareTokenForm(c, busy)),
        c.canUpdate ? panel("cloudflared", h("p", {}, c.latest ? `Version ${c.latest} is available.` : "Checks Cloudflare's package source for a newer version and installs it."),
            h("div", { class: "toolbar" }, cloudflareUpdateButton(c, busy))) : null];
    const on = c.state === "active" || c.state === "activating";
    const [label, kind, sub] = c.state === "active"
        ? (c.connections === null ? ["Running", "green", "it doesn't report its connections"] : c.connections > 0 ? ["Connected", "green", `${c.connections} connection${c.connections === 1 ? "" : "s"} to Cloudflare`] : ["Not connected", "amber", "running, with no connection to Cloudflare yet"])
        : c.state === "activating" ? ["Starting…", "amber", "connecting to Cloudflare"]
        : c.state === "failed" ? ["Failed", "red", "the service stopped with an error"] : ["Off", "slate", c.enabled ? "stopped" : "stopped, and not started with the server"];
    const names = c.hostnames;
    return [head,
        c.said ? note("bad", c.said) : null,
        Kit.tiles([
            { icon: icon("power"), color: kind, label: "Tunnel", value: label, sub },
            { icon: icon("globe"), color: "blue", label: "Public hostnames", value: names ? String(names.length) : "Not known", sub: names ? "set in Cloudflare's dashboard" : "not received yet" },
            { icon: icon("server"), color: "teal", label: "cloudflared", value: c.version || "Not known", sub: c.latest ? `${c.latest} is available` : c.enabled ? "starts with the server" : "doesn't start with the server" }], "Cloudflare Tunnel"),
        panel("Tunnel",
            h("dl", { class: "facts" },
                fact("Tunnel ID", c.tunnel || (c.ours ? "" : "Set up with cloudflared's own installer")),
                c.account ? fact("Cloudflare account", c.account) : null,
                fact("Service", c.unit)),
            h("div", { class: "toolbar" },
                on ? button(busy ? "Working…" : "Turn off", async () => {
                        if (await ask("Everything published through this tunnel stops being reachable from the internet until you turn it on again. It also stays off after a restart.", { title: "Turn the tunnel off", label: "Turn off", danger: true }))
                            void cloudflareDo(() => NET.cloudflaredOff(), "The tunnel is off.");
                    }, { disabled: busy })
                    : button(busy ? "Working…" : "Turn on", () => void cloudflareDo(() => NET.cloudflaredOn(), "The tunnel is starting."), { kind: "primary", disabled: busy }),
                cloudflareUpdateButton(c, busy),
                c.ours ? button("Replace token…", () => cloudflareSetup(true), { disabled: busy }) : null,
                c.ours ? button("Remove…", async () => {
                    if (await ask("The tunnel's service and its saved token are removed from this server, and what it published stops being reachable. cloudflared stays installed, and the tunnel itself stays in Cloudflare's dashboard.", { title: "Remove the tunnel from this server", label: "Remove", danger: true }))
                        void cloudflareDo(() => NET.cloudflaredRemove(), "The tunnel was removed from this server.");
                }, { kind: "danger", disabled: busy }) : null),
            c.ours ? null : h("p", { class: "help" }, "This tunnel was set up with cloudflared's own installer, so Network turns it on and off as it is. Its token sits in that service's file.")),
        h("div", { class: "panel" },
            h("div", { class: "panel-title" }, "Public hostnames", h("span", { class: "spacer" }), dash),
            names && names.length ? h("table", { class: "grid" },
                h("thead", {}, h("tr", {}, ["Address", "Sends to"].map(t => h("th", {}, t)))),
                h("tbody", {}, names.map(row => h("tr", {},
                    h("td", { class: "mono" }, h("a", { href: `https://${row.hostname}${row.path && row.path.startsWith("/") ? row.path : ""}`, target: "_blank", rel: "noopener noreferrer" }, row.hostname + (row.path ? ` ${row.path}` : ""))),
                    h("td", { class: "mono" }, row.service)))))
                : h("p", { class: "empty" }, names ? "No public hostname yet. Add one to the tunnel in Cloudflare's dashboard." : "Nothing received from Cloudflare yet. The list fills in once the tunnel has connected."),
            h("p", { class: "help" }, "Public hostnames are added and changed in Cloudflare's dashboard (the tunnel's Public Hostname tab), and reach this server within seconds. This list is what Cloudflare last sent, read from cloudflared's log. \"localhost\" in Sends to means this server."))];
};
