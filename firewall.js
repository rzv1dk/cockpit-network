/* Network – the Firewall page, read only. The firewall is managed in Security from Network 1.8.0 (Security 0.3.0), which
   carried the rules over; this page shows the same rules, open ports and what was blocked, and opens Security to change them. */
"use strict";

async function loadFirewall() {
    if (state.fwBusy) return;
    state.fwBusy = true; render();
    try { state.fw = await NET.firewall(); state.fwError = ""; state.fwLoadedAt = Date.now(); fwCountdown() }
    catch (e) { state.fwError = e.message }
    finally { state.fwBusy = false; render() }
}
/* Opens Security's Firewall page, or Updates > Plugins to install Security. */
const openSecurity = () => cockpit.jump(state.fw?.security === false ? "/cockpit-updates/plugins" : "/cockpit-security/firewall");
function managedNote(fw) {
    const n = note("info", h("strong", {}, "The firewall is managed in Security now. "),
        fw.security === false ? "Install Security from Updates > Plugins to change the rules; until then they stay as they are and are shown here."
            : "Add, edit or delete rules, and turn the firewall on or off, in Security > Firewall.",
        " ", button(fw.security === false ? "Install Security" : "Manage in Security", openSecurity, { kind: "primary" }));
    n.classList.add("fw-managed");
    return n;
}
/* A change made with Network 1.7 before the move may still be waiting to be kept: it can be finished here. */
async function fwDo(call, done) {
    state.fwWorking = true; render();
    try {
        let result;
        try { result = await call({}) }
        catch (e) {
            if (!String(e.message).startsWith("LOCKOUT:")) throw e;
            if (!await ask(`${e.message.slice(9)}\n\nOnly continue if you can reach this server another way (a console, or a rule for your own address).`, { title: "You could lose access", label: "Continue anyway", danger: true })) return;
            result = await call({ acceptLockout: true });
        }
        if (done) toast(typeof done === "function" ? done(result) : done);
        await loadFirewall();
    } catch (e) { toast(e.message, true) }
    finally { state.fwWorking = false; render() }
}
/* Apply with rollback: while a change waits to be kept, count down and offer Keep or Undo; at zero the server undoes it. */
function fwSecondsLeft() {
    const p = state.fw?.pending;
    return p ? Math.max(0, p.seconds - Math.floor((Date.now() - (state.fwLoadedAt || Date.now())) / 1000)) : 0;
}
function fwCountdown() {
    clearInterval(state.fwTimer);
    if (!state.fw?.pending) return;
    state.fwTimer = setInterval(() => {
        if (!fwSecondsLeft()) { clearInterval(state.fwTimer); setTimeout(() => void loadFirewall(), 3000) }
        const n = document.querySelector(".fw-pending .fw-secs");
        if (n) n.textContent = String(fwSecondsLeft()); else render();
    }, 1000);
}
function fwPendingBanner(fw) {
    if (!fw.pending) return null;
    const left = fwSecondsLeft();
    return h("div", { class: "note warn fw-pending", role: "alert" },
        h("div", { class: "fw-pending-text" }, h("strong", {}, "Keep these firewall changes?"), " ",
            left ? ["They'll be undone in ", h("span", { class: "fw-secs" }, String(left)), " seconds unless you keep them, so a change that cuts off this page puts itself back."]
                : "The time ran out, so the changes are being undone."),
        h("div", { class: "row-actions" },
            button("Undo now", () => void fwDo(() => NET.firewallRevert(), "Undid the firewall changes."), { disabled: state.fwWorking || !left }),
            button("Keep changes", () => void fwDo(() => NET.firewallConfirm(), "Kept the firewall changes."), { kind: "primary", disabled: state.fwWorking || !left })));
}
const TAG_LABELS = { Tailscale: "Tailscale", PrivateNetworks: "Private networks", LocalNetwork: "Local network" };
const endpointText = e => e.kind === "any" ? "Any" : e.kind === "tag" ? h("span", {}, TAG_LABELS[e.tag] || e.tag, h("span", { class: "sub" }, " (tag)"))
    : h("span", { class: "mono", title: e.addresses.join("\n") }, e.addresses[0], e.addresses.length > 1 ? h("span", { class: "sub" }, ` +${e.addresses.length - 1}`) : "");
const ACTIONS = { allow: ["Allow", "ok"], deny: ["Deny", "bad"], reject: ["Reject", "bad"], limit: ["Limit", "ok"] };
const actionBadge = a => badge(...(ACTIONS[a] || ACTIONS.deny));
function defaultRules(fw, direction) {
    const d = fw.defaults;
    const rows = direction === "inbound"
        ? [[65000, "AllowLoopback", "Any", "Any", "This server (lo)", "Any", "allow", "Traffic within this server."],
           [65001, "AllowReplies", "Any", "Any", "Any", "Any", "allow", "Replies to connections this server made, and parts of connections already allowed."],
           [65002, "AllowICMP", "Any", "ICMP", "Any", "Any", "allow", "Ping and network error messages (ufw's before.rules)."],
           [65500, d.incoming === "allow" ? "AllowAllInBound" : "DenyAllInBound", "Any", "Any", "Any", "Any", d.incoming, "Everything not matched above. Change it in Security > Firewall."]]
        : [[65000, "AllowLoopback", "Any", "Any", "Any", "This server (lo)", "allow", "Traffic within this server."],
           [65001, "AllowReplies", "Any", "Any", "Any", "Any", "allow", "Replies to connections that were allowed in."],
           [65500, d.outgoing === "allow" ? "AllowAllOutBound" : "DenyAllOutBound", "Any", "Any", "Any", "Any", d.outgoing, "Everything not matched above. Change it in Security > Firewall."]];
    return rows.map(([p, name, port, proto, src, dst, action, note]) => h("tr", { class: "default-rule", title: note },
        h("td", { class: "mono" }, String(p)), h("td", { title: name }, h("div", {}, name), h("div", { class: "sub" }, "Default rule")), h("td", { class: "mono" }, portText(port, proto)),
        h("td", {}, src), h("td", {}, dst), h("td", {}, actionBadge(action === "reject" ? "deny" : action)),
        h("td", { class: "num sub", title: "ufw's built-in rules aren't counted here" }, "—")));
}
/* Matches: new connections a rule decided, from the kernel's counters. */
function hitsCell(fw, r) {
    const c = fw.counters;
    if (!c || !c.available || r.enabled === false || !fw.active) return h("td", { class: "num sub" }, "—");
    const hit = c.hits[`${r.direction}:${r.name}`] || { packets: 0, bytes: 0 };
    return h("td", { class: "num", title: `${hit.packets.toLocaleString()} new connection${hit.packets === 1 ? "" : "s"}, ${formatBytes(hit.bytes)}` },
        hit.packets.toLocaleString());
}
function formatBytes(n) {
    const units = ["B", "KB", "MB", "GB", "TB"];
    let i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++ }
    return `${i ? n.toFixed(1) : n} ${units[i]}`;
}
/* Port and protocol in one column: 22/TCP, Any/UDP, ICMP, Any. */
function portText(ports, protocol) {
    const port = ports === "*" || ports === "Any" ? "Any" : ports;
    const proto = protocol === "any" || protocol === "Any" ? "" : protocol.toUpperCase();
    return proto === "ICMP" ? "ICMP" : proto ? `${port}/${proto}` : port;
}
function nsgRow(fw, r) {
    const off = r.enabled === false;
    return h("tr", { class: off ? "paused" : "" },
        h("td", { class: "mono" }, String(r.priority)),
        h("td", { title: r.name }, h("div", { class: "name" }, r.name), r.description ? h("div", { class: "sub", title: r.description }, r.description) : null,
            r.iface || r.log ? h("div", { class: "sub" }, [r.iface ? `on ${r.iface}` : "", r.log ? (r.log === "log" ? "logs new connections" : "logs all packets") : ""].filter(Boolean).join(" · ")) : null),
        h("td", { class: "mono" }, portText(r.destinationPorts, r.protocol), r.sourcePorts !== "*" ? h("div", { class: "sub" }, `from port ${r.sourcePorts}`) : null),
        h("td", {}, endpointText(r.source)), h("td", {}, endpointText(r.destination)),
        h("td", {}, off ? badge("Disabled") : actionBadge(r.action)),
        hitsCell(fw, r));
}
function nsgMatches(r, q) {
    if (!q) return true;
    const text = [r.name, r.description, r.destinationPorts, r.protocol, r.action, r.iface, r.source.tag, r.destination.tag,
        ...(r.source.addresses || []), ...(r.destination.addresses || [])].join(" ").toLowerCase();
    return text.includes(q.toLowerCase());
}
function firewallPage() {
    const fw = state.fw;
    const head = title("Firewall", "This server's firewall rules, shown read only. They're managed in Security.");
    if (!fw) return [head, state.fwError ? note("bad", state.fwError) : h("p", {}, state.fwBusy ? "Loading the firewall…" : "")];
    if (!fw.installed) return [head, managedNote(fw),
        panel("ufw isn't installed", h("p", {}, "ufw (Uncomplicated Firewall) is Ubuntu's standard firewall. Security > Firewall offers to install it."))];
    const direction = state.fwDirection;
    const rules = fw.rules.filter(r => r.direction === direction);
    const shown = rules.filter(r => nsgMatches(r, state.fwSearch));
    const count = d => fw.rules.filter(r => r.direction === d).length;
    const offCount = d => fw.rules.filter(r => r.direction === d && r.enabled === false).length;
    return [
        head,
        state.fwError ? note("bad", state.fwError) : null,
        fwPendingBanner(fw),
        managedNote(fw),
        fw.firewalld ? note("warn", "firewalld is also running. Two firewalls give confusing results: turn one off.") : null,
        fw.active && fw.lockout ? note("bad", `No inbound rule allows Cockpit's port ${fw.cockpitPort}. New connections to Cockpit are blocked; add a rule in Security.`) : null,
        Kit.tiles([
            { icon: icon("shield"), color: fw.active ? "green" : "red", label: "Firewall", value: fw.active ? "On" : "Off",
              sub: `Logging ${fw.defaults.logging}${fw.defaults.ipv6 ? " · IPv6 on" : " · IPv6 off"}` },
            { icon: icon("download"), color: "blue", label: "Inbound rules", value: String(count("inbound")),
              sub: `default ${fw.defaults.incoming === "allow" ? "Allow" : "Deny"}${offCount("inbound") ? ` · ${offCount("inbound")} disabled` : ""}`,
              onclick: () => { state.fwDirection = "inbound"; render() } },
            { icon: icon("upload"), color: "violet", label: "Outbound rules", value: String(count("outbound")),
              sub: `default ${fw.defaults.outgoing === "allow" ? "Allow" : "Deny"}${offCount("outbound") ? ` · ${offCount("outbound")} disabled` : ""}`,
              onclick: () => { state.fwDirection = "outbound"; render() } },
            { icon: icon("globe"), color: "teal", label: "Open ports", value: String(fw.ports.length), sub: "listening" },
            { icon: icon("warn"), color: fw.blocked.length ? "amber" : "slate", label: "Recently blocked", value: String(fw.blocked.length),
              sub: fw.blocked.length ? `last from ${fw.blocked[0].from}` : fw.defaults.logging === "off" ? "logging is off" : "none logged" }], "Status"),
        panel("Security rules",
            h("div", { class: "toolbar fw-toolbar" },
                h("div", { class: "seg" }, [["inbound", "Inbound"], ["outbound", "Outbound"]].map(([d, l]) =>
                    button(`${l} (${count(d)})`, () => { state.fwDirection = d; render() }, { kind: d === direction ? "on" : "" }))),
                h("input", { type: "search", placeholder: "Filter rules", value: state.fwSearch, "aria-label": "Filter rules",
                    oninput: e => { state.fwSearch = e.target.value; render(); const i = document.querySelector("input[aria-label='Filter rules']"); i?.focus(); i?.setSelectionRange(i.value.length, i.value.length) } }),
                h("span", { class: "spacer" }),
                button(state.fwBusy ? "Loading…" : "Refresh", () => void loadFirewall(), { disabled: state.fwBusy })),
            h("table", { class: "grid fw-table" },
                h("colgroup", {}, h("col", { class: "c-prio" }), h("col"), h("col", { class: "c-port" }),
                    h("col", { class: "c-end" }), h("col", { class: "c-end" }), h("col", { class: "c-action" }), h("col", { class: "c-hits" })),
                h("thead", {}, h("tr", {}, ...["Priority", "Name", "Port", "Source", "Destination", "Action", "Matches"].map(t => h("th", { class: t === "Matches" ? "num" : null }, t)))),
                h("tbody", {}, shown.map(r => nsgRow(fw, r)),
                    !rules.length ? h("tr", {}, h("td", { colspan: 7, class: "empty" }, `No ${direction} rules.`)) : null,
                    state.fwSearch ? null : defaultRules(fw, direction))),
            fw.active && fw.counters?.available ? h("p", { class: "help fw-counted" },
                `Matches: new connections each rule decided since ${new Date(fw.counters.since * 1000).toLocaleString([], { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}.`) : null,
            h("p", { class: "help" }, "Rules are checked from the lowest priority number up; the first enabled rule that matches decides. The default rules (65000 and up) are built into ufw.")),
        fw.foreign.length ? panel("Other ufw rules",
            h("p", {}, `${fw.foreign.length} ufw rule${fw.foreign.length === 1 ? " was" : "s were"} made outside Security. They're checked after the security rules.`),
            h("table", { class: "grid ports-table foreign" }, h("tbody", {}, fw.foreign.map(r => h("tr", {},
                h("td", { class: "mono" }, `ufw ${r.spec}`), h("td", {}, r.route ? h("span", { class: "sub" }, "Routed (forwarding)") : r.fromApp ? h("span", { class: "sub" }, "Uses an application profile as the source") : "")))))) : null,
        panel("Open ports on this server",
            fw.ports.length ? h("table", { class: "grid ports-table" },
                h("thead", {}, h("tr", {}, ["Port", "Protocol", "Program", "Listening on", "Inbound"].map(t => h("th", {}, t)))),
                h("tbody", {}, fw.ports.map(p => h("tr", {},
                    h("td", { class: "mono" }, String(p.port)), h("td", {}, p.proto.toUpperCase()), h("td", {}, p.process || "—"),
                    h("td", { class: "mono" }, p.addresses.join(", ")),
                    h("td", {}, !fw.active ? h("span", { class: "sub" }, "Firewall off") : p.allowed === "anywhere" ? badge("Allowed", "ok")
                        : p.allowed === "some" ? badge("Some sources", "info") : badge("Blocked", "bad"))))))
                : h("p", { class: "empty" }, "No programs accept connections from other machines."),
            h("p", { class: "help" }, "Programs listening on this server's network addresses. Docker publishes container ports around ufw, so its rules don't apply to them.")),
        fw.blocked.length ? panel("Recently blocked",
            h("table", { class: "grid ports-table" },
                h("thead", {}, h("tr", {}, ["When", "From", "To port", "Protocol", "Interface"].map(t => h("th", {}, t)))),
                h("tbody", {}, fw.blocked.slice(0, 20).map(b => h("tr", {}, h("td", {}, whenText(b.at)), h("td", { class: "mono" }, b.from),
                    h("td", { class: "mono" }, b.port || "—"), h("td", {}, (b.proto || "").toUpperCase()), h("td", { class: "mono" }, b.iface))))),
            h("p", { class: "help" }, "From the kernel log, when logging is on.")) : null,
    ];
}

PAGES.firewall = () => firewallPage();
