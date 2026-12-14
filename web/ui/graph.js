// SVG charts shared by chars, mobs, rels, and routes views.
import { GRADES } from "/src/schema/world.js";
import { add_radar_refresh, state } from "/web/core/client.js";
import { h, s } from "/web/core/dom.js";

let graph_seq = 0;
const pos_cache = {};

export function load_pos(key)
{
    if (!key)
    {
        return {};
    }
    return (pos_cache[key] ??= JSON.parse(localStorage.getItem(key) ?? "{}"));
}

export function radar_of(coll_node, item)
{
    const keys = Object.entries(coll_node.item.fields).filter(([, f]) => f.type === "stats");
    const box = h("div", { class: "radar" });
    const W = 340;
    const H = 300;
    const CX = W / 2;
    const CY = H / 2;
    const R = 100;
    const ticks = [3, 6, 9, 12, 15, 18];
    const MIN = keys[0]?.[1].min ?? 0;
    const MAX = keys[0]?.[1].max ?? 18;

    function draw()
    {
        const axes = state.doc.axes;
        if (axes.length < 3)
        {
            box.replaceChildren(h("p", { class: "body-s muted" }, "能力軸少於 3 條, 無法畫雷達圖"));
            return;
        }
        const pt = (i, v) =>
        {
            const angle = -Math.PI / 2 + i * 2 * Math.PI / axes.length;
            const r = (v - MIN) / (MAX - MIN) * R;
            return [CX + r * Math.cos(angle), CY + r * Math.sin(angle)];
        };
        const poly = val_fn => axes.map((_, i) => pt(i, val_fn(i)).map(x => x.toFixed(1)).join(",")).join(" ");

        box.replaceChildren(
            s(
                "svg",
                { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "能力雷達圖" },
                ticks.map(v => s("polygon", { class: "ring", points: poly(() => v) })),
                axes.map((ax, i) =>
                {
                    const [x, y] = pt(i, MAX);
                    const [lx, ly] = pt(i, MAX + (MAX - MIN) * 0.2);
                    const anchor = Math.abs(lx - CX) < 4 ? "middle" : lx > CX ? "start" : "end";
                    return [
                        s("line", { class: "spoke", x1: CX, y1: CY, x2: x, y2: y }),
                        s("text", { class: "ax", x: lx, y: ly, "text-anchor": anchor, "dominant-baseline": "central" }, ax.name),
                    ];
                }),
                [...keys].reverse().map(([k], i) =>
                {
                    const j = keys.length - 1 - i;
                    return s(
                        "polygon",
                        { class: `s${j}`, points: poly(idx => item[k]?.[axes[idx].id] ?? MIN) },
                        s("title", {}, axes.map(ax => `${ax.name} ${GRADES[item[k]?.[ax.id] ?? MIN]}`).join(", "))
                    );
                }),
                ticks.map((v, idx) => s("text", {
                    class: "gr", x: CX + 3, y: CY - (v - MIN) / (MAX - MIN) * R - 2,
                }, "EDCBAS"[idx]))
            ),
            keys.length > 1
                ? h("div", { class: "legend body-s" }, keys.map(([, f], j) =>
                    h("span", {}, h("i", { class: `s${j}`, style: `background:var(--md-sys-color-${j ? "tertiary" : "primary"})` }), f.label)
                ))
                : null
        );
    }

    draw();
    add_radar_refresh(draw);
    return box;
}

export function sys_radar_of(coll_node, item, field_keys)
{
    const layers = field_keys.map(k => [k, coll_node.item.fields[k]]).filter(([, f]) => f?.type === "object");
    const axis_entries = Object.entries(layers[0]?.[1]?.fields ?? {});
    const box = h("div", { class: "radar" });
    const W = 340;
    const H = 300;
    const CX = W / 2;
    const CY = H / 2;
    const R = 100;

    function draw()
    {
        if (axis_entries.length < 3)
        {
            return;
        }
        const coll_items = state.doc[coll_node === state.doc ? "" : Object.keys(state.doc).find(k => Array.isArray(state.doc[k]) && state.doc[k].includes(item))] ?? [item];
        const max_map = Object.fromEntries(axis_entries.map(([k, f]) =>
        {
            let max_v = Math.max((f.default ?? 10) * 2, 1);
            for (const row of coll_items)
            {
                for (const [lk] of layers)
                {
                    const v = Number(row[lk]?.[k] ?? 0);
                    if (Number.isFinite(v) && v > max_v)
                    {
                        max_v = v;
                    }
                }
            }
            return [k, max_v];
        }));

        const pt = (i, ratio) =>
        {
            const angle = -Math.PI / 2 + i * 2 * Math.PI / axis_entries.length;
            const r = Math.max(0, Math.min(1, ratio)) * R;
            return [CX + r * Math.cos(angle), CY + r * Math.sin(angle)];
        };
        const poly = ratio_fn => axis_entries.map((_, i) => pt(i, ratio_fn(i)).map(x => x.toFixed(1)).join(",")).join(" ");

        box.replaceChildren(
            s(
                "svg",
                { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "系統基礎屬性雷達圖" },
                [0.25, 0.5, 0.75, 1].map(ratio => s("polygon", { class: "ring", points: poly(() => ratio) })),
                axis_entries.map(([, f], i) =>
                {
                    const [x, y] = pt(i, 1);
                    const angle = -Math.PI / 2 + i * 2 * Math.PI / axis_entries.length;
                    const lx = CX + R * 1.22 * Math.cos(angle);
                    const ly = CY + R * 1.22 * Math.sin(angle);
                    const anchor = Math.abs(lx - CX) < 4 ? "middle" : lx > CX ? "start" : "end";
                    return [
                        s("line", { class: "spoke", x1: CX, y1: CY, x2: x, y2: y }),
                        s("text", { class: "ax", x: lx, y: ly, "text-anchor": anchor, "dominant-baseline": "central" }, f.label),
                    ];
                }),
                [...layers].reverse().map(([lk], i) =>
                {
                    const j = layers.length - 1 - i;
                    return s(
                        "polygon",
                        {
                            class: `s${j}`,
                            points: poly(idx =>
                            {
                                const [k] = axis_entries[idx];
                                return Number(item[lk]?.[k] ?? 0) / max_map[k];
                            }),
                        },
                        s("title", {}, axis_entries.map(([k, f]) => `${f.label} ${item[lk]?.[k] ?? 0}`).join(", "))
                    );
                })
            ),
            layers.length > 1
                ? h("div", { class: "legend body-s" }, layers.map(([, f], j) =>
                    h("span", {}, h("i", { class: `s${j}`, style: `background:var(--md-sys-color-${j ? "tertiary" : "primary"})` }), f.label)
                ))
                : null
        );
    }

    draw();
    add_radar_refresh(draw);
    return box;
}

export function graph_card({
    W = 480,
    H = 480,
    nodes,
    edges: edge_list,
    pos_key = null,
    pos = load_pos(pos_key),
    on_pick = null,
    on_open = null,
    title,
    hint,
})
{
    const NR = 22;
    const marker_id = `arrow${++graph_seq}`;
    nodes.forEach((node, i) =>
    {
        if (pos[node.id])
        {
            return;
        }
        const angle = -Math.PI / 2 + i * 2 * Math.PI / nodes.length;
        pos[node.id] = { x: W / 2 + (W / 2 - 50) * Math.cos(angle), y: H / 2 + (H / 2 - 50) * Math.sin(angle) };
    });
    for (const p of Object.values(pos))
    {
        p.x = Math.max(NR, Math.min(W - NR, p.x));
        p.y = Math.max(NR, Math.min(H - NR - 16, p.y));
    }

    let hover = null;
    const svg_el = s("svg", { class: "relgraph", viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": title });
    const defs = s(
        "defs",
        {},
        s("marker", {
            id: marker_id,
            viewBox: "0 0 10 10",
            refX: 10 + NR * 10 / 8,
            refY: 5,
            markerWidth: 8,
            markerHeight: 8,
            markerUnits: "userSpaceOnUse",
            orient: "auto-start-reverse",
        }, s("path", { d: "M0,0 L10,5 L0,10 z" }))
    );
    const edge_group = s("g");
    const node_group = s("g");
    svg_el.append(defs, edge_group, node_group);

    function draw()
    {
        const pairs = new Map();
        for (const r of edge_list)
        {
            const key = [r.from, r.to].sort().join("\0");
            pairs.set(key, [...(pairs.get(key) ?? []), r]);
        }
        edge_group.replaceChildren(...edge_list.map(r =>
        {
            const A = pos[r.from];
            const B = pos[r.to];
            if (!A || !B)
            {
                return null;
            }
            const group = pairs.get([r.from, r.to].sort().join("\0"));
            const flip = r.from > r.to ? -1 : 1;
            const off = (group.indexOf(r) - (group.length - 1) / 2) * 50 * flip;
            const dx = B.x - A.x;
            const dy = B.y - A.y;
            const len = Math.hypot(dx, dy) || 1;
            const cx = (A.x + B.x) / 2 - dy / len * off;
            const cy = (A.y + B.y) / 2 + dx / len * off;
            const d = r.from === r.to ? `M${A.x},${A.y - NR} c60,-70 -60,-70 0,0` : `M${A.x},${A.y} Q${cx},${cy} ${B.x},${B.y}`;
            const mx = (A.x + 2 * cx + B.x) / 4;
            const my = (A.y + 2 * cy + B.y) / 4;
            const dim = hover && r.from !== hover && r.to !== hover;
            return s(
                "g",
                { class: `e ${r.sel ? "sel" : ""} ${dim ? "dim" : ""}`, "data-id": r.id, onclick: r.onclick },
                s("path", { class: "hit", d }),
                s("path", {
                    class: "edge",
                    d,
                    "marker-end": r.dir ? `url(#${marker_id})` : null,
                    "marker-start": r.dir === "two" ? `url(#${marker_id})` : null,
                }),
                r.label ? s("text", { class: "elab", x: mx, y: r.back ? my - 8 : my, "text-anchor": "middle" }, r.label) : null,
                r.back ? s("text", { class: "elab", x: mx, y: my + 16, "text-anchor": "middle" }, r.back) : null,
                s("title", {}, r.tip)
            );
        }));
    }

    let drag = null;
    node_group.append(...nodes.map(node =>
    {
        const p = pos[node.id];
        return s(
            "g",
            {
                class: `n ${node.hl ? "hl" : ""}`,
                transform: `translate(${p.x},${p.y})`,
                "data-id": node.id,
                onpointerenter: () => { if (!drag) { hover = node.id; draw(); } },
                onpointerleave: () => { if (!drag) { hover = null; draw(); } },
                ondblclick: on_open && (() => on_open(node.id)),
            },
            s("circle", { r: NR }),
            s("text", {}, node.code),
            s("text", { class: "nm", y: NR + 14 }, node.name),
            s("title", {}, node.tip)
        );
    }));

    const to_svg = e => new DOMPoint(e.clientX, e.clientY).matrixTransform(svg_el.getScreenCTM().inverse());
    const on_move = e =>
    {
        const q = to_svg(e);
        if (!drag.moved && Math.hypot(q.x + drag.dx - pos[drag.id].x, q.y + drag.dy - pos[drag.id].y) < 3)
        {
            return;
        }
        drag.moved = true;
        pos[drag.id] = {
            x: Math.max(NR, Math.min(W - NR, q.x + drag.dx)),
            y: Math.max(NR, Math.min(H - NR - 16, q.y + drag.dy)),
        };
        drag.g.setAttribute("transform", `translate(${pos[drag.id].x},${pos[drag.id].y})`);
        draw();
    };
    const on_up = () =>
    {
        removeEventListener("pointermove", on_move);
        removeEventListener("pointerup", on_up);
        const cur = drag;
        drag = null;
        if (cur.moved)
        {
            if (pos_key)
            {
                localStorage.setItem(pos_key, JSON.stringify(pos));
            }
        }
        else
        {
            on_pick?.(cur.id);
        }
    };
    svg_el.addEventListener("pointerdown", e =>
    {
        const g = e.target.closest("g.n");
        if (!g || e.button !== 0)
        {
            return;
        }
        e.preventDefault();
        const q = to_svg(e);
        const id = g.dataset.id;
        drag = { id, g, dx: pos[id].x - q.x, dy: pos[id].y - q.y };
        addEventListener("pointermove", on_move);
        addEventListener("pointerup", on_up);
    });

    draw();
    return h("section", { class: "card" }, h("h3", {}, title), h("p", { class: "hint body-s muted" }, hint), svg_el);
}
