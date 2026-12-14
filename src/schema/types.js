// Pure schema field builders and structural introspection helpers.

export const text = (label, opts = {}) => ({ type: "text", label, ...opts });
export const long = (label, opts = {}) => ({ type: "longtext", label, ...opts });
export const tags = (label, opts = {}) => ({ type: "tags", label, ...opts });
export const lines = (label, opts = {}) => ({ type: "lines", label, ...opts });
export const select = (label, options, opts = {}) => ({ type: "select", label, options, ...opts });
export const ref = (label, to, opts = {}) => ({ type: "ref", label, to, ...opts });
export const refs = (label, to, opts = {}) => ({ type: "refs", label, to, ...opts });
export const num = (label, opts = {}) => ({ type: "number", label, ...opts });
export const bool = (label, opts = {}) => ({ type: "bool", label, ...opts });
export const stats = (label, opts = {}) => ({ type: "stats", label, ...opts });
export const stance = (label, opts = {}) => ({ type: "stance", label, ...opts });
export const id = (opts = {}) => ({ type: "id", label: "ID", ...opts });
export const obj = (fields, opts = {}) => ({ type: "object", fields, ...opts });
export const list = (label, item, opts = {}) => ({ type: "list", label, item, ...opts });

export function schema_at(root, segs)
{
    let node = root;
    for (const seg of segs)
    {
        if (!node)
        {
            return null;
        }
        if (node.type === "object")
        {
            node = node.fields[seg];
        }
        else if (node.type === "list")
        {
            node = node.item;
        }
        else if (node.type === "stats" || node.type === "stance")
        {
            node = { type: "int", label: seg, min: node.min, max: node.max };
        }
        else if (node.type === "tags" || node.type === "lines" || node.type === "refs")
        {
            node = { type: "text", label: seg };
        }
        else
        {
            return null;
        }
    }
    return node;
}

export function default_for(node, doc, stat_default = 0)
{
    switch (node.type)
    {
        case "object":
        {
            const entries = Object.entries(node.fields).map(([k, f]) => [k, default_for(f, doc, stat_default)]);
            return Object.fromEntries(entries);
        }
        case "list":
        case "tags":
        case "lines":
        case "refs":
            return [];
        case "int":
            return node.default ?? node.min ?? 0;
        case "number":
            return node.default ?? 0;
        case "bool":
            return false;
        case "select":
            return node.options[0];
        case "ref":
        {
            if (node.optional)
            {
                return "";
            }
            const first = doc?.[node.to]?.[0];
            return (first && typeof first === "object" ? first.id : first) ?? "";
        }
        case "stats":
        {
            const keys = doc?.[node.keys_from] ?? [];
            return Object.fromEntries(keys.map(a => [a.id, stat_default]));
        }
        case "stance":
        {
            const keys = doc?.[node.keys_from] ?? [];
            return Object.fromEntries(keys.map(a => [a.id, 0]));
        }
        default:
            return node.default ?? "";
    }
}

export function ref_fields(root, target)
{
    const out = [];
    function scan_object(coll, fields, steps)
    {
        for (const [field, def] of Object.entries(fields))
        {
            if ((def.type === "ref" || def.type === "refs") && def.to === target)
            {
                out.push({ coll, steps, field, kind: def.type, optional: !!def.optional });
            }
            else if ((def.type === "stats" || def.type === "stance") && def.keys_from === target)
            {
                out.push({ coll, steps, field, kind: "keys", optional: false });
            }
            else if (def.type === "object")
            {
                scan_object(coll, def.fields, [...steps, { kind: "obj", key: field }]);
            }
            else if (def.type === "list" && def.item.type === "object")
            {
                scan_object(coll, def.item.fields, [...steps, { kind: "list", key: field }]);
            }
        }
    }
    for (const [coll, list_node] of Object.entries(root.fields))
    {
        if (list_node.item.type === "object")
        {
            scan_object(coll, list_node.item.fields, []);
        }
    }
    return out;
}

export function describe_schema(node)
{
    if (node.type === "object")
    {
        return Object.fromEntries(Object.entries(node.fields).map(([k, f]) => [k, describe_schema(f)]));
    }
    if (node.type === "list")
    {
        return [describe_schema(node.item)];
    }
    let summary = node.type;
    if (node.options)
    {
        summary += `(${node.options.join("|")})`;
    }
    if (node.to)
    {
        summary += `->${node.to}${node.optional ? "?" : ""}`;
    }
    if (node.keys_from)
    {
        summary += `{${node.keys_from}: ${node.min}..${node.max}}`;
    }
    if (node.min !== undefined && node.type === "int")
    {
        summary += ` ${node.min}..${node.max}`;
    }
    if (node.prompt === false)
    {
        summary += " [no-prompt]";
    }
    return `${summary} - ${node.label}${node.hint ? ": " + node.hint : ""}`;
}
