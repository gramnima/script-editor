// Numbers side panel showing all references via core refs_to.
import { get_at } from "/src/core/path.js";
import { refs_to } from "/src/core/refs.js";
import { expand_refs } from "/src/core/tags.js";
import { goto_path, state } from "/web/core/client.js";
import { h } from "/web/core/dom.js";
import { side_card } from "/web/views/list_view.js";

function number_side(item)
{
    const tag = `{{${item.id}}}`;
    const hits = refs_to(state.doc, "numbers", item.id).map(ref =>
    {
        const raw = String(get_at(state.doc, ref.path) ?? "");
        const idx = raw.indexOf("{{");
        const snip = idx >= 0 ? raw.slice(Math.max(0, idx - 24), idx + tag.length + 24) : raw.slice(0, 48);
        return { path: ref.path, preview: expand_refs(state.doc, snip) };
    });

    return [side_card(
        `引用處 (${hits.length})`,
        h("p", { class: "hint body-s muted" }, `文字中寫 ${tag} 會換成 ${item.value} ${item.unit}`),
        hits.length
            ? h("div", { class: "stack" }, hits.map(u => h("button", {
                class: "rel-row st",
                style: "border:0;background:none;text-align:left;flex-direction:column;align-items:flex-start;font:inherit",
                onclick: () => goto_path(u.path),
            }, h("code", { class: "body-s muted" }, u.path), h("span", {}, `...${u.preview}...`))))
            : h("p", { class: "muted" }, "還沒有地方用到")
    )];
}

export const numbers_view = {
    side: number_side,
};
