// Pure path resolution helpers shared across core, CLI, and web modules.

export class OpError extends Error
{
    constructor(msg, errors = [])
    {
        super(msg);
        this.errors = errors;
    }
}

export function is_obj(v)
{
    return v !== null && typeof v === "object" && !Array.isArray(v);
}

export function split_path(p)
{
    if (Array.isArray(p))
    {
        return p;
    }
    return String(p).split("/").filter(Boolean);
}

function index_in(arr, seg)
{
    const idx = arr.findIndex(x => (is_obj(x) ? x.id === seg : x === seg));
    if (idx >= 0)
    {
        return idx;
    }
    if (/^\d+$/.test(seg) && +seg < arr.length)
    {
        return +seg;
    }
    return -1;
}

export function locate(doc, path)
{
    const segs = split_path(path);
    if (!segs.length)
    {
        throw new OpError("路徑不可為空");
    }
    let cur = doc;
    for (let i = 0; i < segs.length; i++)
    {
        const seg = segs[i];
        let key;
        if (Array.isArray(cur))
        {
            key = index_in(cur, seg);
            if (key < 0)
            {
                throw new OpError(`找不到 ${segs.slice(0, i + 1).join("/")}`);
            }
        }
        else if (is_obj(cur))
        {
            key = seg;
            if (!(seg in cur) && i < segs.length - 1)
            {
                throw new OpError(`找不到 ${segs.slice(0, i + 1).join("/")}`);
            }
        }
        else
        {
            throw new OpError(`${segs.slice(0, i).join("/")} 不是容器`);
        }
        if (i === segs.length - 1)
        {
            return { parent: cur, key, value: cur[key], segs };
        }
        cur = cur[key];
    }
}

export function get_at(doc, path)
{
    return split_path(path).length ? locate(doc, path).value : doc;
}

export function ids_of(doc, coll)
{
    return (doc[coll] ?? []).map(x => (is_obj(x) ? x.id : x));
}
