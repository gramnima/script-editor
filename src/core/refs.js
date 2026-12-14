// Arbitrary-depth reference lookup, rename propagation, and cascade deletion.
import { ROOT, world_ref_fields } from "../schema/world.js";
import { is_obj } from "./path.js";
import { each_string, is_tag_coll, map_tags, plain_of, retag_doc, tag_of } from "./tags.js";

function visit_owners(doc, rf, visitor)
{
    const list = doc[rf.coll] ?? [];
    function descend(node, step_idx, path, parent_list, list_index)
    {
        if (!node)
        {
            return;
        }
        if (step_idx === rf.steps.length)
        {
            visitor({
                owner: node,
                path: `${path}/${rf.field}`,
                parent_list,
                list_index,
            });
            return;
        }
        const step = rf.steps[step_idx];
        if (step.kind === "obj")
        {
            descend(node[step.key], step_idx + 1, `${path}/${step.key}`, null, -1);
            return;
        }
        if (step.kind === "list")
        {
            const arr = node[step.key] ?? [];
            for (let i = arr.length - 1; i >= 0; i--)
            {
                const sub = arr[i];
                const seg = is_obj(sub) && typeof sub.id === "string" ? sub.id : i;
                descend(sub, step_idx + 1, `${path}/${step.key}/${seg}`, arr, i);
            }
        }
    }
    for (let i = list.length - 1; i >= 0; i--)
    {
        const item = list[i];
        const seg = is_obj(item) && typeof item.id === "string" ? item.id : i;
        descend(item, 0, `${rf.coll}/${seg}`, list, i);
    }
}

export function refs_to(doc, coll, id)
{
    const out = [];
    if (is_tag_coll(coll))
    {
        const own_prefix = `${coll}/${id}/`;
        each_string(doc, (str, path) =>
        {
            let hit = false;
            map_tags(str, (tag_coll, tag_id) =>
            {
                if (tag_coll === coll && tag_id === id)
                {
                    hit = true;
                }
            });
            if (hit && !path.startsWith(own_prefix))
            {
                const segs = path.split("/");
                out.push({
                    coll: segs[0],
                    field: segs.slice(2).join("/"),
                    kind: "text",
                    item: segs[1],
                    path,
                });
            }
            return str;
        });
    }
    for (const rf of world_ref_fields(coll))
    {
        visit_owners(doc, rf, ({ owner, path }) =>
        {
            const val = owner[rf.field];
            const hit = rf.kind === "ref"
                ? val === id
                : rf.kind === "refs"
                    ? val?.includes(id)
                    : val && id in val;
            if (hit)
            {
                const segs = path.split("/");
                out.push({
                    coll: rf.coll,
                    field: rf.field,
                    kind: rf.kind,
                    item: segs[1],
                    path,
                });
            }
        });
    }
    return out;
}

export function rename_refs(doc, coll, from_id, to_id)
{
    for (const rf of world_ref_fields(coll))
    {
        visit_owners(doc, rf, ({ owner }) =>
        {
            const val = owner[rf.field];
            if (rf.kind === "ref" && val === from_id)
            {
                owner[rf.field] = to_id;
            }
            else if (rf.kind === "refs" && Array.isArray(val))
            {
                owner[rf.field] = val.map(x => (x === from_id ? to_id : x));
            }
            else if (rf.kind === "keys" && val && from_id in val)
            {
                owner[rf.field] = Object.fromEntries(
                    Object.entries(val).map(([k, x]) => [k === from_id ? to_id : k, x])
                );
            }
        });
    }
    if (is_tag_coll(coll))
    {
        retag_doc(doc, coll, from_id, () => tag_of(coll, to_id));
    }
}

export function drop_refs(doc, coll, id, deleted_item)
{
    if (is_tag_coll(coll))
    {
        retag_doc(doc, coll, id, () => plain_of(coll, deleted_item));
    }
    for (const rf of world_ref_fields(coll))
    {
        visit_owners(doc, rf, ({ owner, parent_list, list_index }) =>
        {
            if (rf.kind === "ref")
            {
                if (owner[rf.field] === id)
                {
                    if (rf.optional)
                    {
                        owner[rf.field] = "";
                    }
                    else if (parent_list && list_index >= 0)
                    {
                        parent_list.splice(list_index, 1);
                    }
                }
                return;
            }
            if (rf.kind === "refs" && Array.isArray(owner[rf.field]))
            {
                owner[rf.field] = owner[rf.field].filter(x => x !== id);
                return;
            }
            if (rf.kind === "keys" && owner[rf.field])
            {
                delete owner[rf.field][id];
            }
        });
    }
}

export function fill_axis_key(doc, coll, id, stat_default)
{
    for (const rf of world_ref_fields(coll))
    {
        if (rf.kind !== "keys")
        {
            continue;
        }
        const field_type = ROOT.fields[rf.coll].item.fields[rf.field].type;
        visit_owners(doc, rf, ({ owner }) =>
        {
            if (is_obj(owner[rf.field]))
            {
                owner[rf.field][id] = field_type === "stats" ? stat_default : 0;
            }
        });
    }
}
