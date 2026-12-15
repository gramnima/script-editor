// Inline {{ reference picker popup for inputs marked with data-tags.
import { tag_of } from "/src/core/tags.js";
import { state } from "/web/core/client.js";
import { $, h } from "/web/core/dom.js";

const TM = { el: null, at: 0, idx: 0, opts: [] };

function tag_options(query)
{
    const doc = state.doc;
    const ql = query.trim().toLowerCase();
    return [
        ...doc.regions.map(p => ({ tag: tag_of("regions", p.id), label: p.id, kind: "區域" })),
        ...doc.chars.map(c => ({ tag: tag_of("chars", c.id), label: c.name, kind: "角色" })),
        ...doc.mobs.map(m => ({ tag: tag_of("mobs", m.id), label: m.name, kind: "生物" })),
        ...doc.numbers.map(n => ({ tag: tag_of("numbers", n.id), label: `${n.value} ${n.unit}`.trim(), kind: "數字" })),
    ].filter(opt => !ql || (opt.tag + opt.label).toLowerCase().includes(ql)).slice(0, 8);
}

function ensure_menu()
{
    return $("#tagmenu") ?? document.body.appendChild(h("div", { id: "tagmenu", class: "tagmenu", role: "listbox" }));
}

function close_tags()
{
    TM.el = null;
    $("#tagmenu")?.remove();
}

function paint_tags()
{
    const menu = ensure_menu();
    menu.replaceChildren(...TM.opts.map((opt, i) => h("button", {
        type: "button",
        role: "option",
        class: i === TM.idx ? "st on" : "st",
        "aria-selected": String(i === TM.idx),
        onmousedown: e =>
        {
            e.preventDefault();
            TM.idx = i;
            pick_tag();
        },
    }, h("span", { class: "label-l" }, opt.label), h("span", { class: "body-s muted" }, `${opt.kind} ${opt.tag}`))));
    const rect = TM.el.getBoundingClientRect();
    Object.assign(menu.style, {
        left: `${rect.left}px`,
        top: `${rect.bottom + 4}px`,
        minWidth: `${Math.min(rect.width, 320)}px`,
    });
}

function pick_tag()
{
    const el = TM.el;
    const opt = TM.opts[TM.idx];
    if (!el || !opt)
    {
        close_tags();
        return;
    }
    const end = el.selectionStart;
    const val = el.value;
    el.value = val.slice(0, TM.at) + opt.tag + val.slice(end);
    el.selectionStart = el.selectionEnd = TM.at + opt.tag.length;
    close_tags();
    el.dispatchEvent(new Event("input", { bubbles: true }));
}

export function init_tags_menu()
{
    document.addEventListener("input", e =>
    {
        const el = e.target;
        if (!el.matches?.("[data-tags]"))
        {
            return;
        }
        const match = /\{\{([^{}\n]*)$/.exec(el.value.slice(0, el.selectionStart));
        if (!match || !(TM.opts = tag_options(match[1])).length)
        {
            close_tags();
            return;
        }
        if (TM.el !== el || TM.at !== match.index)
        {
            TM.idx = 0;
        }
        TM.el = el;
        TM.at = match.index;
        TM.idx = Math.min(TM.idx, TM.opts.length - 1);
        paint_tags();
    });

    document.addEventListener("keydown", e =>
    {
        if (!TM.el || e.target !== TM.el || e.isComposing)
        {
            return;
        }
        if (e.key === "ArrowDown" || e.key === "ArrowUp")
        {
            TM.idx = (TM.idx + (e.key === "ArrowDown" ? 1 : -1) + TM.opts.length) % TM.opts.length;
            paint_tags();
        }
        else if (e.key === "Enter" || e.key === "Tab")
        {
            pick_tag();
        }
        else if (e.key === "Escape")
        {
            close_tags();
        }
        else
        {
            return;
        }
        e.preventDefault();
        e.stopPropagation();
    }, true);

    document.addEventListener("focusout", e =>
    {
        if (e.target === TM.el)
        {
            close_tags();
        }
    });
}
