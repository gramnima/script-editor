// Relationships graph and target-first edge editor view.
import { nav, nav_edge, state } from "/web/core/client.js";
import { h, icon_btn } from "/web/core/dom.js";
import { avatar_of, char_name, title_of } from "/web/ui/display.js";
import { graph_card } from "/web/ui/graph.js";
import { render_edge_detail } from "/web/views/edge_view.js";

function rel_graph(sel_id, opt = {})
{
    const {
        chars = state.doc.chars,
        rels = state.doc.rels,
        label_len = 14,
        full = false,
        focus = null,
        ...rest
    } = opt;
    const sel = state.doc.rels.find(r => r.id === sel_id);
    const cut = str => (str || "").slice(0, label_len) + ((str || "").length > label_len ? "..." : "");
    return graph_card({
        pos_key: "cast.relgraph.pos",
        title: "人物關係圖",
        hint: "點角色編輯他的關係 · 拖曳調整位置 · 點線開啟該關係 · 雙擊角色開啟角色卡",
        ...rest,
        nodes: chars.map(c => ({
            id: c.id,
            code: avatar_of("chars", c),
            name: c.name,
            hl: c.id === focus || (sel && (sel.from === c.id || sel.to === c.id)),
            tip: `${c.name} (${c.role})\n點選看關係, 拖曳移動, 雙擊開啟角色`,
        })),
        edges: rels.map(r => ({
            id: r.id,
            from: r.from,
            to: r.to,
            dir: r.dir,
            sel: r.id === sel_id,
            label: cut(r.text),
            back: full && r.dir === "two" && r.back ? `← ${cut(r.back)}` : "",
            tip: `${title_of("rels", r)}\n${r.text || "(未填)"}${r.dir === "two" && r.back ? `\n← ${r.back}` : ""}`,
            onclick: () => nav_edge("rels", r),
        })),
        on_open: id => nav("chars", id),
    });
}

function rel_focus()
{
    const me = state.doc.chars.find(c => c.id === state.sel);
    if (!me)
    {
        return h("section", { class: "card" }, h("h3", {}, "目標人物"), h("p", { class: "body-s muted" }, "選一個角色, 這裡只顯示他和直接相連的人"));
    }
    const rels = state.doc.rels.filter(r => r.from === me.id || r.to === me.id);
    const others = [...new Set(rels.map(r => (r.from === me.id ? r.to : r.from)))].filter(id => id !== me.id);
    const W = 480;
    const H = 260;
    const cx = W / 2;
    const cy = H / 2 - 8;
    const pos = { [me.id]: { x: cx, y: cy } };
    others.forEach((id, i) =>
    {
        const angle = Math.PI + i * 2 * Math.PI / others.length;
        pos[id] = { x: cx + 175 * Math.cos(angle), y: cy + 85 * Math.sin(angle) };
    });
    return rel_graph(state.edge, {
        W,
        H,
        pos,
        pos_key: null,
        full: true,
        label_len: 16,
        focus: me.id,
        on_pick: id => nav("rels", id),
        chars: [me.id, ...others].map(id => state.doc.chars.find(c => c.id === id)).filter(Boolean),
        rels,
        title: `目標人物: ${me.name}`,
        hint: others.length ? `${me.name} 與 ${others.map(char_name).join(", ")}` : `${me.name} 沒有關係`,
    });
}

export const rels_view = {
    is_edge: true,
    detail()
    {
        return render_edge_detail("rels", {
            head_actions: id => icon_btn("person", "開啟角色卡", () => nav("chars", id)),
        });
    },
    graph_side()
    {
        return [
            rel_graph(state.edge, { focus: state.sel, on_pick: id => nav("rels", id) }),
            rel_focus(),
        ];
    },
};
