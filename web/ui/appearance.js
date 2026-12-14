import { h, svg } from "/web/core/dom.js";
import { single_slider } from "/web/ui/sliders.js";
import { themeCss } from "/web/theme.js";

const DEFAULT_SEED = "#D9822B";
const SEEDS = [
    ["#D9822B", "火把"], ["#B3261E", "紅"], ["#C2185B", "洋紅"], ["#6750A4", "紫"],
    ["#3F51B5", "靛"], ["#1E88E5", "藍"], ["#00838F", "青"], ["#2E7D32", "綠"],
    ["#827717", "橄欖"], ["#6D4C41", "棕"], ["#607D8B", "灰藍"],
];

const TONES = [
    ["original", "原始", "使用 Material 3 原始配色"],
    ["soft", "淡雅", "跟隨主題色, 減少背景與文字的染色"],
    ["cool", "冷灰", "固定微藍的灰色, 不隨主題色改變"],
    ["gray", "灰階", "背景與文字使用中性灰, 保留按鈕與選取色"],
    ["custom", "自訂", "調整背景色相和彩度, 深淺色共用設定"],
];
const defaults = { fixed: false, color: "#1e88e5", neutral: 2, variant: 4 };
let seed = localStorage.getItem("cast.theme.seed") ?? DEFAULT_SEED;
let tone = localStorage.getItem("cast.theme.tone") ?? "soft";
let custom = { ...defaults };
try
{
    Object.assign(custom, JSON.parse(localStorage.getItem("cast.theme.custom")));
}
catch
{
    localStorage.removeItem("cast.theme.custom");
}

function apply_palette()
{
    const css = themeCss(seed, tone, custom);
    localStorage.setItem("cast.theme.seed", seed);
    localStorage.setItem("cast.theme.tone", tone);
    localStorage.setItem("cast.theme.custom", JSON.stringify(custom));
    localStorage.setItem("cast.theme.css", css);
    const style = document.getElementById("theme") ?? document.head.appendChild(h("style", { id: "theme" }));
    style.textContent = css;
    window.apply_appearance();
}

// Regenerate legacy cached palettes once, keeping the user's seed.
if (localStorage.getItem("cast.theme.seed") && !localStorage.getItem("cast.theme.tone"))
{
    apply_palette();
}

function choices(label, options, current, change, chips = false)
{
    const check = svg("check");
    const group = h("div", { class: chips ? "chips" : "seg", role: "group", "aria-label": label });
    for (const [key, name] of options)
    {
        const button = h("button", {
            class: chips ? "chip filter st" : "seg-btn st",
            "aria-pressed": String(key === current),
            onclick: () =>
            {
                for (const item of group.children)
                {
                    item.setAttribute("aria-pressed", String(item === button));
                }
                button.prepend(check);
                change(key);
            },
        }, key === current && check, name);
        group.append(button);
    }
    return group;
}

function picker(label, color, update, selected = true)
{
    const swatch = h("label", {
        class: "swatch custom st", title: label,
        style: selected ? `background:${color}` : null,
    }, h("input", {
        type: "color", value: color, "aria-label": label,
        oninput: e =>
        {
            swatch.style.background = e.target.value;
            update(e.target.value);
        },
    }), svg("add"));
    return swatch;
}

function custom_controls()
{
    const hue = h("div", { class: "row" });
    function show_hue()
    {
        hue.replaceChildren();
        if (custom.fixed)
        {
            const code = h("span", { class: "file" }, custom.color);
            hue.append(picker("背景色相", custom.color, color =>
            {
                custom.color = code.textContent = color;
                apply_palette();
            }), code);
        }
    }
    show_hue();
    const sliders = [["neutral", "背景與正文彩度"], ["variant", "次要文字與邊框彩度"]];
    return h("div", { class: "tone-controls" },
        h("div", { class: "row" },
            choices("背景色相來源", [["seed", "跟隨主題色"], ["fixed", "自訂色相"]], custom.fixed ? "fixed" : "seed", key =>
            {
                custom.fixed = key === "fixed";
                show_hue();
                apply_palette();
            }), hue),
        h("div", { class: "sliders" }, sliders.map(([key, label]) =>
        {
            const value = h("span", { class: "val" }, String(custom[key]));
            return [h("span", {}, label), single_slider({
                type: "range", min: 0, max: 16, step: 1, value: custom[key], "aria-label": label,
                oninput: e =>
                {
                    custom[key] = e.target.valueAsNumber;
                    value.textContent = e.target.value;
                    apply_palette();
                },
            }), value];
        }))
    );
}

export function theme_card()
{
    const card = h("section", { class: "card appearance" });
    const modes = [["system", "跟隨系統"], ["light", "淺色"], ["dark", "深色"]];
    const summary = h("p", { class: "hint body-s muted" });
    const controls = h("div");
    function show_tone()
    {
        summary.textContent = TONES.find(([key]) => key === tone)[2];
        controls.replaceChildren();
        if (tone === "custom") controls.append(custom_controls());
    }
    show_tone();
    const code = h("span", { class: "file" });
    const swatches = h("div", { class: "row" });
    const buttons = SEEDS.map(([hex, name]) => h("button", {
        class: "swatch st", style: `background:${hex}`, title: `${name} ${hex}`,
        "aria-label": name, onclick: () => change_seed(hex),
    }));
    const color = picker("自訂主題色", seed, change_seed, false);
    function show_seed()
    {
        code.textContent = seed.toLowerCase();
        const index = SEEDS.findIndex(([hex]) => hex.toLowerCase() === seed.toLowerCase());
        buttons.forEach((button, i) =>
        {
            button.setAttribute("aria-pressed", String(i === index));
            button.replaceChildren();
            if (i === index) button.append(svg("check"));
        });
        color.style.background = index < 0 ? seed : "";
        color.setAttribute("aria-pressed", String(index < 0));
        color.querySelector("input").value = seed;
    }
    function change_seed(hex)
    {
        seed = hex;
        show_seed();
        apply_palette();
    }
    show_seed();
    swatches.append(...buttons, color, code);
    card.append(
        h("h3", {}, "外觀模式"),
        choices("外觀模式", modes, localStorage.getItem("cast.theme.mode") ?? "system", mode =>
        {
            localStorage.setItem("cast.theme.mode", mode);
            window.apply_appearance();
        }),
        h("h3", {}, "主題色"),
        h("p", { class: "hint body-s muted" }, "用於按鈕, 選取狀態與強調文字. 外觀偏好只儲存在這個瀏覽器."),
        swatches,
        h("h3", {}, "背景色調"), summary,
        choices("背景色調", TONES, tone, key =>
        {
            tone = key;
            show_tone();
            apply_palette();
        }, true),
        controls,
        h("button", { class: "btn text st", onclick: () =>
        {
            seed = DEFAULT_SEED;
            tone = "soft";
            custom = { ...defaults };
            apply_palette();
            card.replaceWith(theme_card());
        } }, "還原預設配色")
    );
    return card;
}
