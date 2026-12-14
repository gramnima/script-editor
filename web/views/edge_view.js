// Shared target-first edge detail layout for rels and routes views.
import { ids_of } from "/src/core/path.js";
import { ROOT } from "/src/schema/world.js";
import { EDGE_TARGETS, EDGE_UNITS, nav, run_structural, state } from "/web/core/client.js";
import { h, icon_btn, snack, svg } from "/web/core/dom.js";
import { avatar_of, title_of } from "/web/ui/display.js";
import { render_field } from "/web/ui/fields.js";
import { remove_item, rename_item } from "/web/views/list_view.js";

export function tid_of(x)
{
    return typeof x === "string" ? x : x.id;
}

export function edges_of(coll, id)
{
    return state.doc[coll].filter(e => e.from === id || e.to === id);
}

export async function add_edge(coll)
{
    const target_coll = EDGE_TARGETS[coll];
    const ids = ids_of(state.doc, target_coll);
    const from = state.sel;
    if (!ids.includes(from))
    {
        return snack(`先從左側選一個${ROOT.fields[target_coll].label}`);
    }
    const to = ids.find(x => x !== from);
    if (to === undefined)
    {
        return snack(`至少要有兩個${ROOT.fields[target_coll].label}`);
    }
    const value = coll === "rels" ? { from, to, dir: "two" } : { from, to, dist: "1" };
    const res = await run_structural({ op: "add", path: coll, value });
    if (res)
    {
        nav(coll, `${from}/${res.id}`);
    }
}

export function render_edge_detail(coll, { head_actions = null, target_cards = null } = {})
{
    const target_coll = EDGE_TARGETS[coll];
    const coll_node = ROOT.fields[coll];
    const unit = EDGE_UNITS[coll];
    const id = state.sel;
    const tgt = state.doc[target_coll].find(x => tid_of(x) === id);
    const edges = edges_of(coll, id);
    const keys = Object.keys(coll_node.item.fields).filter(k => k !== "id");

    const head = h(
        "div",
        { class: "dhead" },
        h("span", { class: "avatar" }, target_coll === "chars" ? avatar_of("chars", tgt) : id.slice(0, 2)),
        h(
            "div",
            { class: "grow" },
            h("div", { class: "headline-s" }, target_coll === "chars" ? tgt.name : id),
            h("div", { class: "body-s muted" }, `${edges.length} 條${unit}`)
        ),
        head_actions ? head_actions(id, tgt) : null
    );

    const cards = edges.map(edge => h(
        "section",
        { class: `card edge ${edge.id === state.edge ? "sel" : ""}`, "data-edge": edge.id },
        h(
            "div",
            { class: "row edge-head" },
            h("span", { class: "title-m", style: "flex:1" }, title_of(coll, edge)),
            h("button", {
                class: "id-chip st",
                title: "改 id (會更新所有引用)",
                onclick: () => rename_item(coll, edge.id),
            }, edge.id),
            icon_btn("delete", `刪除這條${unit}`, () => remove_item(coll, edge))
        ),
        h("div", { class: "grid" }, keys.map(k => render_field(coll_node.item.fields[k], `${coll}/${edge.id}/${k}`, edge[k])))
    ));

    return [
        head,
        ...(target_cards ? target_cards(id, tgt) : []),
        ...cards,
        h("div", { class: "stack", style: "align-items:flex-start" }, h("button", {
            class: "btn tonal has-icon st",
            onclick: () => add_edge(coll),
        }, svg("add"), `新增${unit}`)),
    ];
}
