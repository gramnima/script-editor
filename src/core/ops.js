// State mutation operations (set, patch, add, rm, mv, reorder) with validation guard.
import { ID_RE, STAT_DEFAULT, world_default_for, world_schema_at } from "../schema/world.js";
import { get_at, ids_of, is_obj, locate, OpError, split_path } from "./path.js";
import { drop_refs, fill_axis_key, refs_to, rename_refs } from "./refs.js";
import { validate_doc } from "./validate.js";

function new_id()
{
    return Math.random().toString(36).slice(2, 9);
}

export function apply_op(doc, op)
{
    const segs = split_path(op.path);
    switch (op.op)
    {
        case "set":
        {
            const { parent, key } = locate(doc, segs);
            if (segs.length === 1)
            {
                throw new OpError("不能整個覆蓋集合; 用 add / rm");
            }
            if (is_obj(parent[key]) && "id" in parent[key] && is_obj(op.value) && op.value.id !== parent[key].id)
            {
                throw new OpError("改 id 請用 mv (會更新引用)");
            }
            if (key === "id" && op.value !== parent.id)
            {
                throw new OpError("改 id 請用 mv (會更新引用)");
            }
            parent[key] = op.value;
            return { path: segs.join("/") };
        }
        case "patch":
        {
            const { value } = locate(doc, segs);
            if (!is_obj(value) || !is_obj(op.value))
            {
                throw new OpError("patch 的目標與值都要是物件");
            }
            if ("id" in op.value && op.value.id !== value.id)
            {
                throw new OpError("改 id 請用 mv (會更新引用)");
            }
            Object.assign(value, op.value);
            return { path: segs.join("/") };
        }
        case "add":
        {
            const arr = get_at(doc, segs);
            const node = world_schema_at(segs);
            if (!Array.isArray(arr) || !node || node.type !== "list")
            {
                throw new OpError(`${segs.join("/")} 不是清單`);
            }
            let item;
            if (node.item.type === "object")
            {
                const val = segs[0] === "regions" && typeof op.value === "string" ? { id: op.value } : op.value;
                item = { ...world_default_for(node.item, doc), ...(is_obj(val) ? val : {}) };
                if (!item.id)
                {
                    do
                    {
                        item.id = new_id();
                    }
                    while (ids_of({ x: arr }, "x").includes(item.id));
                }
            }
            else
            {
                item = op.value ?? world_default_for(node.item, doc);
            }
            const at = Number.isInteger(op.at) ? op.at : arr.length;
            arr.splice(at, 0, item);
            if (segs.length === 1 && is_obj(item))
            {
                fill_axis_key(doc, segs[0], item.id, STAT_DEFAULT);
            }
            const item_id = is_obj(item) ? item.id : item;
            return { path: `${segs.join("/")}/${item_id}`, id: item_id };
        }
        case "rm":
        {
            const { parent, key, value } = locate(doc, segs);
            if (Array.isArray(parent))
            {
                if (segs.length === 2)
                {
                    const id = is_obj(value) ? value.id : value;
                    const used = refs_to(doc, segs[0], id);
                    if (used.length && !op.cascade)
                    {
                        throw new OpError(
                            "仍被引用 (加 cascade 一併清除)",
                            used.map(u => ({ path: u.path, msg: "引用中" }))
                        );
                    }
                    parent.splice(key, 1);
                    drop_refs(doc, segs[0], id, value);
                }
                else
                {
                    parent.splice(key, 1);
                }
            }
            else
            {
                if (world_schema_at(segs.slice(0, -1))?.type === "object")
                {
                    throw new OpError("欄位不能刪; 用 set 清空");
                }
                delete parent[key];
            }
            return { path: segs.slice(0, -1).join("/") };
        }
        case "mv":
        {
            if (segs.length !== 2)
            {
                throw new OpError("mv 只用在頂層集合的項目: <集合>/<id>");
            }
            const to = String(op.to ?? "");
            if (!to)
            {
                throw new OpError("缺少新 id");
            }
            const { parent, key, value } = locate(doc, segs);
            if (ids_of(doc, segs[0]).includes(to))
            {
                throw new OpError(`${segs[0]}/${to} 已存在`);
            }
            const from = is_obj(value) ? value.id : value;
            if (is_obj(value))
            {
                const invalid_id = segs[0] === "regions" ? (!to.trim() || /[\/]/.test(to)) : !ID_RE.test(to);
                if (invalid_id)
                {
                    throw new OpError(segs[0] === "regions" ? "區域名稱不可為空或含 /" : "id 只能用英數, _, -");
                }
                value.id = to;
            }
            else
            {
                parent[key] = to;
            }
            rename_refs(doc, segs[0], from, to);
            return { path: `${segs[0]}/${to}` };
        }
        case "reorder":
        {
            const { parent, key } = locate(doc, segs);
            if (!Array.isArray(parent))
            {
                throw new OpError("只能排序清單項目");
            }
            const to = Math.max(0, Math.min(parent.length - 1, op.to | 0));
            parent.splice(to, 0, ...parent.splice(key, 1));
            return { path: segs.join("/") };
        }
        default:
            throw new OpError(`未知的 op: ${op.op}`);
    }
}

export function apply_checked(doc, op, { force = false } = {})
{
    const next = structuredClone(doc);
    const res = apply_op(next, op);
    const errors = validate_doc(next);
    if (errors.length && !force)
    {
        const before = new Set(validate_doc(doc).map(e => e.path + e.msg));
        const fresh = errors.filter(e => !e.warn && !before.has(e.path + e.msg));
        if (fresh.length)
        {
            throw new OpError("驗證失敗", fresh);
        }
    }
    return { doc: next, ...res, errors };
}
