/* Network – helpers shared by the Firewall, Status, Usage, Port forwarding and Reverse proxy pages
   (the same ones Settings uses, so the pages look and behave alike). */
"use strict";

const state = S;  // the firewall code uses Settings' name for the page state
const button = (label, action, opts = {}) => h("button", {
    class: `btn ${opts.kind || ""}`, type: "button", onclick: action, disabled: opts.disabled, title: opts.title || null,
}, label);
const slot = label => h("span", { class: "btn slot", "aria-hidden": "true" }, label);
const panel = (title, ...content) => h("div", { class: "panel" }, h("div", { class: "panel-title" }, title), h("div", { class: "panel-body" }, ...content));
const note = (kind, ...content) => banner(kind, kind === "bad" || kind === "warn" ? "warn" : "info", ...content);
function title(name, description, ...right) {
    return pageHead(name, description, ...right);
}
function modal(titleText, content, label, action) {
    const err = h("div", { class: "err", role: "alert" });
    const submit = action ? button(label, save, { kind: "primary" }) : null;
    const overlay = h("div", { class: "overlay" },
        h("div", { class: "modal", role: "dialog", "aria-label": titleText },
            h("div", { class: "modal-head" }, titleText),
            h("div", { class: "modal-body" }, content),
            h("div", { class: "modal-foot" }, err, button(action ? "Cancel" : "Close", () => overlay.remove()), submit)));
    async function save() {
        err.textContent = ""; submit.disabled = true;
        try { await action(); overlay.remove() }
        catch (e) { err.textContent = e.message }
        finally { submit.disabled = false }
    }
    document.body.append(overlay);
    return overlay;
}
/* Times are shown in the server's time zone. */
function serverZone() {
    const zone = S.net?.timezone;
    try { if (zone) { new Intl.DateTimeFormat([], { timeZone: zone }); return zone } } catch (_) { /* unknown to this browser */ }
    return undefined;
}
function zoneDay(date, timeZone) {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
        .formatToParts(date).map(x => [x.type, x.value]));
    return Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day));
}
const whenText = seconds => {
    if (!seconds) return "—";
    const timeZone = serverZone(), date = new Date(seconds * 1000), today = new Date();
    const time = date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", timeZone });
    const days = Math.round((zoneDay(date, timeZone) - zoneDay(today, timeZone)) / 864e5);
    const day = days === 0 ? "Today" : days === 1 ? "Tomorrow" : days === -1 ? "Yesterday"
        : date.toLocaleDateString([], { day: "numeric", month: "short", timeZone });
    return h("span", { title: date.toLocaleString([], { timeZone, dateStyle: "full", timeStyle: "long" }) }, `${day} ${time}`);
};
const fmtBytes = n => {
    if (n === null || n === undefined || Number.isNaN(n)) return "—";
    const units = ["B", "KB", "MB", "GB", "TB", "PB"];
    let i = 0, v = Number(n);
    while (v >= 1000 && i < units.length - 1) { v /= 1000; i++ }
    return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
};
const fmtRate = bytesPerSecond => {
    const bits = bytesPerSecond * 8;
    if (bits < 1000) return `${Math.round(bits)} bit/s`;
    const units = ["kbit/s", "Mbit/s", "Gbit/s"];
    let i = -1, v = bits;
    while (v >= 1000 && i < units.length - 1) { v /= 1000; i++ }
    return `${v >= 100 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
};
/* Runs a change and reloads the page's data; errors become a toast. */
async function doChange(key, call, done, reload) {
    S.busy[key] = true; render();
    try {
        const result = await call();
        if (done) toast(typeof done === "function" ? done(result) : done);
        if (reload) await reload();
    } catch (e) { toast(e.message, true) }
    finally { delete S.busy[key]; render() }
}
