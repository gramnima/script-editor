// Stat, dual-handle range, and stance slider form controls.
import { apply_op } from "/src/core/ops.js";
import { GRADES } from "/src/schema/world.js";
import { refresh_radar, save_field, state } from "/web/core/client.js";
import { h } from "/web/core/dom.js";

export function sliders_stats(node, path, value)
{
    return h("div", { class: "sliders" }, state.doc[node.keys_from].flatMap(ax =>
    {
        const sub_path = `${path}/${ax.id}`;
        const val_el = h("span", { class: "val" }, GRADES[value[ax.id]] ?? "?");
        return [
            h("span", {}, ax.name, ax.no_avg ? h("span", { class: "body-s muted" }, " (不計平均)") : null),
            h("input", {
                type: "range",
                min: node.min,
                max: node.max,
                step: 1,
                value: value[ax.id] ?? node.min,
                "data-path": sub_path,
                "aria-label": ax.name,
                oninput: e =>
                {
                    val_el.textContent = GRADES[+e.target.value];
                    try
                    {
                        apply_op(state.doc, { op: "set", path: sub_path, value: +e.target.value });
                    }
                    catch
                    {
                        // Ignore intermediate errors.
                    }
                    refresh_radar();
                },
                onchange: e => save_field(sub_path, +e.target.value, 0),
            }),
            val_el,
        ];
    }));
}

export function range_sliders(node, base, item)
{
    const { min: lo, max: hi } = node.item.fields;
    const fmt = (a, b) => `${GRADES[a] ?? "?"} ~ ${GRADES[b] ?? "?"}`;
    return h(
        "div",
        { class: "tf wide", "data-path": `${base}/min` },
        h("span", { class: "lab" }, `${lo.label} ~ ${hi.label}`),
        h("div", { class: "sliders" }, state.doc[lo.keys_from].flatMap(ax =>
        {
            const pl = `${base}/min/${ax.id}`;
            const ph = `${base}/max/${ax.id}`;
            let vl = item.min?.[ax.id] ?? lo.min;
            let vh = item.max?.[ax.id] ?? hi.max;
            const val_el = h("span", { class: "val" }, fmt(vl, vh));
            const fill = h("span", { class: "fill" });
            const pc = v => (v - lo.min) / (lo.max - lo.min) * 100;
            const local = (p, v) =>
            {
                try
                {
                    apply_op(state.doc, { op: "set", path: p, value: v });
                }
                catch
                {
                    // Ignore intermediate errors.
                }
                refresh_radar();
            };
            const in_l = h("input", {
                type: "range",
                min: lo.min,
                max: lo.max,
                step: 1,
                value: vl,
                "data-path": pl,
                "aria-label": `${ax.name} ${lo.label}`,
                oninput: e =>
                {
                    vl = Math.min(+e.target.value, vh);
                    e.target.value = vl;
                    paint();
                    local(pl, vl);
                },
                onchange: () => save_field(pl, vl, 0),
            });
            const in_h = h("input", {
                type: "range",
                min: hi.min,
                max: hi.max,
                step: 1,
                value: vh,
                "data-path": ph,
                "aria-label": `${ax.name} ${hi.label}`,
                oninput: e =>
                {
                    vh = Math.max(+e.target.value, vl);
                    e.target.value = vh;
                    paint();
                    local(ph, vh);
                },
                onchange: () => save_field(ph, vh, 0),
            });
            function paint()
            {
                fill.style.left = `${pc(vl)}%`;
                fill.style.right = `${100 - pc(vh)}%`;
                val_el.textContent = fmt(vl, vh);
                in_l.style.zIndex = vl === vh && vl > (lo.min + lo.max) / 2 ? 2 : "";
            }
            paint();
            return [
                h("span", {}, ax.name, ax.no_avg ? h("span", { class: "body-s muted" }, " (不計平均)") : null),
                h("div", { class: "dual" }, h("span", { class: "track" }), fill, in_l, in_h),
                val_el,
            ];
        }))
    );
}

export function sliders_stance(node, path, value)
{
    const fmt = v => (v > 0 ? `+${v}` : String(v));
    return h("div", { class: "sliders stance" }, state.doc[node.keys_from].flatMap(ax =>
    {
        const sub_path = `${path}/${ax.id}`;
        const val_el = h("span", { class: "val" }, fmt(value[ax.id] ?? 0));
        return [
            h("span", { class: "end" }, ax.left),
            h("input", {
                type: "range",
                min: node.min,
                max: node.max,
                step: 1,
                value: value[ax.id] ?? 0,
                "data-path": sub_path,
                "aria-label": `${ax.left}/${ax.right}`,
                oninput: e => { val_el.textContent = fmt(+e.target.value); },
                onchange: e => save_field(sub_path, +e.target.value, 0),
            }),
            h("span", {}, ax.right),
            val_el,
        ];
    }));
}
