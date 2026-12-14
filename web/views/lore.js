// Lore keyword trigger test and expanded prompt preview side panel.
import { lore_hit } from "/src/core/prompt.js";
import { expand_refs } from "/src/core/tags.js";
import { set_side_refresh, state } from "/web/core/client.js";
import { h } from "/web/core/dom.js";
import { side_card } from "/web/views/list_view.js";

function lore_side(entry)
{
    const status = h("div", { class: "row" });
    const pre = h("pre", { class: "prompt" });

    function update()
    {
        const cur = state.doc.lore.find(y => y.id === entry.id) ?? entry;
        const hit = lore_hit(cur, state.ctx);
        const label = hit === "always"
            ? "常駐: 每次都放進提示"
            : hit
                ? "命中: 這段對話會放進提示"
                : "未命中: 不會放進提示";
        status.replaceChildren(h("span", { class: "chip filter", "aria-pressed": String(!!hit) }, label));
        pre.textContent = `### ${cur.title}\n${expand_refs(state.doc, cur.text)}`;
    }

    update();
    set_side_refresh(update);
    return [side_card(
        "觸發測試",
        h("label", { class: "tf" }, h("span", { class: "lab" }, "模擬對話內容"), h("input", {
            value: state.ctx,
            "data-fk": "ctx",
            placeholder: entry.keys.length ? `關鍵字: ${entry.keys.join(", ")}` : "沒有關鍵字, 永遠常駐",
            oninput: e => { state.ctx = e.target.value; update(); },
        })),
        status,
        h("div", { class: "body-s muted" }, "放進提示時的樣子:"),
        pre
    )];
}

export const lore_view = {
    side: lore_side,
};
