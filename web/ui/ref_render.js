// Reading-mode inline reference renderer ({{char:...}}, {{mob:...}}, {{region:...}}, {{id}}).
import { build_tag_maps, tokenize_tags } from "/src/core/tags.js";
import { goto_path, state } from "/web/core/client.js";
import { h } from "/web/core/dom.js";

export function render_rich_nodes(str)
{
    const maps = build_tag_maps(state.doc);
    return tokenize_tags(str).map(tok =>
    {
        if (tok.kind === "text")
        {
            return tok.text;
        }
        const map = maps.text_maps[tok.coll];
        if (!map || !map.has(tok.id))
        {
            return h("span", { class: "ref-pill missing", title: `引用不存在: ${tok.raw}` }, tok.raw);
        }
        return h("button", {
            type: "button",
            class: "ref-pill st",
            title: `${tok.raw} (點擊跳轉)`,
            onclick: e =>
            {
                e.preventDefault();
                e.stopPropagation();
                goto_path(`${tok.coll}/${tok.id}`);
            },
        }, map.get(tok.id));
    });
}

export function render_reading_box(value, multiline = false)
{
    const text = String(value ?? "");
    const cls = `reading-box${multiline ? " multiline" : ""}`;
    if (!text)
    {
        return h("div", { class: `${cls} reading-empty` }, "(空白)");
    }
    return h("div", { class: cls }, ...render_rich_nodes(text));
}

export function render_reading_lines(lines)
{
    if (!lines?.length)
    {
        return h("div", { class: "reading-box reading-empty" }, "(空白)");
    }
    return h(
        "div",
        { class: "stack" },
        lines.map(line => h("div", { class: "reading-box reading-line" }, ...(line ? render_rich_nodes(line) : [h("span", { class: "muted" }, "(空白)")])))
    );
}
