// Stat, dual-handle range, and stance slider form controls.
import { apply_op } from "/src/core/ops.js";
import { GRADES } from "/src/schema/world.js";
import { refresh_radar, save_field, state } from "/web/core/client.js";
import { h } from "/web/core/dom.js";

function fmt_grade(v)
{
    return (GRADES[v] ?? "?").padEnd(2, " ");
}

export function single_slider(attrs)
{
    const input = h("input", attrs);
    const fill = h("span", { class: "fill" });
    function update_fill()
    {
        fill.style.width = `${(input.valueAsNumber - attrs.min) / (attrs.max - attrs.min) * 100}%`;
    }
    input.addEventListener("input", update_fill);
    update_fill();
    return h("div", { class: "slider" }, h("span", { class: "track" }), fill, input);
}

export function sliders_stats(node, path, value)
{
    return h("div", { class: "sliders" }, state.doc[node.keys_from].flatMap(ax =>
    {
        const sub_path = `${path}/${ax.id}`;
        const val_el = h("span", { class: "val" }, fmt_grade(value[ax.id]));
        return [
            h("span", {}, ax.name, ax.no_avg ? h("span", { class: "body-s muted" }, " (不計平均)") : null),
            single_slider({
                type: "range",
                min: node.min,
                max: node.max,
                step: 1,
                value: value[ax.id] ?? node.min,
                "data-path": sub_path,
                "aria-label": ax.name,
                oninput: e =>
                {
                    val_el.textContent = fmt_grade(+e.target.value);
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
            const lo_el = h("span", { class: "lo" }, fmt_grade(vl));
            const sep_el = h("span", { class: "sep" }, "~");
            const hi_el = h("span", { class: "hi" }, fmt_grade(vh));
            const val_el = h("span", { class: "val range-val" }, lo_el, sep_el, hi_el);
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
                lo_el.textContent = fmt_grade(vl);
                hi_el.textContent = fmt_grade(vh);
                in_l.style.zIndex = vl === vh && vl > (lo.min + lo.max) / 2 ? 2 : "";
            }
            paint();
            return [
                h("span", {}, ax.name, ax.no_avg ? h("span", { class: "body-s muted" }, " (不計平均)") : null),
                h("div", { class: "slider dual" }, h("span", { class: "track" }), fill, in_l, in_h),
                val_el,
            ];
        }))
    );
}

export function sys_range_sliders(node, base, item)
{
    const lo_fields = node.item.fields.sys_min.fields;
    return h(
        "div",
        { class: "tf wide", "data-path": `${base}/sys_min` },
        h("span", { class: "lab" }, `${node.item.fields.sys_min.label} ~ ${node.item.fields.sys_max.label}`),
        h("div", { class: "sliders" }, Object.entries(lo_fields).flatMap(([k, f]) =>
        {
            const pl = `${base}/sys_min/${k}`;
            const ph = `${base}/sys_max/${k}`;
            const min_bound = (k === "max_stamina" || k === "speed") ? 1 : 0;
            let vl = Number(item.sys_min?.[k] ?? f.default ?? min_bound);
            let vh = Number(item.sys_max?.[k] ?? f.default ?? min_bound);
            let max_bound = Math.max((f.default ?? 10) * 2, vh, 1);
            for (const row of state.doc.mobs ?? [])
            {
                const m_hi = Number(row.sys_max?.[k] ?? 0);
                if (Number.isFinite(m_hi) && m_hi > max_bound)
                {
                    max_bound = m_hi;
                }
            }
            const lo_el = h("span", { class: "lo" }, String(vl));
            const sep_el = h("span", { class: "sep" }, "~");
            const hi_el = h("span", { class: "hi" }, String(vh));
            const val_el = h("span", { class: "val range-val" }, lo_el, sep_el, hi_el);
            const fill = h("span", { class: "fill" });
            const pc = v => (v - min_bound) / (max_bound - min_bound) * 100;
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
                min: min_bound,
                max: max_bound,
                step: 1,
                value: vl,
                "data-path": pl,
                "aria-label": `${f.label} ${node.item.fields.sys_min.label}`,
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
                min: min_bound,
                max: max_bound,
                step: 1,
                value: vh,
                "data-path": ph,
                "aria-label": `${f.label} ${node.item.fields.sys_max.label}`,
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
                lo_el.textContent = String(vl);
                hi_el.textContent = String(vh);
                in_l.style.zIndex = vl === vh && vl > (min_bound + max_bound) / 2 ? 2 : "";
            }
            paint();
            return [
                h("span", {}, f.label),
                h("div", { class: "slider dual" }, h("span", { class: "track" }), fill, in_l, in_h),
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
            single_slider({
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
