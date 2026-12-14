// Mob detail view with dual-handle stat range sliders and radar preview.
import { ROOT } from "/src/schema/world.js";
import { range_sliders } from "/web/ui/sliders.js";
import { radar_of } from "/web/ui/graph.js";
import { render_item_cards, side_card } from "/web/views/list_view.js";

const MOB_GROUPS = [
    ["基本", ["name", "cat", "region", "time", "rarity", "group", "summary", "notes"]],
    ["能力範圍", ["@range", "@radar"]],
    ["系統屬性範圍", ["sys_min", "sys_max"]],
    ["戰鬥", ["behavior", "parts"]],
];

export const mobs_view = {
    detail(item, wide)
    {
        const groups = MOB_GROUPS.map(([title, keys]) => [
            title,
            wide ? keys.filter(k => k !== "@radar") : keys,
        ]);
        return render_item_cards("mobs", item, {
            groups,
            special_cell: (key, coll_node, base, mob) =>
            {
                if (key === "@range")
                {
                    return range_sliders(coll_node, base, mob);
                }
                if (key === "@radar")
                {
                    return radar_of(coll_node, mob);
                }
                return undefined;
            },
        });
    },
    side(item)
    {
        return [side_card("能力雷達", radar_of(ROOT.fields.mobs, item))];
    },
};
