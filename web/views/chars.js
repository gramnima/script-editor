// Character detail groups, inline relationships, and offline prompt preview.
import { build_prompt } from "/src/core/prompt.js";
import { nav, nav_edge, render_app, run_structural, set_side_refresh, state } from "/web/core/client.js";
import { h, snack, svg } from "/web/core/dom.js";
import { avatar_of, char_name, title_of } from "/web/ui/display.js";
import { radar_of } from "/web/ui/graph.js";
import { render_item_cards, side_card } from "/web/views/list_view.js";

const CHAR_GROUPS = [
    ["基本", ["code", "name", "role", "place", "summary"]],
    ["角色卡 (給 LLM)", ["persona", "voice"]],
    ["立場", ["stance"]],
    ["能力", ["stats", "@radar"]],
    ["系統基礎屬性", ["sys"]],
    ["秘密", ["knows", "guard"]],
    ["關係", ["@rels"]],
    ["設計備註", ["dev_notes"]],
];

function rels_of(ch)
{
    const rows = state.doc.rels.filter(r => r.from === ch.id || r.to === ch.id).map(r =>
    {
        const other = r.from === ch.id ? r.to : r.from;
        const outgoing = r.from === ch.id;
        const txt = outgoing ? r.text : (r.dir === "two" ? (r.back || r.text) : r.text);
        const arrow = r.dir === "two" ? "⇄" : outgoing ? "→" : "←";
        const other_char = state.doc.chars.find(x => x.id === other) ?? { id: other };
        return h(
            "div",
            { class: "rel-row st", onclick: () => nav_edge("rels", r, ch.id) },
            h("span", { class: "avatar" }, avatar_of("chars", other_char)),
            h("div", { class: "grow" }, h("div", { class: "title-s" }, `${arrow} ${char_name(other)}`), h("div", { class: "body-s muted" }, txt || "(未填)"))
        );
    });
    return h(
        "div",
        { class: "wide stack" },
        rows.length ? rows : h("span", { class: "muted" }, "沒有關係"),
        h("div", {}, h("button", {
            class: "btn tonal has-icon st",
            onclick: async () =>
            {
                const to = state.doc.chars.find(x => x.id !== ch.id)?.id ?? ch.id;
                const res = await run_structural({ op: "add", path: "rels", value: { from: ch.id, to, dir: "two" } });
                if (res)
                {
                    nav("rels", `${ch.id}/${res.id}`);
                }
            },
        }, svg("add"), "新增關係"))
    );
}

function prompt_view(ch)
{
    const out = h("div", { class: "stack" });
    const pre = h("pre", { class: "prompt" });
    const meta = h("div", { class: "row" });
    const cmd = h("code", { class: "cmd" });

    function update()
    {
        const res = build_prompt(state.doc, ch.id, { context: state.ctx, scene_id: state.scene });
        pre.textContent = res.text;
        meta.replaceChildren(
            h("span", { class: "label-l" }, `${res.text.length} 字`),
            h("span", { class: "body-s muted" }, `lore ${res.used.lore.length}/${state.doc.lore.length}`),
            ...res.used.lore.filter(x => x.hit === "keyed").map(x =>
                h("span", { class: "chip filter", "aria-pressed": "true" }, `觸發: ${title_of("lore", state.doc.lore.find(l => l.id === x.id))}`)
            ),
            h("span", { class: "body-s muted" }, `秘密 ${res.used.secrets.length}`),
            res.missing.length ? h("span", { class: "body-s", style: "color:var(--md-sys-color-error)" }, `未定義的引用: ${res.missing.join(", ")}`) : "",
            h("span", { style: "flex:1" }),
            h("button", {
                class: "btn tonal has-icon st",
                onclick: () =>
                {
                    navigator.clipboard?.writeText(res.text);
                    snack("已複製提示");
                },
            }, svg("content_copy"), "複製")
        );
        cmd.textContent = `cast prompt ${ch.id}${state.ctx ? ` --context ${JSON.stringify(state.ctx)}` : ""}${state.scene ? ` --scene ${state.scene}` : ""}`;
    }

    update();
    set_side_refresh(update);
    const keyed = state.doc.lore.filter(l => l.keys.length);
    out.append(
        h("label", { class: "tf" }, h("span", { class: "lab" }, "當下場景"), h("select", {
            value: state.scene,
            onchange: e => { state.scene = e.target.value; update(); },
        }, h("option", { value: "" }, "不指定場景"), ...state.doc.scenes.map(x => h("option", { value: x.id }, x.title)))),
        h("label", { class: "tf" }, h("span", { class: "lab" }, "模擬對話內容 (觸發有關鍵字的 lore)"), h("input", {
            value: state.ctx,
            "data-fk": "ctx",
            placeholder: keyed.length ? `關鍵字: ${keyed.flatMap(l => l.keys).join(", ")}` : "目前沒有設定關鍵字的 lore",
            oninput: e => { state.ctx = e.target.value; update(); },
        })),
        meta,
        pre,
        h("div", { class: "body-s muted" }, "離線對戲 CLI 使用同一個 builder:"),
        cmd
    );
    return out;
}

export const chars_view = {
    detail(item, wide)
    {
        const groups = CHAR_GROUPS.map(([title, keys]) => [
            title,
            wide ? keys.filter(k => k !== "@radar") : keys,
        ]);
        return render_item_cards("chars", item, {
            groups,
            special_cell: (key, coll_node, _base, ch) =>
            {
                if (key === "@rels")
                {
                    return rels_of(ch);
                }
                if (key === "@radar")
                {
                    return radar_of(coll_node, ch);
                }
                return undefined;
            },
            tabs: wide ? null : ch =>
            {
                const tab_bar = h("div", { class: "tabs", role: "tablist" }, [["card", "角色卡"], ["prompt", "提示預覽"]].map(([k, label]) =>
                    h("button", {
                        class: "tab st",
                        role: "tab",
                        "aria-selected": String(state.tab === k),
                        onclick: () => { state.tab = k; render_app(true); },
                    }, label)
                ));
                if (state.tab === "prompt")
                {
                    return [tab_bar, prompt_view(ch)];
                }
                return null;
            },
        });
    },
    side(item)
    {
        return [side_card("提示預覽", prompt_view(item))];
    },
};
