import { nav, PLAY_SIDE_MQ, render_app, state } from "/web/core/client.js";
import { h, svg } from "/web/core/dom.js";

const ACTIONS = { WAIT: "等待", ACT: "動作", SPEAK: "發言", LEAVE: "離場", BREAK: "翻臉" };
const TYPES = { event: "現場事件", brief: "個別背景", condition: "前置條件", review: "設定審核", next: "續說" };
const DECISIONS = { known: "既有設定", detail: "臨場細節", proposal: "待合併", condition: "分支條件", deny: "不採用" };

async function get_data(name)
{
    const res = await fetch(name ? "/api/plays?name=" + encodeURIComponent(name) : "/api/plays");
    if (!res.ok)
    {
        throw new Error("無法讀取演出存檔, 請檢查檔案或重新整理.");
    }
    return res.json();
}

function field(label, value)
{
    return value && h("div", { class: "play-field body-m" }, h("span", { class: "muted" }, label), h("div", {}, value));
}

function script(run)
{
    return h("article", { class: "play-script body-l" }, run.lines.length ? run.lines.map(line =>
    {
        const name = line.id ? run.names[line.id] ?? line.id : "";
        if (line.kind !== "speech")
        {
            return h("div", { class: "play-stage muted" }, name && name + " ", line.text);
        }
        return h("div", { class: "play-speech" },
            h("span", { class: "title-m" }, name),
            h("div", { class: "play-dialogue" }, h("span", { class: "play-open" }, "\u300c"),
            line.text, line.interrupted && h("span", {
                class: "play-cut", role: "img", title: "被打斷", "aria-label": "被打斷",
            }, "\u2060\u2014\u2014"), "\u300d"));
    }) : h("p", { class: "muted" }, "尚無公開台詞或動作"));
}

function director_log(run)
{
    const names = ids => ids.map(id => run.names[id] ?? id).join(", ");
    const meta = h("section", { class: "card" },
        field("世界版本", run.world_rev),
        field("事發背景", run.scene.background),
        field("對話情境", run.scene.dialogue),
        field("仍在場", names(run.present) || "無"),
        field("同意結束", names(run.finished) || "無"),
        field("待審問題", run.request?.question),
        field("待續台詞", run.pending?.parts.join("")));
    let speaker = null;
    let requester = null;
    const entries = run.events.map((e, i) =>
    {
        const id = e.type === "next" ? speaker?.id : e.id;
        const who = run.names[id] ?? "導演";
        const action = e.request ? "請求設定" : ACTIONS[e.action] ?? TYPES[e.type];
        const cut = speaker && ["SPEAK", "BREAK"].includes(e.action) ? speaker : null;
        const recipient = e.type === "review" ? run.names[requester] : e.audience && (names(e.audience) || "無");
        if (e.request)
        {
            requester = id;
        }
        if (cut)
        {
            speaker = null;
        }
        if (e.action === "SPEAK")
        {
            speaker = { id, parts: [...e.parts] };
        }
        let spoken = "";
        if (e.type === "next" || e.action === "SPEAK")
        {
            spoken = speaker.parts.shift();
            if (!speaker.parts.length)
            {
                speaker = null;
            }
        }
        return h("section", { class: "card play-entry" },
            h("div", { class: "row title-m" }, h("span", { class: "label-m play-num" }, String(i + 1).padStart(2, "0")),
                who, " / ", action, e.type === "reply" && !e.request && h("small", { class: "body-s muted" }, e.finished ? "同意結束" : "尚未結束")),
            cut && field("打斷 " + run.names[cut.id], "未說出口: " + cut.parts.join("")),
            field("動作", e.behavior), field("本段台詞", spoken),
            e.speech && e.speech !== spoken && field("原訂台詞", e.speech),
            field("角色心聲", e.thought), field("意圖", e.intention),
            field("問題", e.request), field("裁決", DECISIONS[e.decision]),
            field("內容", e.text), field("客觀事實", e.fact), field("接收者", recipient),
            field("導演備註", e.note));
    });
    return h("article", {}, meta, entries);
}

function render_run(name, run, log, split)
{
    const parent = run.parent;
    const result = { break: "翻臉終止", consensus: "自然結束" }[run.end] ?? "進行中";
    const tab = (label, active, suffix) => h("button", {
        class: "seg-btn st", "aria-pressed": String(active), onclick: () => nav("plays", name + suffix),
    }, active && svg("check"), label);
    return h("div", {},
        h("div", { class: "dhead play-heading" },
            h("div", { class: "grow" }, h("div", { class: "headline-s" }, run.scene.title || run.scene.id),
                h("div", { class: "muted body-s" }, [run.scene.region, "導演 " + run.director, result, run.revision + " 筆事件"].filter(Boolean).join(" / "))),
            !split && h("div", { class: "seg", role: "group", "aria-label": "檢視內容" },
                tab("正式劇本", !log, ""), tab("導演紀錄", log, "/log"))),
        parent && field("分支來源", h("span", {},
            h("a", { href: "#plays/" + parent.name + (log ? "/log" : "") }, parent.name),
            " / 保留前 " + parent.revision + " 筆 / " + parent.reason)),
        run.conditions.map(text => field("前置條件", text)),
        log && !split ? director_log(run) : script(run));
}

function branch_list(items, selected, log, query)
{
    const links = [];
    const seen = new Set();
    const children = new Map();
    for (const item of items)
    {
        if (!children.has(item.parent))
        {
            children.set(item.parent, []);
        }
        children.get(item.parent).push(item);
    }
    const add = (item, depth) =>
    {
        if (seen.has(item.name))
        {
            return;
        }
        seen.add(item.name);
        if ([item.name, item.title].join(" ").toLowerCase().includes(query))
        {
            const sub = item.error || [item.title, item.revision + " 筆事件"].join(" / ");
            links.push(h("a", {
                class: "li st", href: "#plays/" + item.name + (log ? "/log" : ""),
                "aria-current": item.name === selected ? "page" : null,
                title: item.name, style: "padding-inline-start:" + (16 + Math.min(depth, 5) * 16) + "px",
            }, depth ? svg("branch") : svg("menu_book"),
            h("div", { class: "txt" }, h("div", { class: "title-s" }, item.name),
                h("div", { class: "body-s sub" }, sub))));
        }
        children.get(item.name)?.forEach(child => add(child, depth + 1));
    };
    items.filter(x => !x.parent).forEach(x => add(x, 0));
    items.forEach(x => add(x, 0));
    return links.length ? links : [h("div", { class: "empty" }, query ? "沒有符合的項目" : "尚無演出存檔")];
}

let catalog;
let query = "";

function render_branches(pane)
{
    const log = state.edge === "log";
    const selected = state.sel;
    const box = h("div", { class: "items", "aria-label": "演出與分支" });
    const search = h("input", {
        placeholder: "搜尋演出與分支", "aria-label": "搜尋演出與分支", value: query,
        oninput: () => { query = search.value; update(); },
        onkeydown: e =>
        {
            if (e.key === "Escape")
            {
                e.stopPropagation();
                search.value = query = "";
                update();
            }
        },
    });
    const refresh = h("button", {
        class: "icon-btn st", title: "重新整理", "aria-label": "重新整理",
        onclick: () => render_app(true),
    }, svg("refresh"));
    pane.replaceChildren(
        h("div", { class: "dhead play-list-head" }, h("div", { class: "grow title-m" }, "演出與分支"), refresh),
        h("div", { class: "search" }, svg("search"), search, h("kbd", {}, "/")), box);
    let items = [];
    function update()
    {
        const active = selected ?? default_name(items);
        box.replaceChildren(...branch_list(items, active, log, query.trim().toLowerCase()));
    }
    catalog = get_data();
    catalog.then(data =>
    {
        items = data;
        update();
        const active = box.querySelector('[aria-current="page"]');
        if (active)
        {
            box.scrollTop = Math.max(0, active.offsetTop - box.offsetTop - 64);
        }
    }).catch(err => box.replaceChildren(h("div", { class: "empty" }, err.message)));
}

function default_name(items)
{
    return items.find(x => !x.error && !x.parent)?.name ?? items.find(x => !x.error)?.name;
}

async function load(body, selected, log, panel)
{
    try
    {
        const name = selected ?? default_name(await catalog);
        if (!name)
        {
            body.textContent = "尚無可讀取的演出. 使用 cast play start 建立演出後重新整理.";
            if (panel)
            {
                panel.textContent = "尚無導演紀錄";
            }
            return;
        }
        const run = await get_data(name);
        body.replaceChildren(render_run(name, run, log, !!panel));
        if (panel)
        {
            panel.replaceChildren(director_log(run));
            panel.classList.remove("empty");
        }
        body.classList.remove("empty");
    }
    catch (err)
    {
        body.textContent = err.message;
        if (panel)
        {
            panel.textContent = "無法載入導演紀錄";
        }
    }
}

export const plays_view = {
    list: render_branches,
    side()
    {
        return PLAY_SIDE_MQ.matches ? [
            h("div", { class: "title-m play-log-title" }, "導演紀錄"),
            h("div", { class: "play-log empty" }, "讀取中..."),
        ] : null;
    },
    detail(side)
    {
        const log = state.edge === "log";
        const body = h("section", { class: "empty", "aria-live": "polite" }, "讀取中...");
        const back = h("button", {
            class: "btn text st has-icon play-back", onclick: () => nav("plays", log ? "/log" : null),
        }, svg("back"), "演出與分支");
        load(body, state.sel, log, side?.[1]);
        return [h("div", { class: "stack play-body", "data-selected": !!state.sel }, back, body)];
    },
};
