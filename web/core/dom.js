// DOM, SVG, dialog, and snackbar primitives.
import { ICONS } from "/web/icons.js";

const SVG_NS = "http://www.w3.org/2000/svg";

export function $(sel)
{
    return document.querySelector(sel);
}

export function svg(name)
{
    const tpl = document.createElement("template");
    tpl.innerHTML = `<svg class="i" viewBox="0 -960 960 960" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
    return tpl.content.firstChild;
}

export function h(tag, attrs = {}, ...kids)
{
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs))
    {
        if (v === false || v == null)
        {
            continue;
        }
        if (k.startsWith("on"))
        {
            el.addEventListener(k.slice(2), v);
        }
        else if (k === "class")
        {
            el.className = v;
        }
        else if (k === "value")
        {
            el.value = v;
        }
        else if (k === "checked")
        {
            el.checked = v;
        }
        else
        {
            el.setAttribute(k, v === true ? "" : v);
        }
    }
    for (const child of kids.flat(Infinity))
    {
        if (child != null && child !== false)
        {
            el.append(child instanceof Node ? child : String(child));
        }
    }
    return el;
}

export function s(tag, attrs = {}, ...kids)
{
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs))
    {
        if (v == null || v === false)
        {
            continue;
        }
        if (k.startsWith("on"))
        {
            el.addEventListener(k.slice(2), v);
        }
        else
        {
            el.setAttribute(k, v);
        }
    }
    for (const child of kids.flat(Infinity))
    {
        if (child != null && child !== false)
        {
            el.append(child instanceof Node ? child : String(child));
        }
    }
    return el;
}

export function icon_btn(name, title, onclick, cls = "")
{
    return h("button", { class: `icon-btn st ${cls}`, title, "aria-label": title, onclick }, svg(name));
}

let snack_timer = null;

export function snack(msg)
{
    const el = $("#snack");
    el.textContent = msg;
    el.classList.add("show");
    clearTimeout(snack_timer);
    snack_timer = setTimeout(() => el.classList.remove("show"), 4000);
}

export function dialog(title, body, actions)
{
    const dlg = $("#dlg");
    dlg.replaceChildren(
        h("h2", {}, title),
        body ?? "",
        h("div", { class: "actions" }, actions.map(a =>
            h("button", { class: `btn st ${a.cls ?? "text"}`, onclick: () => dlg.close(a.value) }, a.label)
        ))
    );
    dlg.returnValue = "";
    dlg.showModal();
    return new Promise(resolve =>
    {
        dlg.onclose = () => resolve(dlg.returnValue || null);
    });
}

export async function ask_text(title, label, init = "")
{
    const inp = h("input", {
        value: init,
        onkeydown: e =>
        {
            if (e.key === "Enter" && !e.isComposing)
            {
                $("#dlg").close("ok");
            }
        },
    });
    const wait = dialog(
        title,
        h("label", { class: "tf" }, h("span", { class: "lab" }, label), inp),
        [{ label: "取消", value: "" }, { label: "確定", value: "ok", cls: "filled" }]
    );
    inp.focus();
    inp.select();
    return (await wait) === "ok" ? inp.value.trim() : null;
}
