// Directed map graph, shortest path panel, and region management.
import { shortest_path, travel_cost } from "/src/core/graph.js";
import { ids_of } from "/src/core/path.js";
import { refs_to } from "/src/core/refs.js";
import { tag_of } from "/src/core/tags.js";
import { ROOT } from "/src/schema/world.js";
import { nav, nav_edge, render_app, run_structural, set_side_refresh, state } from "/web/core/client.js";
import { ask_text, dialog, h, icon_btn } from "/web/core/dom.js";
import { char_name, title_of } from "/web/ui/display.js";
import { render_field } from "/web/ui/fields.js";
import { graph_card, load_pos } from "/web/ui/graph.js";
import { render_edge_detail } from "/web/views/edge_view.js";
import { side_card } from "/web/views/list_view.js";

function current_trip()
{
    const from = state.trip.from ?? (ids_of(state.doc, "regions").includes(state.sel) ? state.sel : null);
    return { from, to: state.trip.to };
}

function trip_path()
{
    const { from, to } = current_trip();
    return from && to && from !== to ? shortest_path(state.doc, from, to) : null;
}

async function rename_region(region_id)
{
    const to = await ask_text("區域改名", "新名稱 (角色所在區域與路線會一起更新)", region_id);
    if (!to || to === region_id || !await run_structural({ op: "mv", path: `regions/${region_id}`, to }))
    {
        return;
    }
    const pos = load_pos("cast.mapgraph.pos");
    if (pos[region_id])
    {
        pos[to] = pos[region_id];
        delete pos[region_id];
        localStorage.setItem("cast.mapgraph.pos", JSON.stringify(pos));
    }
    state.trip = Object.fromEntries(Object.entries(state.trip).map(([k, v]) => [k, v === region_id ? to : v]));
    if (state.view === "routes" && state.sel === region_id)
    {
        nav("routes", state.edge ? `${to}/${state.edge}` : to);
    }
    else
    {
        render_app(true);
    }
}

export async function add_region()
{
    const name = await ask_text("新增區域", "名稱");
    if (name && await run_structural({ op: "add", path: "regions", value: { id: name } }))
    {
        nav("routes", name);
    }
}

async function delete_region(region_id)
{
    const used = refs_to(state.doc, "regions", region_id);
    const chars = used.filter(u => u.coll === "chars" && u.kind === "ref");
    const routes_count = used.filter(u => u.coll === "routes").length;
    const texts_count = used.filter(u => u.kind === "text").length;
    const parts = [
        `刪除 "${region_id}"`,
        routes_count ? `和它的 ${routes_count} 條路線` : "",
        chars.length ? `, 清空 ${chars.map(u => char_name(u.item)).join(", ")} 的所在區域` : "",
        "?",
        texts_count ? ` 文字裡 ${texts_count} 處 ${tag_of("regions", region_id)} 會換成純文字.` : "",
        " 可用右上角復原.",
    ];
    const ans = await dialog("刪除區域", h("p", {}, parts.join("")), [{ label: "取消", value: "" }, { label: "刪除", value: "ok", cls: "filled" }]);
    if (ans !== "ok")
    {
        return;
    }
    if (await run_structural({ op: "rm", path: `regions/${region_id}`, cascade: true }))
    {
        if (state.trip.from === region_id)
        {
            state.trip.from = null;
        }
        if (state.trip.to === region_id)
        {
            state.trip.to = null;
        }
        nav("routes");
    }
}

function map_graph()
{
    const path = trip_path();
    const trip = current_trip();
    const sel = state.doc.routes.find(r => r.id === state.edge);
    const on_path = new Set(path?.routes ?? []);
    const stops = new Set(path?.regions ?? [trip.from, trip.to].filter(Boolean));
    return graph_card({
        pos_key: "cast.mapgraph.pos",
        title: "地圖",
        hint: "線上時數包含起點區域穿越與跨區耗時 · 拖曳調整位置 · 點線開啟該路線 · 雙擊區域改名",
        nodes: state.doc.regions.map(p => ({
            id: p.id,
            code: p.id.slice(0, 2),
            name: p.id,
            hl: stops.has(p.id) || (sel && (sel.from === p.id || sel.to === p.id)),
            tip: `${p.id}${p.description ? `\n${p.description}` : ""}\n點選編輯說明與路線, 拖曳移動, 雙擊改名`,
        })),
        edges: state.doc.routes.map(r =>
        {
            const cost = travel_cost(state.doc, r);
            const raw = cost ? `區內 ${cost.inside} + 跨區 ${cost.crossing} hr` : "耗時未定";
            const label = cost ? `${cost.total}h` : "?";
            return {
                id: r.id,
                from: r.from,
                to: r.to,
                dir: "one",
                sel: path ? on_path.has(r.id) : r.id === state.edge,
                label,
                tip: `${title_of("routes", r)}: ${raw}${r.note ? `\n${r.note}` : ""}`,
                onclick: () => nav_edge("routes", r),
            };
        }),
        on_pick: id => nav("routes", id),
        on_open: rename_region,
    });
}

function trip_card()
{
    const trip = current_trip();
    const { from, to } = trip;
    const path = trip_path();
    const pick = (label, key) => h(
        "label",
        { class: "tf" },
        h("span", { class: "lab" }, label),
        h(
            "select",
            {
                "data-fk": `trip-${key}`,
                onchange: e =>
                {
                    state.trip = { ...state.trip, [key]: e.target.value || null };
                    render_app(true);
                },
            },
            h("option", { value: "" }, "-"),
            state.doc.regions.map(p => h("option", { value: p.id, selected: p.id === trip[key] }, p.id))
        )
    );
    const find_route = id => state.doc.routes.find(r => r.id === id);

    return side_card(
        "最短路徑",
        h("div", { class: "grid trip" }, pick("起點", "from"), pick("終點", "to")),
        !from || !to
            ? h("p", { class: "body-s muted" }, "起點預設為目前選的區域; 選一個終點")
            : from === to
                ? h("p", { class: "body-s muted" }, "起點與終點相同")
                : !path
                    ? h("p", { class: "body-s", style: "color:var(--md-sys-color-error)" }, `${from} 到 ${to} 沒有路線相連`)
                    : h(
                        "div",
                        { class: "stack" },
                        h("div", { class: "title-m" }, `總耗時 ${+path.dist.toFixed(6)} hr`),
                        path.routes.map((id, idx) =>
                        {
                            const r = find_route(id);
                            const cost = travel_cost(state.doc, r);
                            const raw = cost ? `區內 ${cost.inside} + 跨區 ${cost.crossing} hr` : "耗時未定";
                            return h(
                                "button",
                                { class: "rel-row st", onclick: () => nav_edge("routes", r) },
                                h("span", {}, `${path.regions[idx]} → ${path.regions[idx + 1]}`),
                                h("span", { class: "body-s muted" }, raw)
                            );
                        }),
                        h("code", { class: "cmd" }, `cast path ${from} ${to}`)
                    ),
        state.trip.from || state.trip.to
            ? h("button", {
                class: "btn text st",
                onclick: () => { state.trip = { from: null, to: null }; render_app(true); },
            }, "清除")
            : null
    );
}

export const routes_view = {
    is_edge: true,
    on_add: add_region,
    detail()
    {
        const fields = ROOT.fields.regions.item.fields;
        return render_edge_detail("routes", {
            head_actions: id => [
                icon_btn("edit", "區域改名", () => rename_region(id)),
                icon_btn("delete", "刪除區域", () => delete_region(id)),
            ],
            target_cards: (id, region) => region
                ? [h("section", { class: "card region-description" }, h("h3", {}, "區域設定"),
                    render_field(fields.traversal, `regions/${id}/traversal`, region.traversal),
                    render_field(fields.description, `regions/${id}/description`, region.description))]
                : [],
        });
    },
    graph_side()
    {
        const box = h("div", { class: "contents" });
        const draw = () => box.replaceChildren(map_graph(), trip_card());
        draw();
        set_side_refresh(draw);
        return [box];
    },
};
