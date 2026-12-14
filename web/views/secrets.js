// Secrets matrix (chars x secrets) and side preview panel.
import { expand_refs } from "/src/core/tags.js";
import { nav, render_app, save_field, set_side_refresh, state } from "/web/core/client.js";
import { h, svg } from "/web/core/dom.js";
import { title_of } from "/web/ui/display.js";
import { render_item_cards, side_card } from "/web/views/list_view.js";

export function secret_matrix(sel_id)
{
    const chars = state.doc.chars;
    const secrets = state.doc.secrets;
    function toggle(ch, sid)
    {
        const on = ch.knows.includes(sid);
        save_field(`chars/${ch.id}/knows`, on ? ch.knows.filter(x => x !== sid) : [...ch.knows, sid], 0);
        render_app(true);
    }

    return h(
        "section",
        { class: "card" },
        h("h3", {}, "誰知道哪些秘密"),
        h("p", { class: "hint body-s muted" }, "勾選 = 該角色知道此秘密 (寫入角色的 knows)"),
        secrets.length
            ? h("div", { class: "matrix-wrap" }, h(
                "table",
                { class: "matrix", style: `width:${240 + chars.length * 72}px` },
                h("colgroup", {}, h("col", { style: "width:240px" }), chars.map(() => h("col", { style: "width:72px" }))),
                h("thead", {}, h("tr", {}, h("th", {}), chars.map(c => h("th", { title: `${c.name} (${c.id})` }, c.name)))),
                h("tbody", {}, secrets.map(sec => h(
                    "tr",
                    { class: sec.id === sel_id ? "sel" : "" },
                    h("th", { class: "rh st", title: sec.text, onclick: () => nav("secrets", sec.id) }, title_of("secrets", sec)),
                    chars.map(c =>
                    {
                        const on = c.knows.includes(sec.id);
                        return h("td", {}, h("button", {
                            class: "st",
                            role: "switch",
                            "aria-checked": String(on),
                            "aria-label": `${c.name} 知道 "${title_of("secrets", sec)}"`,
                            onclick: () => toggle(c, sec.id),
                        }, on ? svg("check") : null));
                    })
                )))
            ))
            : h("p", { class: "muted" }, "還沒有秘密")
    );
}

function secret_side(sec)
{
    const knowers = state.doc.chars.filter(c => c.knows.includes(sec.id));
    const pre = h("pre", { class: "prompt" });
    const update = () =>
    {
        const cur = state.doc.secrets.find(y => y.id === sec.id) ?? sec;
        pre.textContent = expand_refs(state.doc, cur.text);
    };
    update();
    set_side_refresh(update);
    return [side_card(
        `誰知道 (${knowers.length})`,
        h("div", { class: "stack" }, state.doc.chars.map(c =>
        {
            const on = c.knows.includes(sec.id);
            return h(
                "div",
                { class: "side-row" },
                h(
                    "label",
                    { class: "switch" },
                    h("input", {
                        type: "checkbox",
                        role: "switch",
                        checked: on,
                        onchange: () =>
                        {
                            save_field(`chars/${c.id}/knows`, on ? c.knows.filter(k => k !== sec.id) : [...c.knows, sec.id], 0);
                            render_app(true);
                        },
                    }),
                    h("span", { class: "title-s" }, c.name)
                ),
                on && c.guard ? h("div", { class: "body-s muted" }, c.guard) : null
            );
        })),
        h("div", { class: "body-s muted", style: "margin-top:16px" }, "進提示時的樣子:"),
        pre
    )];
}

export const secrets_view = {
    detail(item, wide)
    {
        if (!item && !wide)
        {
            return [secret_matrix(null)];
        }
        if (!item)
        {
            return null;
        }
        return render_item_cards("secrets", item, {
            extra_cards: wide ? [secret_matrix(item.id)] : [],
        });
    },
    side: secret_side,
};
