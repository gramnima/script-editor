import fs from "node:fs";
import path from "node:path";
import { OpError } from "../core/path.js";
import { actor_view, apply_event, script_rows, script_text, start_play } from "../core/play.js";
import { read_world } from "./store.js";

function run_file(file, name)
{
    if (!name || !/^[a-z0-9_-]+$/i.test(name))
    {
        throw new OpError("演出名稱限英數字, - 和 _");
    }
    return path.join(path.dirname(file), "plays", name + ".json");
}

function replay(run)
{
    const state = start_play(run.doc, run.scene, run.director);
    for (const event of run.events)
    {
        apply_event(state, event);
    }
    return state;
}

function status(run, state)
{
    return {
        director: run.director, scene: state.scene, parent: run.parent, revision: run.events.length,
        conditions: run.events.filter(e => e.type === "condition" || e.decision === "condition").map(e => e.fact ?? e.text),
        present: state.present, finished: state.present.filter(id => state.actors[id].finished),
        pending: state.pending, request: state.request, end: state.end,
    };
}

function save(dest, run, create)
{
    const tmp = dest + "." + process.pid + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(run, null, 2) + "\n", { flag: "wx" });
    try
    {
        if (create)
        {
            fs.copyFileSync(tmp, dest, fs.constants.COPYFILE_EXCL);
        }
        else
        {
            fs.renameSync(tmp, dest);
        }
    }
    finally
    {
        fs.rmSync(tmp, { force: true });
    }
}

export function list_plays(file)
{
    const dir = path.join(path.dirname(file), "plays");
    if (!fs.existsSync(dir))
    {
        return [];
    }
    const items = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }))
    {
        if (!entry.isFile() || !/^[a-zA-Z0-9_-]+\.json$/.test(entry.name))
        {
            continue;
        }
        const name = entry.name.slice(0, -5);
        try
        {
            const run = JSON.parse(fs.readFileSync(run_file(file, name), "utf8"));
            const scene = run.doc.scenes.find(s => s.id === run.scene);
            items.push({ name, title: scene.title, parent: run.parent?.name, revision: run.events.length });
        }
        catch
        {
            items.push({ name, error: "無法讀取存檔" });
        }
    }
    return items;
}

export function read_play(file, name)
{
    const source = run_file(file, name);
    if (!fs.lstatSync(source).isFile())
    {
        throw new OpError("無效存檔");
    }
    const run = JSON.parse(fs.readFileSync(source, "utf8"));
    const state = replay(run);
    return {
        ...status(run, state), events: run.events, world_rev: run.rev,
        names: Object.fromEntries(run.doc.chars.map(ch => [ch.id, ch.name])),
        lines: script_rows(state),
    };
}

function parse_event(input)
{
    try
    {
        return JSON.parse(input === "-" ? fs.readFileSync(0, "utf8").replace(/^\uFEFF/, "") : input);
    }
    catch
    {
        throw new OpError("事件需為 JSON, 可用 - 從 stdin 讀入");
    }
}

export function play_command(file, [cmd, name, a, b, c])
{
    const dest = run_file(file, name);
    if (cmd === "start")
    {
        const { doc, rev } = read_world(file);
        const run = { doc, rev, scene: a, director: b, events: [] };
        const state = replay(run);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        save(dest, run, true);
        return status(run, state);
    }
    if (cmd === "step")
    {
        const event = parse_event(b);
        const lock = dest + ".lock";
        const fd = fs.openSync(lock, "wx");
        try
        {
            const run = JSON.parse(fs.readFileSync(dest, "utf8"));
            if (String(run.events.length) !== a)
            {
                throw new OpError("輪次已變更, 請重新讀取 status 和 actor");
            }
            const state = replay(run);
            apply_event(state, event);
            run.events.push(event);
            save(dest, run, false);
            return status(run, state);
        }
        finally
        {
            fs.closeSync(fd);
            fs.unlinkSync(lock);
        }
    }
    const run = JSON.parse(fs.readFileSync(dest, "utf8"));
    if (cmd === "fork")
    {
        if (!/^(0|[1-9]\d*)$/.test(b) || Number(b) > run.events.length || !c?.trim())
        {
            throw new OpError("fork 需要有效的保留輪數與創作理由");
        }
        run.parent = { name, revision: Number(b), reason: c, parent: run.parent };
        run.events.length = Number(b);
        const state = replay(run);
        if (state.end)
        {
            throw new OpError("請從結束前的分歧點建立分支");
        }
        save(run_file(file, a), run, true);
        return status(run, state);
    }
    const state = replay(run);
    switch (cmd)
    {
        case "actor":
            return actor_view(run.doc, state, a, run.events.length);
        case "status":
            return status(run, state);
        case "script":
            return script_text(run.doc, state);
        case "log":
            return { ...status(run, state), world_rev: run.rev, events: run.events };
        default:
            throw new OpError("未知 play 指令");
    }
}
