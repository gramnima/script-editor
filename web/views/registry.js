// Unified view registry mapping collection keys to custom detail/side/add hooks.
import { ROOT } from "/src/schema/world.js";
import { nav, run_structural } from "/web/core/client.js";
import { chars_view } from "/web/views/chars.js";
import { render_item_cards } from "/web/views/list_view.js";
import { lore_view } from "/web/views/lore.js";
import { mobs_view } from "/web/views/mobs.js";
import { numbers_view } from "/web/views/numbers.js";
import { plays_view } from "/web/views/plays.js";
import { rels_view } from "/web/views/rels.js";
import { routes_view } from "/web/views/routes.js";
import { secrets_view } from "/web/views/secrets.js";
import { settings_view } from "/web/views/settings.js";

const VIEW_SPECS = {
    chars: chars_view,
    mobs: mobs_view,
    rels: rels_view,
    routes: routes_view,
    secrets: secrets_view,
    lore: lore_view,
    numbers: numbers_view,
    plays: plays_view,
    settings: settings_view,
};

export function get_view_spec(view_key)
{
    const spec = VIEW_SPECS[view_key] ?? {};
    return {
        is_edge: !!spec.is_edge,
        single_pane: !!spec.single_pane,
        list: spec.list ?? null,
        detail: spec.detail ?? (item => render_item_cards(view_key, item)),
        side: spec.side ?? null,
        graph_side: spec.graph_side ?? null,
        on_add: spec.on_add ?? (async () =>
        {
            const title_key = ROOT.fields[view_key].item.title;
            const value = title_key ? { [title_key]: `新${ROOT.fields[view_key].label}` } : {};
            const res = await run_structural({ op: "add", path: view_key, value });
            if (res)
            {
                nav(view_key, res.id);
                requestAnimationFrame(() => document.querySelector("#detail input")?.focus());
            }
        }),
    };
}
