/* Tailscale – UI. Plain DOM; data from Tailscale only ever goes into text nodes. */
"use strict";

/* ---------------- tiny DOM helpers ---------------- */

function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
        if (v === null || v === undefined || v === false) continue;
        if (k === "class") el.className = v;
        else if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
        else if (k === "value") el.value = v;
        else if (k === "checked" || k === "disabled" || k === "readOnly") el[k] = !!v;
        else if (k === "style") el.style.cssText = v;  // CSSOM, which Cockpit's security policy allows; a style attribute is blocked
        else el.setAttribute(k, v === true ? "" : v);
    }
    add(el, kids);
    return el;
}
function add(el, kids) {
    for (const k of kids.flat(Infinity)) {
        if (k === null || k === undefined || k === false) continue;
        el.append(k instanceof Node ? k : document.createTextNode(String(k)));
    }
}

const ICONS = {
    logs: '<path d="M7 3h7l5 5v13H7z"/><path d="M14 3v5h5M10 13h6M10 17h6"/>',
    network: '<path d="M12 3l8 3v6c0 4.5-3.4 8.2-8 9-4.6-.8-8-4.5-8-9V6z"/><path d="M8.5 12.5h7M12 9v7"/>',
    pulse: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
    forward: '<path d="M4 7h11l-3-3M15 7l-3 3"/><path d="M20 17H9l3-3M9 17l3 3"/>',
    proxy: '<rect x="3" y="9" width="5" height="6" rx="1"/><rect x="16" y="4" width="5" height="5" rx="1"/><rect x="16" y="15" width="5" height="5" rx="1"/><path d="M8 12h4M12 6.5v11M12 6.5h4M12 17.5h4"/>',
    tailscale: '<circle cx="6" cy="6" r="1.6"/><circle cx="12" cy="6" r="1.6"/><circle cx="18" cy="6" r="1.6"/><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/><circle cx="12" cy="18" r="1.6"/>',
    logo: '<circle cx="6" cy="6" r="1.6"/><circle cx="12" cy="6" r="1.6"/><circle cx="18" cy="6" r="1.6"/><circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/><circle cx="12" cy="18" r="1.6"/>',
    devices: '<rect x="3" y="4" width="13" height="10" rx="1.5"/><path d="M7 18h5M9.5 14v4"/><rect x="17" y="9" width="4" height="10" rx="1"/>',
    globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.8 5.7 3.8 9s-1.3 6.3-3.8 9c-2.5-2.7-3.8-5.7-3.8-9S9.5 5.7 12 3z"/>',
    exit: '<path d="M14 4h5a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-5"/><path d="M10 8l-4 4 4 4M6 12h11"/>',
    power: '<path d="M12 3v8"/><path d="M6.3 7.3a8 8 0 1 0 11.4 0"/>',
    key: '<circle cx="8" cy="14" r="4"/><path d="M11 11l9-9M16 6l3 3"/>',
    terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9l3 3-3 3M12 15h5"/>',
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    sync: '<path d="M20 12a8 8 0 0 1-14 5.3M4 12a8 8 0 0 1 14-5.3"/><path d="M18 3v4h-4M6 21v-4h4"/>',
    log: '<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h7"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
    folder: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
    folderPlus: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M12 10.5v5M9.5 13h5"/>',
    server: '<rect x="3" y="4" width="18" height="7" rx="1.5"/><rect x="3" y="13" width="18" height="7" rx="1.5"/><path d="M7 7.5h.01M7 16.5h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    play: '<path d="M7 4.5l12 7.5-12 7.5z"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1.5"/>',
    copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    swap: '<path d="M4 9h15M15 5l4 4-4 4M20 15H5M9 11l-4 4 4 4"/>',
    upload: '<path d="M12 15V4M7 9l5-5 5 5"/><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    download: '<path d="M12 4v11M7 10l5 5 5-5"/><path d="M4 15v4a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-4"/>',
    test: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3"/><path d="M7.5 15h9"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7"/>',
    up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
    lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
    warn: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
};
function icon(name) {
    const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("class", "ic");
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = ICONS[name]; // constant strings only
    return s;
}
const btn = (label, onclick, { kind = "", ic, disabled, title } = {}) =>
    h("button", { class: `btn ${kind}`, onclick, disabled, title, type: "button" }, ic && icon(ic), label);
const iconBtn = (ic, title, onclick, kind = "", disabled) =>
    h("button", { class: `btn iconbtn ${kind}`, title, "aria-label": title, onclick, disabled, type: "button" }, icon(ic));
const badge = (text, kind = "", title) => h("span", { class: `badge ${kind}`, title }, text);

function field(label, ...ctl) {
    return [h("label", { class: "lbl" }, label), h("div", { class: "ctl" }, ...ctl)];
}
const helpText = (...t) => h("div", { class: "help" }, ...t);
function textIn(obj, key, attrs = {}) {
    const { onedit, ...rest } = attrs;
    return h("input", { type: "text", value: obj[key] ?? "", oninput: e => { obj[key] = e.target.value; onedit?.(e) }, ...rest });
}
function numIn(obj, key, attrs = {}) {
    return h("input", { type: "number", value: obj[key] ?? "", oninput: e => { obj[key] = e.target.value }, ...attrs });
}
function areaIn(obj, key, attrs = {}) {
    return h("textarea", { rows: 4, value: obj[key] ?? "", spellcheck: "false", oninput: e => { obj[key] = e.target.value }, ...attrs });
}
function checkIn(obj, key, label, onchange, disabled) {
    return h("label", { class: "check" },
        h("input", { type: "checkbox", checked: obj[key], disabled, onchange: e => { obj[key] = e.target.checked; onchange?.() } }), label);
}
function selectIn(obj, key, options, onchange) {
    return h("select", { onchange: e => { obj[key] = e.target.value; onchange?.() } },
        options.map(([v, l]) => h("option", { value: v, selected: String(obj[key]) === String(v) ? "" : null }, l)));
}
function switchIn(checked, onchange, disabled, label) {
    return h("label", { class: "switch", title: label },
        h("input", { type: "checkbox", checked, disabled, "aria-label": label, onchange: e => onchange(e.target.checked) }), h("span"));
}

const toast = (msg, bad = false) => Kit.toast(msg, bad);
/* The kit's styled confirm dialog: resolves true when confirmed. */
const ask = (message, { title = "Are you sure?", label = "OK", danger = false } = {}) => Kit.confirm({ title, message, confirmLabel: label, danger });

/* ---------------- modal ---------------- */

function openModal({ title, size = "", tabs, render, saveLabel = "Save", kind = "primary", onSave, actions, onClose }) {
    let tab = tabs ? tabs[0].id : null;
    const err = h("div", { class: "err", role: "alert" });
    const body = h("div", { class: "modal-body" });
    const tabbar = tabs ? h("div", { class: "tabs", role: "tablist" }) : null;
    const saveBtn = saveLabel ? h("button", { class: `btn ${kind}`, type: "button", onclick: save }, saveLabel) : null;
    const extra = h("span", { class: "row" });
    const esc = e => { if (e.key === "Escape" && !document.querySelector(".overlay.top-" + depth + " ~ .overlay")) close() };
    const depth = document.querySelectorAll(".overlay").length;
    const ov = h("div", { class: `overlay top-${depth}` },
        h("div", { class: `modal ${size}`, role: "dialog", "aria-label": title },
            h("div", { class: "modal-head" }, title, h("span", { class: "spacer" }), iconBtn("close", "Close", () => close())),
            tabbar, body,
            h("div", { class: "modal-foot" }, err, extra, btn(saveLabel ? "Cancel" : "Close", () => close()), saveBtn)));
    let closed = false;
    function close() { if (closed) return; closed = true; ov.remove(); document.removeEventListener("keydown", esc); onClose?.() }
    const ctl = { close, draw, setError: m => { err.textContent = m || "" }, get closed() { return closed }, setTab: id => { tab = id; draw() } };
    function draw() {
        if (closed) return;
        if (tabbar) tabbar.replaceChildren(...tabs.filter(t => !t.hidden?.()).map(t =>
            h("button", { class: t.id === tab ? "on" : "", type: "button", onclick: () => { tab = t.id; draw() } }, t.label)));
        const scroll = body.scrollTop;
        const content = tabs ? tabs.find(t => t.id === tab).render(draw, ctl) : render(draw, ctl);
        body.replaceChildren(...[content].flat(Infinity).filter(x => x !== null && x !== undefined && x !== false));
        body.scrollTop = scroll;
        if (actions) extra.replaceChildren(...actions(ctl));
    }
    async function save() {
        err.textContent = "";
        saveBtn.disabled = true;
        try { await onSave(ctl); close() } catch (e) { err.textContent = e.message; console.error(e) } finally { saveBtn.disabled = false }
    }
    document.body.append(ov);
    document.addEventListener("keydown", esc);
    draw();
    ov.querySelector(".modal-body input:not([readonly]):not([type=checkbox]):not([type=radio]), .modal-body select")?.focus();
    return ctl;
}

function confirmModal(title, message, label, action, extra) {
    openModal({ title, size: "small", saveLabel: label, kind: "danger solid", render: () => [h("p", {}, message), extra || null], onSave: action });
}

/* ---------------- state ---------------- */

const S = {
    page: "status", admin: null, installed: null,
    net: null, usage: null, conns: null, fwd: null, proxy: null, serve: null, checks: null, cfd: null,
    rates: {}, counters: null, showLoopback: false, usageIface: "", usagePeriod: "day",
    fw: null, fwError: "", fwBusy: false, fwDirection: "inbound", fwSearch: "", fwWorking: false,
    status: null, prefs: null, err: {}, busy: {}, q: "",
    show: "online",        // which devices the Devices page lists: online, all or offline
    view: (() => { try { return localStorage.getItem("network:devices-view") === "table" ? "table" : "map" } catch (_) { return "map" } })(),
    sel: null,             // the device whose details show under the map
    rules: undefined,      // the access rules Tailscale gave this server; null when it doesn't report them
    reach: {},             // device id -> "testing" | "yes" | "blocked" | "down" | "error", from Test access
    form: null, // { hostname, routes } while editing
    loginUrl: "",
};

const STATES = {
    Running: ["Connected", "ok"], Stopped: ["Disconnected", "bad"], NeedsLogin: ["Needs login", "warn"],
    NeedsMachineAuth: ["Waiting for approval", "warn"], Starting: ["Starting…", "info"], NoState: ["Not running", "bad"],
};
const stateOf = () => S.status ? (STATES[S.status.state] || [S.status.state, "warn"]) : null;

async function load(...what) {
    if (S.admin !== true) return;  // nothing is read until administrative access is on
    if (!what.length) what = ["status", "prefs"];
    if (S.installed === null || what.includes("status")) S.installed = await TS.installed();
    if (!S.installed) { S.status = S.prefs = null; render(); return }
    if (what.includes("status")) {
        try { S.status = await TS.status(); delete S.err.status } catch (e) { S.err.status = e.message }
    }
    if (what.includes("prefs")) {
        if (S.admin !== true) { S.prefs = null; delete S.err.prefs }
        else try { S.prefs = await TS.prefs(); delete S.err.prefs } catch (e) { S.err.prefs = e.message }
        // The rules are a large answer on a big tailnet, so they are read for the Devices page only.
        if (S.status?.state === "Running" && S.page === "devices") {
            render();  // the devices show at once; what each may reach here fills in when the rules arrive
            await loadRules();
        }
    }
    render();
    schedulePoll();
}

/* The access rules are read when the Devices page is on screen: on first load, and when it is opened later. */
let rulesLoading = false;
async function loadRules() {
    if (rulesLoading || S.admin !== true) return;
    rulesLoading = true;
    try { S.rules = await TS.rules() } catch { S.rules = null } finally { rulesLoading = false }
}

async function act(key, fn, ok) {
    S.busy[key] = true; render();
    try { await fn(); if (ok) toast(ok) } catch (e) { toast(e.message, true) }
    delete S.busy[key];
    await load();
}

let pollTimer = null;
function schedulePoll() {
    clearTimeout(pollTimer);
    if (!S.installed) return;
    const fast = S.status && ["Starting", "NeedsLogin", "NeedsMachineAuth"].includes(S.status.state);
    pollTimer = setTimeout(() => { if (document.hidden) schedulePoll(); else load("status") }, fast ? 3000 : 10000);
}

const NAV = [
    ["", [["status", "Overview", "pulse"], ["usage", "Usage", "chart"]]],
    ["Protect", [["firewall", "Firewall", "shield"]]],
    ["Publish", [["forwarding", "Port forwarding", "forward"], ["proxy", "Reverse proxy", "proxy"], ["cloudflare", "Cloudflare Tunnel", "globe"]]],
    ["Tailscale", [["tailscale", "Connection", "tailscale"], ["devices", "Devices", "devices"], ["tailscale-settings", "Options", "gear"]]],
    ["System", [["logs", "Logs", "logs"], ["settings", "Settings", "gear"]]],
];
const TAILSCALE_PAGES = ["tailscale", "devices", "tailscale-settings"];

/* Without administrative access Network shows nothing about the network: everything is dropped from memory. */
function forgetData() {
    clearTimeout(trafficTimer); trafficTimer = null; trafficRun++;
    clearTimeout(pollTimer);
    Object.assign(S, { status: null, prefs: null, installed: null, net: null, usage: null, conns: null, fwd: null, proxy: null, serve: null,
        serveLoaded: false, checks: null, rates: {}, counters: null, fw: null });
    S.err = {};
}
const lockedView = () => Kit.lockScreen("Network", "shows and changes this server's network, forwarding, proxies and Tailscale, and shows its firewall");
function render() {
    const active = document.activeElement;
    const fk = active?.dataset?.fk, pos = active?.selectionStart;
    const adminChip = S.admin === false
        ? h("span", { class: "chip warn", title: "Turn on administrative access in Cockpit's top bar" }, icon("lock"), "Limited access")
        : S.admin ? h("span", { class: "chip" }, icon("shield"), "Administrator") : null;
    const state = stateOf();
    const counts = { devices: S.status?.peers.length };
    document.getElementById("app").replaceChildren(
        h("header", { class: "topbar" },
            h("div", { class: "brand", title: `Network ${TS.PLUGIN_VERSION}` }, h("span", { class: "logo" }, icon("network")), "Network",
                h("span", { class: "sub" }, `v${TS.PLUGIN_VERSION}`), typeof PluginUpdate === "undefined" || S.admin !== true ? null : PluginUpdate.badge({ name: "Network", repo: "rzv1dk/cockpit-network", installer: "network", version: TS.PLUGIN_VERSION, versionFile: "VERSION" })),
            h("span", { class: "spacer" }),
            state && TAILSCALE_PAGES.includes(S.page) ? h("span", { class: `chip state ${state[1]}` }, h("span", { class: "dot" }), `Tailscale: ${state[0]}`) : null,
            adminChip,
            S.admin === true ? iconBtn("refresh", "Reload", () => { load(); loadPage() }) : null),
        S.admin !== true ? h("div", { class: "main locked-main" }, S.admin === null ? loading() : lockedView()) : h("div", { class: "main" },
            h("nav", { class: "sidebar" }, NAV.map(([sec, items]) => [
                sec ? h("div", { class: "sec" }, sec) : null,
                items.map(([id, label, ic]) => h("a", {
                    class: S.page === id ? "active" : "", href: `#/${id}`,
                    onclick: e => { e.preventDefault(); cockpit.location.go([id]) },
                }, icon(ic), h("span", {}, label), counts[id] !== undefined ? h("span", { class: "count" }, counts[id]) : null)),
            ])),
            h("main", { class: "content" }, (PAGES[S.page] || PAGES.status)())));
    if (fk) {
        const el = document.querySelector(`#app [data-fk="${fk}"]`);
        if (el) { el.focus(); if (pos !== undefined && pos !== null && el.setSelectionRange) el.setSelectionRange(pos, pos) }
    }
}

function pageHead(title, desc, ...right) {
    return h("div", { class: "page-head" }, h("div", {}, h("h1", {}, title), desc ? h("p", {}, desc) : null),
        h("span", { class: "spacer" }), ...right);
}
const loading = () => h("div", { class: "loading" }, "Loading…");
const banner = (kind, ic, ...content) => h("div", { class: `banner ${kind}` }, icon(ic), h("div", { class: "txt" }, ...content));
function errBanner(key) {
    return S.err[key] ? banner("bad", "warn", S.err[key]) : null;
}
const needAdmin = what => banner("warn", "lock", h("b", {}, "Administrative access needed. "),
    `${what} needs administrative access. Click `, h("b", {}, "Limited access"), " in Cockpit's top bar and enter your password.");

function copy(text) {
    const done = () => toast(`Copied ${text}`);
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, () => toast(text));
    else toast(text);
}
const copyBtn = (text, label) => text ? iconBtn("copy", `Copy ${label}`, () => copy(text)) : null;

function ago(iso) {
    const t = Date.parse(iso);
    if (!Number.isFinite(t)) return "";
    const s = Math.max(0, (Date.now() - t) / 1000);
    if (s < 90) return "just now";
    if (s < 5400) return `${Math.round(s / 60)} min ago`;
    if (s < 129600) return `${Math.round(s / 3600)} h ago`;
    return `${Math.round(s / 86400)} days ago`;
}
function bytes(n) {
    const units = ["B", "KiB", "MiB", "GiB", "TiB"];
    let i = 0;
    while (n >= 1024 && i < units.length - 1) { n /= 1024; i++ }
    return `${n.toFixed(i && n < 10 ? 1 : 0)} ${units[i]}`;
}

/* Everything that stops the page working, as banners. Returns [nodes, ready]. */
function gate() {
    if (S.installed === null) return [[loading()], false];
    if (!S.installed) return [[banner("info", "info", h("b", {}, "Tailscale isn't installed on this server. "),
        "Install it with Tailscale's official instructions for Linux, then log in here. ",
        h("a", { href: "https://tailscale.com/download/linux", target: "_blank", rel: "noopener noreferrer" }, "Tailscale for Linux ↗"))], false];
    if (S.err.status && !S.status) return [[errBanner("status"),
        banner("info", "info", "If tailscaled isn't running, start it in Services (tailscaled.service).")], false];
    if (!S.status) return [[loading()], false];
    const out = [errBanner("status")];
    const st = S.status;
    if (st.state === "NeedsLogin") out.push(banner("warn", "key", h("b", {}, "This server isn't logged in to Tailscale. "),
        "Log in to add it to your tailnet.", h("div", { class: "row mt" }, loginButton())));
    if (st.state === "NeedsMachineAuth") out.push(banner("warn", "key", h("b", {}, "Waiting for approval. "),
        "An administrator of your tailnet needs to approve this device in the Tailscale admin console."));
    if (st.state === "Stopped") out.push(banner("bad", "power", h("b", {}, "Tailscale is disconnected. "),
        "Other devices can't reach this server over Tailscale until you connect.", h("div", { class: "row mt" }, connectButton())));
    for (const message of st.health) out.push(banner("warn", "warn", message));
    return [out, true];
}

function connectButton() {
    if (S.admin !== true) return h("span", { class: "muted" }, "Turn on administrative access to connect.");
    return btn(S.busy.up ? "Connecting…" : "Connect", () => act("up", TS.up, "Connected to Tailscale"), { kind: "primary", ic: "power", disabled: S.busy.up });
}
function loginButton() {
    if (S.admin !== true) return h("span", { class: "muted" }, "Turn on administrative access to log in.");
    return btn(S.busy.login ? "Waiting for login…" : "Log in", startLogin, { kind: "primary", ic: "key", disabled: S.busy.login });
}

let loginProcess = null;
function startLogin() {
    S.busy.login = true; S.loginUrl = ""; render();
    const ctl = openModal({
        title: "Log in to Tailscale", size: "small", saveLabel: "",
        render: () => S.loginUrl ? [
            h("p", {}, "Open this link, sign in to your Tailscale account and approve this server. This page updates when it's done."),
            h("p", {}, h("a", { class: "btn primary", href: S.loginUrl, target: "_blank", rel: "noopener noreferrer" }, "Open the Tailscale login page ↗")),
            h("p", { class: "mono muted" }, S.loginUrl),
        ] : [h("p", {}, "Asking Tailscale for a login link…")],
        onClose: () => { loginProcess?.close("cancelled") },
    });
    loginProcess = TS.login(url => { S.loginUrl = url; ctl.draw() });
    loginProcess.then(() => { toast("Logged in to Tailscale"); ctl.close() },
        e => { if (e?.problem !== "cancelled") toast(e?.message || "Login didn't finish.", true) })
        .finally(() => { loginProcess = null; delete S.busy.login; load() });
}

/* ---------------- pages ---------------- */

const PAGES = {};

PAGES.tailscale = () => {
    const [banners, ready] = gate();
    const head = pageHead("Connection", "This server's Tailscale connection and the devices on your tailnet.");
    if (!ready) return [head, banners];
    const st = S.status, me = st.self || {};
    const [label, kind] = stateOf();
    const online = st.peers.filter(p => p.online).length;
    const exit = st.peers.find(p => p.exitNode);
    const go = page => () => cockpit.location.go([page]);
    return [head, banners,
        /* The same status tiles as the Overview page. */
        Kit.tiles([
            { icon: icon("power"), color: kind === "ok" ? "green" : kind === "bad" ? "red" : "amber", label: "Status", value: label, sub: st.tailnet || "", onclick: go("tailscale-settings") },
            { icon: icon("server"), color: "blue", label: "This server", value: me.name || "—", sub: me.ipv4 || "" },
            { icon: icon("devices"), color: "violet", label: "Devices online", value: `${online} of ${st.peers.length}`, sub: "on your tailnet", onclick: go("devices") },
            { icon: icon("exit"), color: "teal", label: "Exit node", value: exit ? exit.name : "None", sub: exit ? exit.ipv4 : "traffic goes out directly", onclick: go("tailscale-settings") }], "Status"),
        h("div", { class: "panel" },
            h("div", { class: "panel-title" }, icon("server"), "This server"),
            h("div", { class: "panel-body" }, h("dl", { class: "facts" },
                fact("Name", me.name), fact("MagicDNS name", me.dns, copyBtn(me.dns, "MagicDNS name")),
                fact("IPv4", me.ipv4, copyBtn(me.ipv4, "IPv4 address")), fact("IPv6", me.ipv6, copyBtn(me.ipv6, "IPv6 address")),
                fact("Tailnet", st.tailnet), fact("MagicDNS", st.magicDNS ? `On (${st.suffix})` : "Off"),
                fact("Tailscale", st.version)))),
    ];
};
function fact(label, value, ...extra) {
    return [h("dt", {}, label), h("dd", {}, value ? h("span", { class: label.includes("IP") || label.includes("DNS name") ? "mono" : "" }, value) : h("span", { class: "muted" }, "—"), ...extra)];
}

/* Asks each device in turn whether this server can reach it, a few at a time. */
async function testAccess(peers) {
    const waiting = peers.filter(p => p.online && p.ipv4 && S.reach[p.id] !== "testing");
    for (const p of waiting) S.reach[p.id] = "testing";
    S.busy.reach = true; render();
    const next = async () => {
        for (let p = waiting.shift(); p; p = waiting.shift()) {
            try { S.reach[p.id] = await TS.reach(p.ipv4) } catch { S.reach[p.id] = "error" }
            render();
        }
    };
    await Promise.all([next(), next(), next(), next()]);
    delete S.busy.reach; render();
}

/* What a device may reach here, from the rules Tailscale gave this server. */
function inboundCell(p) {
    if (S.rules === undefined) return h("span", { class: "muted" }, "Reading…");
    if (!S.rules) return h("span", { class: "muted", title: "This version of Tailscale doesn't report its access rules." }, "Not known");
    const access = TS.inbound(S.rules, S.status.self, p);
    if (access.level === "all") return badge("Everything", "ok", "Every port on this server");
    if (access.level === "ports") return [badge("Some ports", "info"), h("div", { class: "sub mono" }, TS.portList(access.ports))];
    if (access.level === "ping") return badge("Ping only", "");
    return badge("Nothing", "", "No rule lets this device connect to this server");
}

/* Whether this server can reach a device: only a test can tell, as the other device holds those rules. */
function outboundCell(p) {
    const result = S.reach[p.id];
    if (result === "testing") return h("span", { class: "muted" }, "Testing…");
    if (result === "yes") return badge("Yes", "ok", "It answered a ping through its access rules");
    if (result === "blocked") return [badge("No", "bad"), h("div", { class: "sub" }, "Connected, but its access rules or its own firewall drop the ping")];
    if (result === "down") return [badge("No", "bad"), h("div", { class: "sub" }, "No connection to it")];
    if (result === "error") return h("span", { class: "muted" }, "Couldn't test");
    if (!p.online) return h("span", { class: "muted" }, "Offline");
    const likely = S.rules && TS.inbound(S.rules, S.status.self, p).level === "none";
    return [btn("Test", () => testAccess([p]), { disabled: !p.ipv4 }),
        likely ? h("div", { class: "sub", title: "It can't reach this server, so Tailscale lists it because this server can reach it." }, "Likely yes") : null];
}

function exitCell(p) {
    const exitBusy = S.busy.exit;
    return [p.exitNode ? badge("Exit node in use", "info") : null,
        p.exitNodeOption && S.admin === true
            ? (p.exitNode
                ? btn("Stop using", () => act("exit", () => TS.set({ exitNode: "" }), "Exit node turned off"), { disabled: exitBusy })
                : btn("Use as exit node", () => useExitNode(p), { disabled: exitBusy || !p.online || !p.ipv4 }))
            : p.exitNodeOption ? badge("Exit node", "") : null];
}

/* The devices as a map: this server on the left, and each device under the path it is reached by
   (direct, or the relay it comes through). Only this server's own links are drawn; it can't see the others'. */
function deviceGroups(rows) {
    const groups = new Map();
    const add = (key, label, kind, p) => { if (!groups.has(key)) groups.set(key, { key, label, kind, peers: [] }); groups.get(key).peers.push(p) };
    for (const p of rows) {
        if (!p.online) add("z-offline", "Offline", "offline", p);
        else if (p.direct) add("a-direct", "Direct", "direct", p);
        else if (p.relay) add(`m-${p.relay}`, `Relay ${p.relay}`, "relay", p);
        else add("y-idle", "No path yet", "idle", p);
    }
    return [...groups.values()].sort((a, b) => a.key.localeCompare(b.key));
}
function reachDot(p) {
    const result = S.reach[p.id];
    const [kind, says] = !p.online ? ["off", "Offline"] : result === "yes" ? ["ok", "This server can reach it"]
        : result === "blocked" || result === "down" ? ["bad", "This server can't reach it"] : result === "testing" ? ["busy", "Testing"] : ["none", "Not tested"];
    return h("span", { class: `tsmap-dot ${kind}`, title: says, role: "img", "aria-label": says });
}
function devicesMap(rows) {
    const me = S.status.self || {};
    const chosen = rows.find(p => p.id === S.sel);
    return [h("div", { class: "tsmap" },
            h("div", { class: "tsmap-self" }, h("div", { class: "name" }, "This server"), h("div", { class: "sub mono" }, me.ipv4 || me.name || "")),
            h("div", { class: "tsmap-branches" }, deviceGroups(rows).map(g => h("div", { class: `tsmap-branch ${g.kind}` },
                g.kind !== "offline" && g.peers.some(p => p.rx || p.tx) ? h("span", { class: "tsmap-pulse", "aria-hidden": "true" }) : null,
                h("div", { class: "tsmap-via" }, h("span", { class: "tsmap-pill" }, g.label, h("span", { class: "count" }, String(g.peers.length)))),
                h("div", { class: "tsmap-group" }, g.peers.map(p => h("button", { class: `tsmap-dev ${p.id === S.sel ? "on" : ""}`, type: "button",
                    "data-fk": `dev-${p.id}`, "aria-pressed": String(p.id === S.sel), title: p.dns || p.name,
                    onclick: () => { S.sel = p.id === S.sel ? null : p.id; render() } },
                    h("span", { class: "name" }, p.name, p.exitNode ? " (exit node)" : ""), h("span", { class: "sub mono" }, p.ipv4 || p.ipv6 || ""), reachDot(p)))))))),
        h("div", { class: "tsmap-legend sub" },
            h("span", {}, h("span", { class: "tsmap-dot ok" }), "this server can reach it"), h("span", {}, h("span", { class: "tsmap-dot bad" }), "it can't"),
            h("span", {}, h("span", { class: "tsmap-dot none" }), "not tested"), h("span", {}, h("span", { class: "tsmap-key solid" }), "direct"),
            h("span", {}, h("span", { class: "tsmap-key dashed" }), "relayed")),
        chosen ? h("div", { class: "tsmap-detail" },
            h("div", { class: "tsmap-detail-head" }, h("span", { class: "name" }, chosen.name), chosen.online ? badge("Online", "ok") : badge("Offline", ""),
                h("span", { class: "spacer" }), exitCell(chosen)),
            h("dl", { class: "facts" },
                fact("DNS name", chosen.dns),
                fact("System", [chosen.os, ...chosen.tags].filter(Boolean).join(" · ")),
                fact("IPv4", chosen.ipv4, copyBtn(chosen.ipv4, `${chosen.name}'s address`)),
                fact("IPv6", chosen.ipv6),
                h("dt", {}, "Connection"), h("dd", {}, !chosen.online ? (chosen.lastSeen ? `Last seen ${ago(chosen.lastSeen)}` : "Offline")
                    : `${chosen.direct ? "Direct" : chosen.relay ? `Relayed (${chosen.relay})` : "No path yet"}${chosen.rx || chosen.tx ? `, ↓ ${bytes(chosen.rx)} · ↑ ${bytes(chosen.tx)}` : ""}`),
                h("dt", {}, "Can reach this server"), h("dd", { class: "tsmap-cell" }, inboundCell(chosen)),
                h("dt", {}, "This server can reach"), h("dd", { class: "tsmap-cell" }, outboundCell(chosen))))
            : h("p", { class: "help" }, "Choose a device to see its addresses, what it may reach here and whether this server can reach it.")];
}

PAGES.devices = () => {
    const [banners, ready] = gate();
    const head = pageHead("Devices", "The devices on your tailnet this server can see, what each may reach here, and whether this server can reach them.");
    if (!ready) return [head, banners];
    const q = S.q.trim().toLowerCase();
    const all = S.status.peers;
    const counts = { online: all.filter(p => p.online).length, all: all.length, offline: all.filter(p => !p.online).length };
    const rows = all.filter(p => (S.show === "all" || (S.show === "online") === p.online)
        && (!q || [p.name, p.dns, p.ipv4, p.ipv6, p.os].some(v => v.toLowerCase().includes(q))));
    const live = all.filter(p => p.online);
    const tested = live.filter(p => ["yes", "blocked", "down"].includes(S.reach[p.id]));
    const failed = tested.filter(p => S.reach[p.id] !== "yes").length;
    const setView = view => () => { S.view = view; try { localStorage.setItem("network:devices-view", view) } catch (_) { } render() };
    return [head, banners,
        Kit.tiles([
            { icon: icon("devices"), color: "violet", label: "Online", value: `${counts.online} of ${counts.all}`, sub: "on your tailnet" },
            { icon: icon("pulse"), color: "green", label: "Direct", value: String(live.filter(p => p.direct).length), sub: "straight to the device" },
            { icon: icon("network"), color: "amber", label: "Relayed", value: String(live.filter(p => !p.direct && p.relay).length), sub: "through a Tailscale relay" },
            { icon: icon("shield"), color: failed ? "red" : tested.length ? "green" : "slate", label: "Can't be reached", value: tested.length ? String(failed) : "Not tested",
              sub: tested.length ? `of ${tested.length} tested from this server` : "press Test access" }], "Devices"),
        h("div", { class: "panel" },
            h("div", { class: "panel-title" }, icon("devices"), `${rows.length} of ${S.status.peers.length} devices`, h("span", { class: "spacer" }),
                h("div", { class: "seg", role: "group", "aria-label": "How to show the devices" },
                    h("button", { class: `btn ${S.view === "map" ? "on" : ""}`, type: "button", "aria-pressed": String(S.view === "map"), onclick: setView("map") }, "Map"),
                    h("button", { class: `btn ${S.view === "table" ? "on" : ""}`, type: "button", "aria-pressed": String(S.view === "table"), onclick: setView("table") }, "Table")),
                btn(S.busy.reach ? "Testing…" : "Test access", () => testAccess(rows), { disabled: S.busy.reach || !rows.some(p => p.online),
                    title: "Check whether this server can reach each device listed" }),
                h("select", { class: "range-select", "aria-label": "Which devices to list", "data-fk": "show", onchange: e => { S.show = e.target.value; render() } },
                    [["online", "Online"], ["all", "All devices"], ["offline", "Offline"]].map(([value, label]) =>
                        h("option", { value, selected: S.show === value ? "" : null }, `${label} (${counts[value]})`))),
                h("div", { class: "search" }, icon("search"), h("input", { type: "search", placeholder: "Filter devices", value: S.q,
                    "data-fk": "q", oninput: e => { S.q = e.target.value; render() } }))),
            S.view === "table" && rows.length ? h("table", { class: "grid" },
                h("thead", {}, h("tr", {}, ["Device", "Address", "Status", "Connection", "Can reach this server", "This server can reach", ""].map(t => h("th", {}, t)))),
                h("tbody", {}, rows.map(p => h("tr", {},
                    h("td", {}, h("div", { class: "name" }, p.name), p.dns ? h("div", { class: "sub mono" }, p.dns) : null,
                        p.os || p.tags.length ? h("div", { class: "sub" }, [p.os, ...p.tags].filter(Boolean).join(" · ")) : null),
                    h("td", {}, h("div", { class: "mono" }, p.ipv4 || "—", copyBtn(p.ipv4, `${p.name}'s address`)),
                        p.ipv6 ? h("div", { class: "sub mono" }, p.ipv6) : null),
                    h("td", {}, p.online ? badge("Online", "ok") : badge("Offline", ""),
                        !p.online && p.lastSeen ? h("div", { class: "sub" }, `Last seen ${ago(p.lastSeen)}`) : null),
                    h("td", {}, !p.online ? "—" : p.direct ? "Direct" : p.relay ? `Relayed (${p.relay})` : "—",
                        p.online && (p.rx || p.tx) ? h("div", { class: "sub" }, `↓ ${bytes(p.rx)} · ↑ ${bytes(p.tx)}`) : null),
                    h("td", {}, inboundCell(p)),
                    h("td", {}, outboundCell(p)),
                    h("td", { class: "act" }, exitCell(p)))))) : null,
            S.view === "map" && rows.length ? devicesMap(rows) : null,
            rows.length ? null : h("div", { class: "empty" }, q ? "No devices match."
                : !all.length ? "No other devices on this tailnet yet." : S.show === "online" ? "No other device is online now. Choose All devices to see the rest." : "No devices to list."),
            h("p", { class: "help" }, "Can reach this server comes from the access rules your tailnet gave this server: everything, the ports listed, or nothing. ",
                "Tailscale doesn't tell a device what the others allow, so This server can reach is found by testing: a ping that passes through the other device's rules. ",
                "A device that doesn't answer pings (some Windows firewalls) shows No even when a port is open to you. ",
                "Tailscale only lists a device at all when a rule gives one of you access to the other.")),
    ];
};

function useExitNode(peer) {
    confirmModal("Use exit node", `Send this server's internet traffic through ${peer.name} (${peer.ipv4})? Connections that are open now may drop for a moment. Turn on "Allow local network access" in Settings to keep reaching your local network.`,
        "Use exit node", () => act("exit", () => TS.set({ exitNode: peer.ipv4 }), `Using ${peer.name} as the exit node`));
}

PAGES["tailscale-settings"] = () => {
    const [banners, ready] = gate();
    const head = pageHead("Options", "Connect this server to Tailscale and choose how it uses your tailnet.");
    if (!ready) return [head, banners, aboutPanel()];
    const st = S.status;
    const [label, kind] = stateOf();
    const admin = S.admin === true;
    const connection = h("div", { class: "panel" },
        h("div", { class: "panel-title" }, icon("power"), "Connection", h("span", { class: "spacer" }), badge(label, kind)),
        h("div", { class: "panel-body" },
            !admin ? needAdmin("Changing the connection") : h("div", { class: "row" },
                st.state === "Running" ? btn(S.busy.down ? "Disconnecting…" : "Disconnect", () => confirmModal("Disconnect from Tailscale",
                    "Disconnect this server? Devices that reach it over Tailscale, including this Cockpit session if you're using a Tailscale address, lose their connection.",
                    "Disconnect", () => act("down", TS.down, "Disconnected from Tailscale")), { ic: "power", disabled: S.busy.down }) : null,
                st.state === "Stopped" ? connectButton() : null,
                ["NeedsLogin", "NoState"].includes(st.state) ? loginButton() : null,
                !["NeedsLogin", "NoState"].includes(st.state) ? btn(S.busy.logout ? "Logging out…" : "Log out", () => confirmModal("Log out of Tailscale",
                    "Log this server out of your tailnet? It disconnects now, and you need to log in again, and possibly approve it again, to reconnect.",
                    "Log out", () => act("logout", TS.logout, "Logged out of Tailscale")), { kind: "danger", ic: "key", disabled: S.busy.logout }) : null),
            h("p", { class: "help" }, "If you reach Cockpit through a Tailscale address, disconnecting or logging out ends this session.")));
    if (!admin) return [head, banners, connection, authKeyPanel(), h("div", { class: "panel" }, h("div", { class: "panel-title" }, icon("gear"), "Options"),
        h("div", { class: "panel-body" }, needAdmin("Reading and changing Tailscale's options"))), aboutPanel()];
    if (!S.prefs) return [head, banners, connection, authKeyPanel(), errBanner("prefs") || loading(), aboutPanel()];
    const p = S.prefs;
    const toggle = (key, title, help) => h("div", { class: "opt" },
        h("div", {}, h("div", { class: "name" }, title), h("div", { class: "sub" }, help)),
        switchIn(p[key], value => act(`set-${key}`, () => TS.set({ [key]: value }), `${title}: ${value ? "on" : "off"}`), S.busy[`set-${key}`], title));
    const exits = st.peers.filter(peer => peer.exitNodeOption && peer.ipv4);
    const current = st.peers.find(peer => peer.exitNode);
    const form = S.form || (S.form = { hostname: p.hostname, routes: p.advertiseRoutes.join(", ") });
    return [head, banners, connection, authKeyPanel(),
        h("div", { class: "panel" },
            h("div", { class: "panel-title" }, icon("gear"), "Options"),
            h("div", { class: "panel-body opts" },
                toggle("acceptRoutes", "Use routes from other devices", "Reach networks that other devices on your tailnet share (subnet routes)."),
                toggle("acceptDNS", "Use Tailscale DNS", "Resolve MagicDNS names and use your tailnet's DNS settings on this server."),
                toggle("ssh", "Tailscale SSH", "Let your tailnet's SSH rules allow SSH into this server over Tailscale."),
                toggle("advertiseExitNode", "Offer this server as an exit node", "Other devices may send their internet traffic through this server once your tailnet approves it."),
                toggle("shieldsUp", "Block incoming connections", "Shields up: devices on your tailnet can't connect to this server."))),
        h("div", { class: "panel" },
            h("div", { class: "panel-title" }, icon("exit"), "Exit node"),
            h("div", { class: "panel-body form" },
                ...field("Send internet traffic through",
                    h("select", { disabled: S.busy.exit, onchange: e => act("exit", () => TS.set({ exitNode: e.target.value }),
                        e.target.value ? "Exit node changed" : "Exit node turned off") },
                        h("option", { value: "", selected: !current ? "" : null }, "No exit node (go out directly)"),
                        exits.map(peer => h("option", { value: peer.ipv4, selected: current?.id === peer.id ? "" : null },
                            `${peer.name} (${peer.ipv4})${peer.online ? "" : " · offline"}`))),
                    exits.length ? null : helpText("No device on your tailnet offers itself as an exit node yet.")),
                ...field("", h("div", { class: "opt flat" },
                    h("div", {}, h("div", { class: "name" }, "Allow local network access"),
                        h("div", { class: "sub" }, "Keep reaching devices on this server's own network while using an exit node.")),
                    switchIn(p.allowLan, value => act("set-allowLan", () => TS.set({ allowLan: value }), `Local network access: ${value ? "on" : "off"}`),
                        S.busy["set-allowLan"], "Allow local network access"))))),
        h("div", { class: "panel" },
            h("div", { class: "panel-title" }, icon("globe"), "Name and shared networks"),
            h("div", { class: "panel-body form" },
                ...field("Device name", textIn(form, "hostname", { placeholder: st.self?.name || "", "data-fk": "hostname" }),
                    helpText("The name other devices see. Leave it empty to use this server's host name.")),
                ...field("Share these networks", areaIn(form, "routes", { rows: 2, placeholder: "192.0.2.0/24", "data-fk": "routes" }),
                    helpText("Subnet routes: local networks that devices on your tailnet may reach through this server, separated by commas. Your tailnet must approve them.")),
                ...field("", h("div", { class: "row" },
                    btn(S.busy.names ? "Saving…" : "Save", saveNames, { kind: "primary", disabled: S.busy.names }),
                    btn("Undo changes", () => { S.form = null; render() }, { disabled: S.busy.names }))))),
        aboutPanel()];
};

async function saveNames() {
    const change = {};
    try {
        if (S.form.hostname.trim() !== S.prefs.hostname) change.hostname = TS.hostname(S.form.hostname);
        const routes = TS.routeList(S.form.routes);
        if (routes.join(",") !== S.prefs.advertiseRoutes.join(",")) change.advertiseRoutes = routes.join(",");
    } catch (e) { return toast(e.message, true) }
    if (!Object.keys(change).length) return toast("Nothing to change.");
    await act("names", () => TS.set(change), "Saved");
    S.form = null;
    render();
}

/* When this server's Tailscale login ends: a date, "never" (key expiry turned off), or nothing before login. */
function keyExpiryText(st) {
    if (!st?.self || ["NeedsLogin", "NoState"].includes(st.state)) return "";
    const at = st.self.keyExpiry ? new Date(st.self.keyExpiry) : null;
    if (!at || isNaN(at)) return "Never (key expiry is off)";
    const days = Math.round((at - Date.now()) / 86400000);
    const when = at.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
    return days < 0 ? `Expired on ${when}` : `${when} (in ${days} day${days === 1 ? "" : "s"})`;
}

const authKeyInputs = {};
/* Log in, or log in again before the key expires or to move to another tailnet, with an auth key from the admin console. */
function authKeyPanel() {
    const st = S.status;
    const expiry = keyExpiryText(st);
    const soon = st?.self?.keyExpiry && (new Date(st.self.keyExpiry) - Date.now()) < 14 * 86400000;
    // Kept between redraws (the status refreshes every few seconds), so a half-typed key isn't lost.
    const key = authKeyInputs.key || (authKeyInputs.key = h("input", { type: "password", class: "mono", autocomplete: "off", spellcheck: "false",
        placeholder: "tskey-auth-…", "aria-label": "Auth key", "data-fk": "authkey", style: "width: 100%" }));
    const name = authKeyInputs.name || (authKeyInputs.name = h("input", { type: "text", autocomplete: "off", "aria-label": "Device name for the key", "data-fk": "authname" }));
    name.placeholder = st?.self?.name || "";
    const submit = async () => {
        const value = key.value.trim();
        if (!/^tskey-/.test(value)) return toast("Paste an auth key that starts with tskey-.", true);
        const loggedIn = st && !["NeedsLogin", "NoState"].includes(st.state);
        if (loggedIn && !await ask("Log this server in again with the key? If the key belongs to another tailnet, the server moves to it. If you reach Cockpit over Tailscale, this session may drop for a moment.")) return;
        S.busy.authKey = true; render();
        try {
            await NET.tailscaleKey({ key: value, hostname: name.value.trim() });
            key.value = ""; name.value = "";
            toast("Logged in to Tailscale with the key.");
            await load();
        } catch (e) { toast(e.message, true) }
        finally { S.busy.authKey = false; render() }
    };
    return h("div", { class: "panel" },
        h("div", { class: "panel-title" }, icon("key"), "Auth key", h("span", { class: "spacer" }),
            expiry ? badge(expiry.startsWith("Expired") ? "Expired" : soon ? "Expires soon" : "Logged in", expiry.startsWith("Expired") || soon ? "bad" : "ok") : null),
        h("div", { class: "panel-body form" },
            ...field("Login expires", h("span", {}, expiry || "Not logged in"),
                helpText("Tailscale logins expire (180 days by default). Before then, log in again with a new key, or turn off key expiry for this device in the admin console.")),
            S.admin !== true ? needAdmin("Logging in with a key") : [
                ...field("Auth key", key, helpText(h("span", {}, "Make one in the Tailscale admin console under Settings → Keys → Generate auth key. ",
                    h("a", { href: "https://login.tailscale.com/admin/settings/keys", target: "_blank", rel: "noopener noreferrer" }, "Open Keys ↗"),
                    " The key is used once and not stored."))),
                ...field("Device name", name, helpText("Optional: the name other devices see.")),
                ...field("", h("div", { class: "row" }, btn(S.busy.authKey ? "Logging in…" : st && !["NeedsLogin", "NoState"].includes(st.state) ? "Log in again with key" : "Log in with key",
                    () => void submit(), { kind: "primary", ic: "key", disabled: S.busy.authKey })))]));
}

function aboutPanel() {
    return h("div", { class: "panel" },
        h("div", { class: "panel-title" }, icon("info"), "About"),
        h("div", { class: "panel-body" }, h("dl", { class: "facts" },
            fact("This page", `Network ${TS.PLUGIN_VERSION}`),
            fact("Tailscale", S.status?.version || (S.installed === false ? "Not installed" : "")),
            fact("This device", S.status?.self ? `${S.status.self.name}${S.status.self.ipv4 ? ` · ${S.status.self.ipv4}` : ""}` : ""),
            fact("Tailnet", S.status?.tailnet || ""),
            fact("Login expires", keyExpiryText(S.status) || "")),
            h("p", { class: "help" }, "Network is installed, updated and removed in ",
                h("a", { href: "#", onclick: e => { e.preventDefault(); cockpit.jump("/cockpit-updates/plugins") } }, "Updates → Plugins"),
                ". Tailscale itself comes from Tailscale's package repository and is updated with the server's packages (",
                h("a", { href: "#", onclick: e => { e.preventDefault(); cockpit.jump("/cockpit-updates/updates") } }, "Updates → Package Updates"),
                ").")));
}

/* ---------------- start ---------------- */

function applyTheme() {
    let style = "auto";
    try { style = localStorage.getItem("shell:style") || "auto" } catch (_) { }
    const dark = style === "dark" || (style === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.classList.toggle("dark", dark);
}

/* Each page loads its own data when opened. */
function loadPage() {
    if (S.admin !== true) return;
    if (!S.net) void loadNet();
    if (S.page === "status") { void loadNet(); if (!S.fw) void loadFirewall(); if (!S.fwd) void loadForwarding(); if (!S.proxy) void loadProxy() }
    if (!trafficTimer) void sampleTraffic();  // keeps running on every page, so the Overview graph has history
    if (S.page === "devices" && S.status?.state === "Running") void loadRules().then(render);
    if (S.page === "usage") void loadUsage();
    if (S.page === "firewall" && S.admin === true) void loadFirewall();
    if (S.page === "forwarding") void loadForwarding();
    if (S.page === "proxy") void loadProxy();
    if (S.page === "cloudflare") void loadCloudflare();
    if (S.page === "logs") void loadLogs();
    if (S.page === "settings") void loadAbout();
}
function route() {
    const p = cockpit.location.path[0];
    S.page = PAGES[p] ? p : { overview: "tailscale", settings: "tailscale-settings" }[p] || "status";
    render();
    loadPage();
}

function watchSuperuser() {
    try {
        const proxy = cockpit.dbus(null, { bus: "internal" }).proxy("cockpit.Superuser", "/superuser");
        const update = () => {
            const was = S.admin;
            S.admin = proxy.Current === "init" ? null : proxy.Current !== "none";
            if (was !== S.admin) {
                if (S.admin !== true) forgetData();
                render(); load(); loadPage();
            }
        };
        proxy.wait(update);
        proxy.addEventListener("changed", update);
    } catch (e) {
        console.warn("superuser state unavailable", e);
        S.admin = false;
        render();
    }
}

document.addEventListener("DOMContentLoaded", () => {
    applyTheme();
    window.addEventListener("storage", applyTheme);
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
    cockpit.addEventListener("locationchanged", route);
    document.addEventListener("visibilitychange", () => { if (!document.hidden) load("status") });
    route();
    watchSuperuser();
});
