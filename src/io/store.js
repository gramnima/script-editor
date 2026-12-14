// Single file writer for world.json: strict read, validated commit, snapshot, atomic write.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { apply_checked } from "../core/ops.js";
import { split_path } from "../core/path.js";

const HISTORY_KEEP = 200;
const COALESCE_MS = 3000;

export function compute_rev(raw)
{
    return crypto.createHash("sha1").update(raw).digest("hex").slice(0, 10);
}

export function read_world(file)
{
    const raw = fs.readFileSync(file, "utf8");
    return { doc: JSON.parse(raw), rev: compute_rev(raw) };
}

function serialize_world(doc)
{
    return JSON.stringify(doc, null, 2) + "\n";
}

function write_atomic(file, text)
{
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, text);
    fs.renameSync(tmp, file);
    return compute_rev(text);
}

function hist_dir(file)
{
    return path.join(path.dirname(file), `.${path.basename(file)}.history`);
}

function save_snapshot(file, raw, op_path)
{
    const dir = hist_dir(file);
    fs.mkdirSync(dir, { recursive: true });
    const last_file = path.join(dir, "last.json");
    let last = null;
    try
    {
        last = JSON.parse(fs.readFileSync(last_file, "utf8"));
    }
    catch
    {
        last = null;
    }
    const now = Date.now();
    if (!(last && last.path === op_path && now - last.t < COALESCE_MS))
    {
        fs.writeFileSync(path.join(dir, `${now}.json`), raw);
    }
    fs.writeFileSync(last_file, JSON.stringify({ path: op_path, t: now }));
    const snaps = fs.readdirSync(dir).filter(f => /^\d+\.json$/.test(f)).sort();
    for (const old_file of snaps.slice(0, Math.max(0, snaps.length - HISTORY_KEEP)))
    {
        fs.unlinkSync(path.join(dir, old_file));
    }
}

export function commit_op(file, op, opts)
{
    const raw = fs.readFileSync(file, "utf8");
    const res = apply_checked(JSON.parse(raw), op, opts);
    const coalesce_key = op.op === "set" ? split_path(op.path).join("/") : `${op.op}:${Date.now()}`;
    save_snapshot(file, raw, coalesce_key);
    return { ...res, rev: write_atomic(file, serialize_world(res.doc)) };
}

export function undo_world(file)
{
    const dir = hist_dir(file);
    const snaps = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^\d+\.json$/.test(f)).sort() : [];
    if (!snaps.length)
    {
        throw new Error("沒有可以復原的紀錄");
    }
    const latest = path.join(dir, snaps.at(-1));
    const raw = fs.readFileSync(latest, "utf8");
    fs.unlinkSync(latest);
    fs.rmSync(path.join(dir, "last.json"), { force: true });
    return { rev: write_atomic(file, raw), left: snaps.length - 1 };
}
