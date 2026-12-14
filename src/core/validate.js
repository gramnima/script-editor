// Strict schema and cross-field validator (zero silent auto-migration).
import { ID_RE, ROOT } from "../schema/world.js";
import { ids_of, is_obj } from "./path.js";
import { build_tag_maps, map_tags, resolve_number } from "./tags.js";

function check_tag_refs(maps, str, warn)
{
    map_tags(str, (coll, id, match) =>
    {
        const map = maps.text_maps[coll];
        if (!map || !map.has(id))
        {
            warn(`引用不存在: ${match}`);
        }
    });
}

function walk_node(node, val, path, doc, maps, err)
{
    const bad = msg => err(path, msg, false);
    const warn = msg => err(path, msg, true);
    switch (node.type)
    {
        case "object":
        {
            if (!is_obj(val))
            {
                return bad("應為物件");
            }
            for (const key of Object.keys(val))
            {
                if (!(key in node.fields))
                {
                    err(`${path}/${key}`.replace(/^\//, ""), "未定義的欄位", false);
                }
            }
            for (const [key, field_def] of Object.entries(node.fields))
            {
                const sub_path = path ? `${path}/${key}` : key;
                if (!(key in val))
                {
                    err(sub_path, "缺少欄位", false);
                }
                else
                {
                    walk_node(field_def, val[key], sub_path, doc, maps, err);
                }
            }
            return;
        }
        case "list":
        {
            if (!Array.isArray(val))
            {
                return bad("應為陣列");
            }
            const seen = new Set();
            val.forEach((item, idx) =>
            {
                const key = is_obj(item) && typeof item.id === "string" ? item.id : (typeof item === "string" ? item : idx);
                if (seen.has(key))
                {
                    err(`${path}/${key}`, "重複的 id", false);
                }
                seen.add(key);
                walk_node(node.item, item, `${path}/${key}`, doc, maps, err);
            });
            return;
        }
        case "id":
        {
            const ok = typeof val === "string" && (node.allow_spaces ? val.trim() && !/[\/]/.test(val) : ID_RE.test(val));
            if (!ok)
            {
                bad(node.allow_spaces ? "地點名稱不可為空或含 /" : "id 只能用英數, _, -");
            }
            return;
        }
        case "text":
        case "longtext":
            if (typeof val !== "string")
            {
                bad("應為字串");
            }
            else
            {
                check_tag_refs(maps, val, warn);
            }
            return;
        case "tags":
        case "lines":
            if (!Array.isArray(val) || val.some(x => typeof x !== "string"))
            {
                bad("應為字串陣列");
            }
            else
            {
                for (const item of val)
                {
                    check_tag_refs(maps, item, warn);
                }
            }
            return;
        case "select":
            if (!node.options.includes(val))
            {
                bad(`應為 ${node.options.join(" / ")}`);
            }
            return;
        case "ref":
            if (node.optional && val === "")
            {
                return;
            }
            if (!ids_of(doc, node.to).includes(val))
            {
                bad(`引用不存在: ${node.to}/${val}`);
            }
            return;
        case "refs":
        {
            if (!Array.isArray(val))
            {
                return bad("應為陣列");
            }
            const ids = ids_of(doc, node.to);
            for (const x of val)
            {
                if (!ids.includes(x))
                {
                    bad(`引用不存在: ${node.to}/${x}`);
                }
            }
            if (new Set(val).size !== val.length)
            {
                bad("有重複引用");
            }
            return;
        }
        case "int":
            if (!Number.isInteger(val) || val < node.min || val > node.max)
            {
                bad(`應為 ${node.min}..${node.max} 的整數`);
            }
            return;
        case "number":
            if (typeof val !== "number" || !Number.isFinite(val))
            {
                bad("應為數字");
            }
            return;
        case "bool":
            if (typeof val !== "boolean")
            {
                bad("應為 true / false");
            }
            return;
        case "stats":
        case "stance":
        {
            if (!is_obj(val))
            {
                return bad("應為物件");
            }
            const keys = ids_of(doc, node.keys_from);
            for (const key of keys)
            {
                if (!(key in val))
                {
                    err(`${path}/${key}`, "缺少", false);
                }
                else if (!Number.isInteger(val[key]) || val[key] < node.min || val[key] > node.max)
                {
                    err(`${path}/${key}`, `應為 ${node.min}..${node.max} 的整數`, false);
                }
            }
            for (const key of Object.keys(val))
            {
                if (!keys.includes(key))
                {
                    err(`${path}/${key}`, `${node.keys_from} 沒有這個軸`, false);
                }
            }
            return;
        }
    }
}

function check_sys_block(prefix, sys_obj, err)
{
    if (!is_obj(sys_obj))
    {
        return;
    }
    for (const [k, v] of Object.entries(sys_obj))
    {
        if (typeof v !== "number")
        {
            continue;
        }
        if ((k === "max_stamina" || k === "speed" || k === "max_weight") && !(v > 0))
        {
            err(`${prefix}/${k}`, "應大於 0", false);
        }
        else if (v < 0)
        {
            err(`${prefix}/${k}`, "不可小於 0", false);
        }
    }
}

export function validate_doc(doc)
{
    const errs = [];
    const err = (path, msg, warn) => errs.push(warn ? { path, msg, warn } : { path, msg });
    const maps = build_tag_maps(is_obj(doc) ? doc : {});

    walk_node(ROOT, doc, "", doc, maps, err);

    for (const ch of doc?.chars ?? [])
    {
        check_sys_block(`chars/${ch.id}/sys`, ch.sys, err);
    }
    for (const mob of doc?.mobs ?? [])
    {
        for (const k of Object.keys(mob.min ?? {}))
        {
            if (mob.max?.[k] !== undefined && mob.min[k] > mob.max[k])
            {
                err(`mobs/${mob.id}/min/${k}`, `下限 ${mob.min[k]} 大於上限 ${mob.max[k]}`, false);
            }
        }
        check_sys_block(`mobs/${mob.id}/sys_min`, mob.sys_min, err);
        check_sys_block(`mobs/${mob.id}/sys_max`, mob.sys_max, err);
        for (const k of Object.keys(mob.sys_min ?? {}))
        {
            if (mob.sys_max?.[k] !== undefined && mob.sys_min[k] > mob.sys_max[k])
            {
                err(`mobs/${mob.id}/sys_min/${k}`, `下限 ${mob.sys_min[k]} 大於上限 ${mob.sys_max[k]}`, false);
            }
        }
    }
    for (const item of doc?.items ?? [])
    {
        if (typeof item.weight === "number" && item.weight < 0)
        {
            err(`items/${item.id}/weight`, "重量不可小於 0", false);
        }
    }
    for (const route of doc?.routes ?? [])
    {
        if (route.from === route.to)
        {
            err(`routes/${route.id}/to`, "起點與終點相同", false);
        }
        if (typeof route.dist === "string")
        {
            const w = resolve_number(doc, route.dist, maps.number_values);
            if (w !== null)
            {
                if (!(w > 0))
                {
                    err(`routes/${route.id}/dist`, "距離應大於 0", false);
                }
            }
            else if (/\{\{\s*(?:place|char|mob)\s*:/.test(route.dist))
            {
                err(`routes/${route.id}/dist`, "距離只能引用數字變數", false);
            }
            else if (!/\{\{/.test(route.dist))
            {
                err(`routes/${route.id}/dist`, "距離應為大於 0 的數字或 {{變數}}", false);
            }
        }
    }
    return errs;
}
