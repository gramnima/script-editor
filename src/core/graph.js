// Directed shortest path solver (Dijkstra) over world.routes (from -> to).
import { build_tag_maps, resolve_number } from "./tags.js";

export function shortest_path(doc, from_id, to_id)
{
    const dist = new Map([[from_id, 0]]);
    const prev = new Map();
    const done = new Set();
    const num_map = build_tag_maps(doc).number_values;

    for (;;)
    {
        let u = null;
        for (const [k, d] of dist)
        {
            if (!done.has(k) && (u === null || d < dist.get(u)))
            {
                u = k;
            }
        }
        if (u === null)
        {
            return null;
        }
        if (u === to_id)
        {
            break;
        }
        done.add(u);
        for (const route of doc.routes ?? [])
        {
            if (route.from !== u || done.has(route.to))
            {
                continue;
            }
            const w = resolve_number(doc, route.dist, num_map);
            if (w === null || !(w > 0))
            {
                continue;
            }
            const next_dist = dist.get(u) + w;
            if (!dist.has(route.to) || next_dist < dist.get(route.to))
            {
                dist.set(route.to, next_dist);
                prev.set(route.to, route);
            }
        }
    }

    const places = [to_id];
    const routes = [];
    for (let cur = to_id; cur !== from_id;)
    {
        const route = prev.get(cur);
        routes.unshift(route.id);
        cur = route.from;
        places.unshift(cur);
    }
    return { dist: dist.get(to_id), places, routes };
}
