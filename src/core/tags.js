// Unified Map<k, v> lookup and {{...}} tag expansion / rewriting across world collections.
import { ROOT } from "../schema/world.js";
import { is_obj } from "./path.js";

const TAG_PREFIX = { numbers: "", regions: "region", chars: "char", mobs: "mob" };
const KIND_COLL = { region: "regions", char: "chars", mob: "mobs" };
const TAG_RE = /\{\{\s*(?:(region|char|mob)\s*:\s*([^{}]+?)|([A-Za-z0-9_-]+))\s*\}\}/g;

export function tag_of(coll, id)
{
    const prefix = TAG_PREFIX[coll] ? `${TAG_PREFIX[coll]}:` : "";
    return `{{${prefix}${id}}}`;
}

export function plain_of(coll, item)
{
    if (coll === "chars" || coll === "mobs")
    {
        return item.name;
    }
    if (coll === "regions")
    {
        return item.id;
    }
    if (coll === "numbers")
    {
        return String(item.value);
    }
    return String(item);
}

export function build_tag_maps(doc)
{
    const text_maps = {};
    for (const coll of Object.keys(TAG_PREFIX))
    {
        const map = new Map();
        for (const item of doc[coll] ?? [])
        {
            map.set(item.id, plain_of(coll, item));
        }
        text_maps[coll] = map;
    }
    const number_values = new Map();
    for (const item of doc.numbers ?? [])
    {
        number_values.set(item.id, item.value);
    }
    return { text_maps, number_values };
}

export function map_tags(str, fn)
{
    return str.replace(TAG_RE, (match, kind, named_id, num_id) =>
    {
        const coll = kind ? KIND_COLL[kind] : "numbers";
        const id = kind ? named_id : num_id;
        return fn(coll, id, match) ?? match;
    });
}

export function tokenize_tags(str)
{
    const tokens = [];
    const text = String(str ?? "");
    let last_idx = 0;
    TAG_RE.lastIndex = 0;
    let match;
    while ((match = TAG_RE.exec(text)) !== null)
    {
        if (match.index > last_idx)
        {
            tokens.push({ kind: "text", text: text.slice(last_idx, match.index) });
        }
        const [, kind, named_id, num_id] = match;
        tokens.push({
            kind: "tag",
            coll: kind ? KIND_COLL[kind] : "numbers",
            id: kind ? named_id : num_id,
            raw: match[0],
        });
        last_idx = match.index + match[0].length;
    }
    if (last_idx < text.length)
    {
        tokens.push({ kind: "text", text: text.slice(last_idx) });
    }
    return tokens;
}

export function expand_refs(doc, str, missing = new Set(), maps = build_tag_maps(doc))
{
    return map_tags(str, (coll, id, match) =>
    {
        const map = maps.text_maps[coll];
        if (!map || !map.has(id))
        {
            missing.add(match);
            return match;
        }
        return map.get(id);
    });
}

export function resolve_number(doc, raw, number_map = null)
{
    if (typeof raw === "number")
    {
        return Number.isFinite(raw) ? raw : null;
    }
    if (typeof raw !== "string")
    {
        return null;
    }
    const trimmed = raw.trim();
    if (!trimmed)
    {
        return null;
    }
    const map = number_map ?? build_tag_maps(doc).number_values;
    let invalid = false;
    const expanded = map_tags(trimmed, (coll, id) =>
    {
        if (coll !== "numbers" || !map.has(id))
        {
            invalid = true;
            return "";
        }
        return String(map.get(id));
    });
    if (invalid || /\{\{|\}\}/.test(expanded))
    {
        return null;
    }
    const parsed = Number(expanded);
    return Number.isFinite(parsed) ? parsed : null;
}

export function each_string(doc, fn)
{
    function visit(container, key, path)
    {
        const val = container[key];
        if (typeof val === "string")
        {
            const next = fn(val, path);
            if (next !== val)
            {
                container[key] = next;
            }
            return;
        }
        if (Array.isArray(val))
        {
            val.forEach((item, idx) =>
            {
                const seg = is_obj(item) && typeof item.id === "string" ? item.id : idx;
                visit(val, idx, `${path}/${seg}`);
            });
            return;
        }
        if (is_obj(val))
        {
            for (const sub_key of Object.keys(val))
            {
                if (sub_key !== "id")
                {
                    visit(val, sub_key, `${path}/${sub_key}`);
                }
            }
        }
    }
    for (const coll of Object.keys(ROOT.fields))
    {
        if (coll in doc)
        {
            visit(doc, coll, coll);
        }
    }
}

export function retag_doc(doc, coll, id, replacement_fn)
{
    each_string(doc, s => map_tags(s, (c, target_id) =>
    {
        if (c === coll && target_id === id)
        {
            return replacement_fn();
        }
        return undefined;
    }));
}

export function is_tag_coll(coll)
{
    return coll in TAG_PREFIX;
}
