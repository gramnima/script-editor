// Shared display title, subtitle, and avatar helpers for collection items.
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
    switch (coll)
    {
        case "rels":
            return item.text || "(未填)";
        case "routes":
            return `距離 ${item.dist}${item.note ? ` · ${item.note}` : ""}`;
        case "lore":
            return item.keys.length ? `觸發: ${item.keys.join(", ")}` : "常駐";
        case "secrets":
            return item.text;
        case "numbers":
            return `{{${item.id}}} = ${item.value} ${item.unit}`;
        case "chars":
            return `${item.role} · ${item.place || "(無固定)"}`;
        case "items":
            return `${item.kind} · 重量 ${item.weight}${item.slot ? ` · ${item.slot}` : ""}`;
        case "scenes":
            return `${item.place} · ${item.people.map(char_name).join(", ") || "尚未選人物"}`;
        default:
        {
            const sub_key = ROOT.fields[coll].item.subtitle;
            return sub_key ? item[sub_key] : "";
        }
    }
}

export function avatar_of(coll, item)
{
    return (item.code || title_of(coll, item)).slice(0, 2);
}
