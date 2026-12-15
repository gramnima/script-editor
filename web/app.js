// Application shell: rail, list pane, detail/side orchestration, shortcuts, and boot.
import { expand_refs } from "/src/core/tags.js";
import { validate_doc } from "/src/core/validate.js";
import { ROOT } from "/src/schema/world.js";
import {
    clear_radar_refreshes, EDGE_TARGETS, EDGE_UNITS, export_world, goto_path, nav, PLAY_SIDE_MQ, read_hash, reload_doc,
    set_mode, set_renderers, set_side_refresh, start_sse, state, toggle_mode, undo_last, VIEWS, WIDE_MQ
} from "/web/core/client.js";
import { $, dialog, h, svg } from "/web/core/dom.js";
import { avatar_of, NO_AVATAR, sub_of, title_of } from "/web/ui/display.js";
import { init_tags_menu } from "/web/ui/tags_menu.js";
import { add_edge, edges_of, tid_of } from "/web/views/edge_view.js";
import { get_view_spec } from "/web/views/registry.js";

function render_rail()
{
    state.errors = validate_doc(state.doc);
    $("#rail").replaceChildren(
        ...VIEWS.map(v => h("button", {
            class: "rail-item",
            "aria-current": String(state.view === v.key),
            onclick: () => nav(v.key),
        }, h("span", { class: "ind" }, svg(v.icon)), v.label)),
        h("span", { class: "spacer" }),
        h("button", { class: "rail-item", title: "驗證結果", onclick: show_errors }, h(
            "span",
            { class: "ind" },
            svg("visibility"),
            state.errors.length ? h("span", { class: "badge" }, state.errors.length) : null
        ), "檢查")
    );
}

function show_errors()
{
    const body = state.errors.length
        ? h("div", { class: "err-list" }, state.errors.map(e => h("button", {
            class: "st",
            onclick: () => { $("#dlg").close(); goto_path(e.path); },
        }, h("code", {}, e.path), h("div", {}, e.msg))))
        : h("p", { class: "muted" }, "沒有錯誤.");
    dialog(`驗證: ${state.errors.length} 個問題`, body, [{ label: "關閉", value: "" }]);
}

function render_list()
{
    const pane = $("#list");
    const spec = get_view_spec(state.view);
    $("#main").classList.toggle("single", spec.single_pane);
    if (spec.list)
    {
        pane.dataset.custom = state.view;
        spec.list(pane);
        return;
    }
    if (pane.dataset.custom)
    {
        delete pane.dataset.custom;
        pane.replaceChildren();
    }
    if (spec.single_pane)
    {
        pane.replaceChildren();
        return;
    }

    const coll = state.view;
    const coll_node = ROOT.fields[coll];
    const target_coll = EDGE_TARGETS[coll];
    const q = state.query.toLowerCase();

    const rows = target_coll
        ? state.doc[target_coll].map(x =>
        {
            const id = tid_of(x);
            const count = edges_of(coll, id).length;
            const fallback = count ? `${count} 條${EDGE_UNITS[coll]}` : `沒有${EDGE_UNITS[coll]}`;
            const desc = target_coll === "regions" && x.description
                ? (state.mode === "reading" ? expand_refs(state.doc, x.description) : x.description)
                : "";
            return {
                id,
                title: target_coll === "chars" ? x.name : x.id,
                sub: target_coll === "regions" ? (desc || fallback) : fallback,
                avatar: target_coll === "chars" ? avatar_of("chars", x) : x.id.slice(0, 2),
                hay: JSON.stringify(x),
            };
        })
        : state.doc[coll].map(x => ({
            id: x.id,
            title: title_of(coll, x),
            sub: sub_of(coll, x),
            avatar: NO_AVATAR.has(coll) ? null : avatar_of(coll, x),
            hay: JSON.stringify(x),
        }));

    const items = rows.filter(r => !q || r.hay.toLowerCase().includes(q) || r.title.toLowerCase().includes(q));
    const what = target_coll ? ROOT.fields[target_coll].label : coll_node.label;
    const fab_label = coll === "routes" ? "新增區域" : `新增${coll_node.label}`;

    let search = pane.querySelector(".search input");
    if (!search)
    {
        search = h("input", {
            placeholder: `搜尋${what}`,
            value: state.query,
            oninput: e => { state.query = e.target.value; render_list(); },
        });
        pane.replaceChildren(
            h("div", { class: "search" }, svg("search"), search, h("kbd", {}, "/")),
            h("div", { class: "items", role: "listbox" }),
            h("button", { class: "fab st", onclick: add_item }, svg("add"), fab_label)
        );
    }
    search.placeholder = `搜尋${what}`;
    pane.querySelector(".fab").lastChild.textContent = fab_label;

    const box = pane.querySelector(".items");
    box.replaceChildren(...(items.length
        ? items.map(x => h(
            "div",
            {
                class: "li st",
                role: "option",
                tabindex: 0,
                "aria-selected": String(x.id === state.sel),
                onclick: () => nav(coll, x.id),
                onkeydown: e => { if (e.key === "Enter") nav(coll, x.id); },
            },
            x.avatar == null ? null : h("span", { class: "avatar" }, x.avatar),
            h("div", { class: "txt" }, h("div", { class: "title-s" }, x.title), h("div", { class: "sub body-s" }, x.sub))
        ))
        : [h("div", { class: "empty" }, q ? "沒有符合的項目" : "還沒有項目")]));
}

async function add_item()
{
    const spec = get_view_spec(state.view);
    if (spec.is_edge && state.view !== "routes")
    {
        return add_edge(state.view);
    }
    return spec.on_add();
}

function side_view()
{
    const spec = get_view_spec(state.view);
    if (spec.list)
    {
        return spec.side?.() ?? null;
    }
    if (!WIDE_MQ.matches)
    {
        return null;
    }
    if (spec.single_pane)
    {
        return null;
    }
    if (spec.graph_side)
    {
        return spec.graph_side();
    }
    const item = state.doc[state.view]?.find(x => x.id === state.sel);
    return item && spec.side ? spec.side(item) : null;
}

function detail_view(side)
{
    const has_side = !!side;
    const spec = get_view_spec(state.view);
    if (spec.list)
    {
        return spec.detail(side);
    }
    if (spec.single_pane)
    {
        return spec.detail();
    }
    const coll = state.view;
    const coll_node = ROOT.fields[coll];
    const empty = msg => [h("div", { class: "empty" }, h("p", { class: "title-m" }, coll_node.label), h("p", {}, coll_node.hint ?? ""), h("p", { class: "body-s" }, msg))];

    if (spec.is_edge)
    {
        const target_coll = EDGE_TARGETS[coll];
        const has_target = state.doc[target_coll].some(x => tid_of(x) === state.sel);
        const out = has_target
            ? spec.detail()
            : empty(`先從左側${has_side ? "或右側圖" : ""}選一個${ROOT.fields[target_coll].label}, 再編輯和他相連的${EDGE_UNITS[coll]}`);
        return has_side ? out : [...out, ...spec.graph_side()];
    }

    const item = state.doc[coll].find(x => x.id === state.sel);
    const custom = spec.detail(item, has_side);
    if (!item)
    {
        return custom ?? empty("從左側選一個項目, 或按 Alt+N 新增");
    }
    if (!has_side && spec.side && !["chars", "mobs"].includes(coll))
    {
        return [...custom, ...spec.side(item)];
    }
    return custom;
}

function mark_errors()
{
    const detail_el = $("#detail");
    for (const e of [...state.errors, ...state.server_errors])
    {
        const segs = e.path.split("/");
        for (let i = segs.length; i > 1; i--)
        {
            const el = detail_el.querySelector(`[data-path="${CSS.escape(segs.slice(0, i).join("/"))}"]`);
            if (el)
            {
                el.classList.add("err");
                const sup = el.querySelector(":scope > .sup");
                if (sup)
                {
                    sup.textContent = e.msg;
                }
                else
                {
                    el.append(h("span", { class: "sup" }, e.msg));
                }
                break;
            }
        }
    }
}

function render_detail(force = false)
{
    const detail_el = $("#detail");
    const side_el = $("#side");
    const active = document.activeElement;
    const in_panes = detail_el.contains(active) || side_el.contains(active);
    if (!force && in_panes && active.matches("input, textarea, select"))
    {
        state.stale = true;
        return;
    }
    state.stale = false;
    const fk = in_panes ? active.dataset.fk : null;
    const sel = fk && "selectionStart" in active ? [active.selectionStart, active.selectionEnd] : null;
    const y = detail_el.scrollTop;
    const ys = side_el.scrollTop;
    set_side_refresh(null);
    clear_radar_refreshes();
    const side = side_view();
    $("#main").classList.toggle("has-side", !!side);
    side_el.replaceChildren(...(side ?? []));
    side_el.setAttribute("aria-label", state.view === "plays" ? "導演紀錄" : "預覽");
    detail_el.replaceChildren(...detail_view(side));
    detail_el.scrollTop = y;
    side_el.scrollTop = ys;
    mark_errors();
    if (fk)
    {
        const el = document.querySelector(`#detail [data-fk="${CSS.escape(fk)}"], #side [data-fk="${CSS.escape(fk)}"]`);
        if (el)
        {
            el.focus();
            if (sel && el.setSelectionRange)
            {
                try
                {
                    el.setSelectionRange(...sel);
                }
                catch
                {
                    // Ignore non-selectable inputs.
                }
            }
        }
    }
}

const MODE_LABELS = { source: "原始碼", reading: "閱讀" };

function render_mode_btn()
{
    for (const btn of document.querySelectorAll("#mode .seg-btn"))
    {
        const key = btn.dataset.mode;
        const active = state.mode === key;
        btn.setAttribute("aria-pressed", String(active));
        btn.replaceChildren(...(active ? [svg("check")] : []), MODE_LABELS[key]);
    }
}

function render(force = false)
{
    render_mode_btn();
    render_rail();
    render_list();
    render_detail(force);
}

set_renderers({ render, render_rail, render_list });

for (const id of ["#detail", "#side"])
{
    $(id).addEventListener("focusout", e =>
    {
        if (state.stale && !$("#detail").contains(e.relatedTarget) && !$("#side").contains(e.relatedTarget))
        {
            setTimeout(() => state.stale && render_detail(), 0);
        }
    });
}

WIDE_MQ.addEventListener("change", () =>
{
    if (state.view === "plays")
    {
        return;
    }
    state.tab = "card";
    render_detail(true);
});

PLAY_SIDE_MQ.addEventListener("change", () =>
{
    if (state.view === "plays")
    {
        render_detail(true);
    }
});

window.addEventListener("hashchange", () =>
{
    read_hash();
    state.tab = "card";
    render(true);
    if (state.edge)
    {
        $(`#detail [data-edge="${CSS.escape(state.edge)}"]`)?.scrollIntoView({ block: "nearest" });
    }
});

for (const btn of document.querySelectorAll("#mode .seg-btn"))
{
    btn.onclick = () => set_mode(btn.dataset.mode);
}
$("#export").onclick = export_world;
$("#undo").append(svg("undo"));
$("#undo").onclick = undo_last;

document.addEventListener("keydown", e =>
{
    const typing = e.target.matches("input, textarea, select");
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "e")
    {
        e.preventDefault();
        toggle_mode();
    }
    else if ((e.key === "/" && !typing) || ((e.ctrlKey || e.metaKey) && e.key === "k"))
    {
        e.preventDefault();
        $("#list .search input")?.focus();
    }
    else if ((e.ctrlKey || e.metaKey) && e.key === "z" && !typing)
    {
        e.preventDefault();
        undo_last();
    }
    else if (e.altKey && e.key.toLowerCase() === "n" && ROOT.fields[state.view])
    {
        e.preventDefault();
        add_item();
    }
    else if (e.key === "Escape" && typing && e.target.closest(".search"))
    {
        e.target.value = "";
        state.query = "";
        render_list();
        e.target.blur();
    }
});

init_tags_menu();
start_sse();
read_hash();
await reload_doc();
render(true);
