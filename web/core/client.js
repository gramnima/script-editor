// Client-side state, hash routing, API/SSE sync, and debounced saves.
import { apply_op } from "/src/core/ops.js";
import { ROOT } from "/src/schema/world.js";
import { $, h, snack } from "/web/core/dom.js";

export const VIEWS = [
    ...Object.entries(ROOT.fields)
        .filter(([, node]) => !node.group)
        .map(([key, node]) => ({ key, label: node.label, icon: node.icon })),
    { key: "plays", label: "劇本", icon: "menu_book" },
    { key: "settings", label: "設定", icon: "tune" },
];

export const WIDE_MQ = matchMedia("(min-width: 1400px)");
export const PLAY_SIDE_MQ = matchMedia("(min-width: 1200px)");

export const state = {
    doc: null,
    rev: null,
    view: "chars",
    sel: null,
    edge: null,
    trip: { from: null, to: null },
    query: "",
    tab: "card",
    mode: localStorage.getItem("cast.editor.mode") === "reading" ? "reading" : "source",
    ctx: "",
    scene: "",
    stale: false,
    errors: [],
    server_errors: [],
};

const pending = new Map();
let render_cb = null;
let render_rail_cb = null;
let render_list_cb = null;
let side_refresh_cb = null;
const radar_refresh_cbs = new Set();

export function set_renderers({ render, render_rail, render_list })
{
    render_cb = render;
    render_rail_cb = render_rail;
    render_list_cb = render_list;
}

export function render_app(force = false)
{
    render_cb?.(force);
}

export function set_side_refresh(fn)
{
    side_refresh_cb = fn;
}

export function refresh_side()
{
    side_refresh_cb?.();
}

export function clear_radar_refreshes()
{
    radar_refresh_cbs.clear();
}

export function add_radar_refresh(fn)
{
    radar_refresh_cbs.add(fn);
}

export function refresh_radar()
{
    for (const fn of radar_refresh_cbs)
    {
        fn();
    }
}

function apply_pending_edits()
{
    for (const [path, p] of pending)
    {
        try
        {
            apply_op(state.doc, { op: "set", path, value: p.value });
        }
        catch
        {
            pending.delete(path);
        }
    }
}

export async function send_op(op)
{
    const res = await fetch("/api/op", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(op),
    });
    const json = await res.json();
    if (!res.ok)
    {
        state.server_errors = json.errors ?? [];
        snack([json.error, ...(json.errors ?? []).slice(0, 4).map(e => `${e.path}: ${e.msg}`)].join("\n"));
        await reload_doc();
        return null;
    }
    state.server_errors = [];
    state.rev = json.rev;
    return json;
}

export async function reload_doc()
{
    const json = await (await fetch("/api/doc")).json();
    state.doc = json.doc;
    state.rev = json.rev;
    $("#file").textContent = json.file;
    apply_pending_edits();
}

export function save_field(path, value, delay = 400)
{
    try
    {
        apply_op(state.doc, { op: "set", path, value });
    }
    catch
    {
        // Local validation handles error markers on render.
    }
    const prev = pending.get(path);
    if (prev)
    {
        clearTimeout(prev.timer);
    }
    const flush = () =>
    {
        pending.delete(path);
        send_op({ op: "set", path, value });
    };
    if (delay === 0)
    {
        flush();
    }
    else
    {
        pending.set(path, { value, timer: setTimeout(flush, delay) });
    }
    render_list_cb?.();
    render_rail_cb?.();
    refresh_side();
    refresh_radar();
}

export async function run_structural(op)
{
    const res = await send_op(op);
    if (res)
    {
        await reload_doc();
    }
    return res;
}

export async function undo_last()
{
    const res = await fetch("/api/undo", { method: "POST" });
    const json = await res.json();
    if (!res.ok)
    {
        return snack(json.error);
    }
    await reload_doc();
    render_app(true);
    snack(`已復原 (剩 ${json.left} 步)`);
}

export async function export_world()
{
    const res = await fetch("/api/export");
    if (!res.ok)
    {
        const json = await res.json().catch(() => ({ error: "匯出失敗" }));
        return snack([json.error, ...(json.errors ?? []).slice(0, 4).map(e => `${e.path}: ${e.msg}`)].join("\n"));
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const link = h("a", { href: url, download: "world_data.js" });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    snack("已匯出 world_data.js");
}

export const EDGE_TARGETS = { rels: "chars", routes: "regions" };
export const EDGE_UNITS = { rels: "關係", routes: "路線" };

export function nav(view, sel = null)
{
    const to = sel ? `${view}/${sel}` : view;
    if (decodeURIComponent(location.hash.slice(1)) === to)
    {
        render_app(true);
    }
    else
    {
        location.hash = to;
    }
}

export function nav_edge(coll, edge, target = state.view === coll ? state.sel : null)
{
    const sel = target === edge.from || target === edge.to ? target : edge.from;
    nav(coll, `${sel}/${edge.id}`);
}

export function goto_path(path)
{
    const [coll, id] = path.split("/");
    const grp = ROOT.fields[coll]?.group;
    const edge = EDGE_TARGETS[coll] && state.doc[coll].find(x => x.id === id);
    if (edge)
    {
        nav_edge(coll, edge, null);
    }
    else if (grp === "routes")
    {
        nav("routes", id);
    }
    else if (grp)
    {
        nav(grp);
    }
    else
    {
        nav(coll, id);
    }
}

export function read_hash()
{
    const [view, ...rest] = decodeURIComponent(location.hash.slice(1)).split("/");
    state.view = VIEWS.some(x => x.key === view) ? view : "chars";
    state.sel = rest[0] || null;
    state.edge = rest[1] || null;
}

export function set_mode(mode)
{
    const next = mode === "reading" ? "reading" : "source";
    if (state.mode === next)
    {
        return;
    }
    state.mode = next;
    localStorage.setItem("cast.editor.mode", state.mode);
    render_app(true);
}

export function toggle_mode()
{
    set_mode(state.mode === "reading" ? "source" : "reading");
}

export function start_sse()
{
    const es = new EventSource("/api/events");
    es.onopen = () => $("#sync").classList.add("on");
    es.onerror = () => $("#sync").classList.remove("on");
    es.onmessage = e =>
    {
        const { doc, rev } = JSON.parse(e.data);
        if (rev === state.rev)
        {
            return;
        }
        state.doc = doc;
        state.rev = rev;
        apply_pending_edits();
        render_app();
    };
}
