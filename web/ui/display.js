// Shared display title, subtitle, and avatar helpers for collection items.
import { expand_refs } from "/src/core/tags.js";
import { ROOT } from "/src/schema/world.js";
import { state } from "/web/core/client.js";

export const NO_AVATAR = new Set(["rels", "routes"]);

export function char_name(id)
{
    return state.doc.chars.find(c => c.id === id)?.name ?? id;
}

export function title_of(coll, item)
{
    if (coll === "rels")
    {
        return `${char_name(item.from)} ${item.dir === "two" ? "⇄" : "→"} ${char_name(item.to)}`;
    }
    if (coll === "routes")
    {
        return `${item.from} → ${item.to}`;
    }
    const title_key = ROOT.fields[coll].item.title;
    return (title_key && item[title_key]) || item.id;
}

export function sub_of(coll, item)
{
    let raw = "";
    switch (coll)
    {
        case "rels":
            raw = item.text || "(未填)";
            break;
        case "routes":
            raw = `跨區 ${item.dist} hr${item.note ? ` · ${item.note}` : ""}`;
            break;
        case "lore":
            raw = item.keys.length ? `觸發: ${item.keys.join(", ")}` : "常駐";
            break;
        case "secrets":
            raw = item.text;
            break;
        case "numbers":
            raw = `{{${item.id}}} = ${item.value} ${item.unit}`;
            break;
        case "chars":
            raw = `${item.role} · ${item.region || "(無固定)"}`;
            break;
        case "items":
            raw = `${item.kind} · 重量 ${item.weight}${item.slot ? ` · ${item.slot}` : ""}`;
            break;
        case "scenes":
            raw = `${item.region} · ${item.people.map(char_name).join(", ") || "尚未選人物"}`;
            break;
        default:
        {
            const sub_key = ROOT.fields[coll].item.subtitle;
            raw = sub_key ? item[sub_key] : "";
            break;
        }
    }
    return state.mode === "reading" && coll !== "numbers" ? expand_refs(state.doc, raw) : raw;
}

export function avatar_of(coll, item)
{
    return (item.code || title_of(coll, item)).slice(0, 2);
}
