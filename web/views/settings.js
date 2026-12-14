// Settings view for axes, stance_axes, rules, and browser-local MD3 theme seed.
import { ROOT } from "/src/schema/world.js";
import { render_app, run_structural, save_field, state } from "/web/core/client.js";
import { ask_text, h, icon_btn, svg } from "/web/core/dom.js";
import { theme_card } from "/web/ui/appearance.js";
import { lines_input } from "/web/ui/fields.js";
import { remove_item, rename_item } from "/web/views/list_view.js";

function text_cell(path, value, label)
{
    return h("label", { class: "tf", "data-path": path }, h("input", {
        value,
        "data-fk": path,
        "aria-label": label,
        oninput: e => save_field(path, e.target.value),
        onchange: e => save_field(path, e.target.value, 0),
    }));
}

function settings_table(coll, cls, heads, cells)
{
    const node = ROOT.fields[coll];
    return h(
        "section",
        { class: "card" },
        h("h3", {}, node.label),
        node.hint ? h("p", { class: "hint body-s muted" }, node.hint) : null,
        h(
            "div",
            { class: `stable ${cls}` },
            h("span", { class: "label-m muted" }, "id"),
            heads.map(t => h("span", { class: "label-m muted" }, t)),
            h("span"),
            state.doc[coll].map(item => [
                h("button", {
                    class: "id-chip st",
                    title: "改 id (會更新引用)",
                    onclick: () => rename_item(coll, item.id),
                }, item.id),
                cells(item),
                icon_btn("delete", "刪除", () => remove_item(coll, item), "sm"),
            ])
        ),
        h("div", { style: "margin-top:12px" }, h("button", {
            class: "btn tonal has-icon st",
            onclick: async () =>
            {
                const id = await ask_text(`新增${node.label}`, "id (英數, _, -)");
                if (id && await run_structural({ op: "add", path: coll, value: { id } }))
                {
                    render_app(true);
                }
            },
        }, svg("add"), `新增${node.label}`))
    );
}

export const settings_view = {
    single_pane: true,
    detail()
    {
        const axes = settings_table("axes", "axes", ["名稱", "計入平均"], x => [
            text_cell(`axes/${x.id}/name`, x.name, "名稱"),
            h("label", { class: "switch", "data-path": `axes/${x.id}/no_avg` }, h("input", {
                type: "checkbox",
                role: "switch",
                "aria-label": `${x.name} 計入平均`,
                checked: !x.no_avg,
                onchange: e => save_field(`axes/${x.id}/no_avg`, !e.target.checked, 0),
            })),
        ]);
        const stance_axes = settings_table("stance_axes", "stance", ["負向 (左)", "正向 (右)"], x => [
            text_cell(`stance_axes/${x.id}/left`, x.left, "負向"),
            text_cell(`stance_axes/${x.id}/right`, x.right, "正向"),
        ]);
        const rules = h(
            "section",
            { class: "card" },
            h("h3", {}, ROOT.fields.rules.label),
            h("p", { class: "hint body-s muted" }, ROOT.fields.rules.hint),
            lines_input("rules", state.doc.rules)
        );
        return [
            h("div", { class: "headline-s", style: "margin-bottom:24px" }, "設定"),
            h("div", { class: "settings" }, axes, stance_axes, rules, theme_card()),
        ];
    },
};
