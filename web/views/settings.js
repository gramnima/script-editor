// Settings view for axes, stance_axes, rules, and browser-local MD3 theme seed.
import { ROOT } from "/src/schema/world.js";
import { render_app, run_structural, save_field, state } from "/web/core/client.js";
import { ask_text, h, icon_btn, svg } from "/web/core/dom.js";
import { lines_input } from "/web/ui/fields.js";
import { remove_item, rename_item } from "/web/views/list_view.js";

const DEFAULT_SEED = "#D9822B";
const SEEDS = [
    ["#D9822B", "火把"], ["#B3261E", "紅"], ["#C2185B", "洋紅"], ["#6750A4", "紫"],
    ["#3F51B5", "靛"], ["#1E88E5", "藍"], ["#00838F", "青"], ["#2E7D32", "綠"],
    ["#827717", "橄欖"], ["#6D4C41", "棕"], ["#607D8B", "灰藍"],
];

function seed_now()
{
    return localStorage.getItem("cast.theme.seed") ?? DEFAULT_SEED;
}

async function set_theme(hex)
{
    let st = document.getElementById("theme");
    if (!hex || hex.toLowerCase() === DEFAULT_SEED.toLowerCase())
    {
        localStorage.removeItem("cast.theme.seed");
        localStorage.removeItem("cast.theme.css");
        st?.remove();
    }
    else
    {
        const css = (await import("/web/theme.js")).themeCss(hex);
        localStorage.setItem("cast.theme.seed", hex);
        localStorage.setItem("cast.theme.css", css);
        if (!st)
        {
            st = document.createElement("style");
            st.id = "theme";
            document.head.append(st);
        }
        st.textContent = css;
    }
    window.apply_appearance();
    render_app(true);
}

function appearance_control()
{
    const current = localStorage.getItem("cast.theme.mode") ?? "system";
    const modes = [["system", "跟隨系統"], ["light", "淺色"], ["dark", "深色"]];
    return h("div", { class: "seg", role: "group", "aria-label": "外觀模式" },
        modes.map(([mode, label]) => h("button", {
            class: "seg-btn st",
            "aria-pressed": String(mode === current),
            onclick: event =>
            {
                if (mode === "system") localStorage.removeItem("cast.theme.mode");
                else localStorage.setItem("cast.theme.mode", mode);
                window.apply_appearance();
                const button = event.currentTarget;
                const group = button.parentElement;
                for (const item of group.children)
                {
                    item.setAttribute("aria-pressed", String(item === button));
                }
                button.prepend(group.querySelector("svg"));
            },
        }, mode === current && svg("check"), label))
    );
}

function theme_card()
{
    const cur = seed_now().toLowerCase();
    const custom = !SEEDS.some(([x]) => x.toLowerCase() === cur);
    return h(
        "section",
        { class: "card" },
        h("h3", {}, "外觀模式"),
        appearance_control(),
        h("h3", { style: "margin-top:24px" }, "主題色"),
        h("p", { class: "hint body-s muted" }, "選一個種子色, 整組 MD3 配色 (深色 / 淺色) 由它產生. 只存在這個瀏覽器."),
        h(
            "div",
            { class: "row" },
            SEEDS.map(([hex, name]) => h("button", {
                class: "swatch st",
                style: `background:${hex}`,
                title: `${name} ${hex}`,
                "aria-label": name,
                "aria-pressed": String(hex.toLowerCase() === cur),
                onclick: () => set_theme(hex),
            }, hex.toLowerCase() === cur ? svg("check") : null)),
            h("label", {
                class: "swatch custom st",
                title: "自訂顏色",
                style: custom ? `background:${cur}` : null,
                "aria-pressed": String(custom),
            }, h("input", {
                type: "color",
                value: cur,
                "aria-label": "自訂主題色",
                onchange: e => set_theme(e.target.value),
            }), svg("add")),
            h("span", { class: "file" }, cur),
            cur !== DEFAULT_SEED.toLowerCase()
                ? h("button", { class: "btn text st", onclick: () => set_theme(null) }, "還原預設")
                : null
        )
    );
}

function text_cell(path, value, label)
{
    return h("label", { class: "tf", "data-path": path }, h("input", {
        value,
        "data-fk": path,
        "aria-label": label,
        oninput: e => save_field(path, e.target.value),
        onchange: e => save_field(path, e.target.value, 0),
    }));
}

function settings_table(coll, cls, heads, cells)
{
    const node = ROOT.fields[coll];
    return h(
        "section",
        { class: "card" },
        h("h3", {}, node.label),
        node.hint ? h("p", { class: "hint body-s muted" }, node.hint) : null,
        h(
            "div",
            { class: `stable ${cls}` },
            h("span", { class: "label-m muted" }, "id"),
            heads.map(t => h("span", { class: "label-m muted" }, t)),
            h("span"),
            state.doc[coll].map(item => [
                h("button", {
                    class: "id-chip st",
                    title: "改 id (會更新引用)",
                    onclick: () => rename_item(coll, item.id),
                }, item.id),
                cells(item),
                icon_btn("delete", "刪除", () => remove_item(coll, item), "sm"),
            ])
        ),
        h("div", { style: "margin-top:12px" }, h("button", {
            class: "btn tonal has-icon st",
            onclick: async () =>
            {
                const id = await ask_text(`新增${node.label}`, "id (英數, _, -)");
                if (id && await run_structural({ op: "add", path: coll, value: { id } }))
                {
                    render_app(true);
                }
            },
        }, svg("add"), `新增${node.label}`))
    );
}

export const settings_view = {
    single_pane: true,
    detail()
    {
        const axes = settings_table("axes", "axes", ["名稱", "計入平均"], x => [
            text_cell(`axes/${x.id}/name`, x.name, "名稱"),
            h("label", { class: "switch", "data-path": `axes/${x.id}/no_avg` }, h("input", {
                type: "checkbox",
                role: "switch",
                "aria-label": `${x.name} 計入平均`,
                checked: !x.no_avg,
                onchange: e => save_field(`axes/${x.id}/no_avg`, !e.target.checked, 0),
            })),
        ]);
        const stance_axes = settings_table("stance_axes", "stance", ["負向 (左)", "正向 (右)"], x => [
            text_cell(`stance_axes/${x.id}/left`, x.left, "負向"),
            text_cell(`stance_axes/${x.id}/right`, x.right, "正向"),
        ]);
        const rules = h(
            "section",
            { class: "card" },
            h("h3", {}, ROOT.fields.rules.label),
            h("p", { class: "hint body-s muted" }, ROOT.fields.rules.hint),
            lines_input("rules", state.doc.rules)
        );
        return [
            h("div", { class: "headline-s", style: "margin-bottom:24px" }, "設定"),
            h("div", { class: "settings" }, axes, stance_axes, rules, theme_card()),
        ];
    },
};
