// Schema-driven form controls shared across all detail views.
import { get_at } from "/src/core/path.js";
import { render_app, run_structural, save_field, state } from "/web/core/client.js";
import { h, icon_btn, svg } from "/web/core/dom.js";
import { title_of } from "/web/ui/display.js";
import { render_reading_box, render_reading_lines } from "/web/ui/ref_render.js";
import { sliders_stance, sliders_stats } from "/web/ui/sliders.js";

const WIDE_TYPES = new Set(["longtext", "tags", "lines", "refs", "stats", "stance", "list", "object"]);

function wrap(node, path, control, extra_cls = "", as_div = false)
{
    const wide_cls = WIDE_TYPES.has(node.type) ? "wide" : "";
    return h(
        as_div ? "div" : "label",
        { class: `tf ${wide_cls} ${extra_cls}`.trim(), "data-path": path },
        h("span", { class: "lab" }, node.label),
        control,
        node.hint ? h("span", { class: "sup" }, node.hint) : null
    );
}

function current_val(path)
{
    return structuredClone(get_at(state.doc, path));
}

function tags_input(path, value)
{
    const fk = `${path}:in`;
    function commit_tag(inp)
    {
        const text_val = inp.value.trim();
        if (!text_val)
        {
            return;
        }
        const arr = current_val(path);
        if (!arr.includes(text_val))
        {
            save_field(path, [...arr, text_val], 0);
        }
        inp.value = "";
        render_app(true);
    }

    const inp = h("input", {
        "data-fk": fk,
        placeholder: "輸入後按 Enter",
        onkeydown: e =>
        {
            if (e.isComposing)
            {
                return;
            }
            if (e.key === "Enter" || e.key === ",")
            {
                e.preventDefault();
                commit_tag(e.target);
            }
            else if (e.key === "Backspace" && !e.target.value && value.length)
            {
                save_field(path, value.slice(0, -1), 0);
                render_app(true);
            }
        },
        onchange: e =>
        {
            if (e.target.value.trim())
            {
                commit_tag(e.target);
            }
        },
    });

    return h(
        "div",
        {
            class: "chipbox",
            onclick: e =>
            {
                if (e.target.classList.contains("chipbox"))
                {
                    inp.focus();
                }
            },
        },
        value.map((tag, idx) => h("span", { class: "chip" }, tag, h("button", {
            type: "button",
            class: "x",
            title: "移除",
            onclick: e =>
            {
                e.preventDefault();
                save_field(path, value.filter((_, j) => j !== idx), 0);
                render_app(true);
            },
        }, svg("close")))),
        inp
    );
}

export function lines_input(path, value)
{
    if (state.mode === "reading")
    {
        return render_reading_lines(value);
    }
    return h(
        "div",
        { class: "stack" },
        value.map((line, idx) => h(
            "div",
            { class: "sub-item" },
            h("textarea", {
                class: "grow",
                rows: 1,
                value: line,
                "data-fk": `${path}:${idx}`,
                "data-tags": true,
                style: "min-height:48px;border:1px solid var(--md-sys-color-outline);border-radius:4px;padding:12px 16px;background:none;color:inherit;font:inherit;font-size:16px;field-sizing:content;width:100%",
                oninput: e =>
                {
                    const arr = current_val(path);
                    arr[idx] = e.target.value;
                    save_field(path, arr);
                },
                onchange: e =>
                {
                    const arr = current_val(path);
                    arr[idx] = e.target.value;
                    save_field(path, arr, 0);
                },
            }),
            icon_btn("delete", "移除這行", e =>
            {
                e.preventDefault();
                save_field(path, current_val(path).filter((_, j) => j !== idx), 0);
                render_app(true);
            })
        )),
        h("div", {}, h("button", {
            type: "button",
            class: "btn text has-icon st",
            onclick: e =>
            {
                e.preventDefault();
                save_field(path, [...current_val(path), ""], 0);
                render_app(true);
                requestAnimationFrame(() => document.querySelector(`[data-fk="${CSS.escape(`${path}:${value.length}`)}"]`)?.focus());
            },
        }, svg("add"), "新增一行"))
    );
}

function sub_list(node, path, value)
{
    const fields = Object.entries(node.item.fields).filter(([k]) => k !== "id");
    return h(
        "div",
        { class: "stack" },
        value.length
            ? value.map(item => h(
                "div",
                { class: "sub-card" },
                h("div", { class: "grid grow", style: "flex:1" }, fields.map(([k, f]) => render_field(f, `${path}/${item.id}/${k}`, item[k]))),
                icon_btn("delete", "刪除", async e =>
                {
                    e.preventDefault();
                    if (await run_structural({ op: "rm", path: `${path}/${item.id}` }))
                    {
                        render_app(true);
                    }
                })
            ))
            : h("span", { class: "muted" }, "尚無"),
        h("div", {}, h("button", {
            type: "button",
            class: "btn tonal has-icon st",
            onclick: async e =>
            {
                e.preventDefault();
                if (await run_structural({ op: "add", path }))
                {
                    render_app(true);
                }
            },
        }, svg("add"), `新增${node.label}`))
    );
}

export function render_field(node, path, value)
{
    switch (node.type)
    {
        case "text":
        case "id":
            if (state.mode === "reading")
            {
                return wrap(node, path, render_reading_box(value, false), "", true);
            }
            return wrap(node, path, h("input", {
                value,
                "data-fk": path,
                "data-tags": node.type === "text",
                oninput: e => save_field(path, e.target.value),
                onchange: e => save_field(path, e.target.value, 0),
            }));
        case "longtext":
            if (state.mode === "reading")
            {
                return wrap(node, path, render_reading_box(value, true), "", true);
            }
            return wrap(node, path, h("textarea", {
                value,
                "data-fk": path,
                "data-tags": true,
                rows: 3,
                oninput: e => save_field(path, e.target.value),
                onchange: e => save_field(path, e.target.value, 0),
            }));
        case "number":
        case "int":
            return wrap(node, path, h("input", {
                type: "number",
                value,
                min: node.min,
                max: node.max,
                step: node.type === "int" ? 1 : "any",
                "data-fk": path,
                onchange: e =>
                {
                    const v = Number(e.target.value);
                    if (e.target.value !== "" && Number.isFinite(v))
                    {
                        save_field(path, v, 0);
                    }
                },
            }));
        case "select":
            return wrap(node, path, h("select", {
                "data-fk": path,
                onchange: e => save_field(path, e.target.value, 0),
            }, node.options.map(opt => h("option", { value: opt, selected: opt === value }, node.labels?.[opt] ?? opt))));
        case "ref":
        {
            const items = state.doc[node.to];
            const opts = items.map(item =>
            {
                const id = typeof item === "object" ? item.id : item;
                const label = typeof item === "object" ? `${title_of(node.to, item)} (${id})` : item;
                return h("option", { value: id, selected: id === value }, label);
            });
            if (node.optional)
            {
                opts.unshift(h("option", { value: "", selected: value === "" }, "(無固定)"));
            }
            return wrap(node, path, h("select", {
                "data-fk": path,
                onchange: e => save_field(path, e.target.value, 0),
            }, opts));
        }
        case "bool":
            return h(
                "label",
                { class: "switch field", "data-path": path },
                h("span", { class: "txt" }, h("span", {}, node.label), node.hint ? h("span", { class: "body-s muted" }, node.hint) : null),
                h("input", {
                    type: "checkbox",
                    role: "switch",
                    checked: value,
                    onchange: e => save_field(path, e.target.checked, 0),
                })
            );
        case "tags":
            return wrap(node, path, tags_input(path, value), "wide");
        case "lines":
            return wrap(node, path, lines_input(path, value), "wide");
        case "refs":
            return wrap(node, path, h("div", { class: "chips" }, state.doc[node.to].map(target =>
            {
                const on = value.includes(target.id);
                return h("button", {
                    type: "button",
                    class: "chip filter st",
                    "aria-pressed": String(on),
                    title: target.text ?? target.note ?? "",
                    onclick: e =>
                    {
                        e.preventDefault();
                        save_field(path, on ? value.filter(x => x !== target.id) : [...value, target.id], 0);
                        render_app(true);
                    },
                }, on ? svg("check") : null, title_of(node.to, target));
            })), "wide");
        case "object":
            return h(
                "div",
                { class: "tf wide", "data-path": path },
                node.label ? h("span", { class: "lab" }, node.label) : null,
                h("div", { class: "grid" }, Object.entries(node.fields).map(([k, f]) => render_field(f, `${path}/${k}`, value?.[k])))
            );
        case "stats":
            return wrap(node, path, sliders_stats(node, path, value), "wide");
        case "stance":
            return wrap(node, path, sliders_stance(node, path, value), "wide");
        case "list":
            return wrap(node, path, sub_list(node, path, value), "wide");
        default:
            return h("span", {}, `未支援的欄位: ${node.type}`);
    }
}
