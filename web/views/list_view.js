// Shared list-detail cards, rename dialog, and cascade delete confirmation.
import { refs_to } from "/src/core/refs.js";
import { ROOT } from "/src/schema/world.js";
import { EDGE_TARGETS, nav, run_structural, state } from "/web/core/client.js";
import { ask_text, dialog, h, icon_btn, snack } from "/web/core/dom.js";
import { avatar_of, NO_AVATAR, sub_of, title_of } from "/web/ui/display.js";
import { render_field } from "/web/ui/fields.js";

export function side_card(title, ...kids)
{
    return h("section", { class: "card" }, h("h3", {}, title), ...kids);
}

export async function rename_item(coll, id)
{
    const to = await ask_text("改 id", `新的 id (英數, _, -). 所有引用 ${coll}/${id} 的地方會一起更新`, id);
    if (!to || to === id)
    {
        return;
    }
    if (await run_structural({ op: "mv", path: `${coll}/${id}`, to }))
    {
        nav(coll, EDGE_TARGETS[coll] ? `${state.sel}/${to}` : to);
    }
}

export async function remove_item(coll, item)
{
    const used = refs_to(state.doc, coll, item.id);
    const body = h(
        "div",
        {},
        h("p", {}, `刪除 "${title_of(coll, item)}"? 可用右上角復原.`),
        used.length
            ? h(
                "div",
                {},
                h("p", { class: "muted" }, "以下引用會一併清除 (關係整筆刪掉; 文字裡的 {{...}} 換成純文字):"),
                h("div", { class: "err-list" }, used.map(u => h("code", {}, u.path)))
            )
            : null
    );
    const ans = await dialog("刪除", body, [{ label: "取消", value: "" }, { label: "刪除", value: "ok", cls: "filled" }]);
    if (ans !== "ok")
    {
        return;
    }
    if (await run_structural({ op: "rm", path: `${coll}/${item.id}`, cascade: true }))
    {
        nav(coll, EDGE_TARGETS[coll] ? state.sel : null);
    }
}

export function render_item_cards(coll, item, { groups = null, special_cell = null, tabs = null, extra_cards = [] } = {})
{
    const coll_node = ROOT.fields[coll];
    const base = `${coll}/${item.id}`;

    const head = h(
        "div",
        { class: "dhead" },
        NO_AVATAR.has(coll) ? null : h("span", { class: "avatar" }, avatar_of(coll, item)),
        h(
            "div",
            { class: "grow" },
            h("div", { class: "headline-s" }, title_of(coll, item)),
            h(
                "div",
                { class: "row" },
                h("button", {
                    class: "id-chip st",
                    title: "改 id (會更新所有引用)",
                    onclick: () => rename_item(coll, item.id),
                }, item.id),
                h("span", { class: "body-s muted" }, sub_of(coll, item))
            )
        ),
        icon_btn("content_copy", "複製 CLI 路徑", () =>
        {
            navigator.clipboard?.writeText(base);
            snack(`已複製: ${base}`);
        }),
        icon_btn("delete", "刪除", () => remove_item(coll, item))
    );

    const out = [head];
    if (tabs)
    {
        const { bar, body } = tabs(item);
        if (bar)
        {
            out.push(bar);
        }
        if (body)
        {
            return [...out, body];
        }
    }

    const active_groups = groups ?? [["", Object.keys(coll_node.item.fields).filter(k => k !== "id")]];
    for (const [title, keys] of active_groups)
    {
        const cell = key =>
        {
            if (special_cell)
            {
                const custom = special_cell(key, coll_node, base, item);
                if (custom !== undefined)
                {
                    return custom;
                }
            }
            return render_field(coll_node.item.fields[key], `${base}/${key}`, item[key]);
        };
        const has_radar = keys.some(k => k === "@radar" || k === "@sys_radar");
        out.push(h(
            "section",
            { class: "card" },
            title ? h("h3", {}, title) : null,
            h("div", { class: `grid ${has_radar ? "radar-grid" : ""}` }, keys.map(cell))
        ));
    }

    return [...out, ...extra_cards];
}
