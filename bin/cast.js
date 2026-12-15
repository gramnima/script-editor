#!/usr/bin/env node
// CLI entry point for cast editor. All writes go through src/io/store.js.
import fs from "node:fs";
import path from "node:path";
import { export_world_module } from "../src/core/export.js";
import { shortest_path } from "../src/core/graph.js";
import { get_at, ids_of, OpError, split_path } from "../src/core/path.js";
import { build_prompt } from "../src/core/prompt.js";
import { refs_to } from "../src/core/refs.js";
import { validate_doc } from "../src/core/validate.js";
import { serve_editor } from "../src/io/server.js";
import { play_command } from "../src/io/play.js";
import { commit_op, migrate_world, read_world, undo_world } from "../src/io/store.js";
import { describe_world, ROOT, world_schema_at } from "../src/schema/world.js";

const HELP = `cast <指令> [參數] [--file 路徑]   資料檔預設 $CAST_FILE 或 ./data/world.json

讀取
  ls [集合]                    列出集合 (無參數 = 各集合數量)
  get <路徑>                   輸出 JSON. 路徑用 / 分隔, 清單項目用 id: chars/a/stats/kn
  find <文字>                  全文搜尋, 輸出命中的路徑
  refs <集合>/<id>             誰引用了它
  migrate-regions              一次性轉換舊地圖
  check                        驗證整份資料 (有錯誤時 exit 1)
  path <區域> <區域>           有向最短路徑: {dist, regions, routes}; 到不了 exit 1
  schema [集合]                欄位定義
  prompt <角色id> [--context 文字] [--scene 場景id] [--json]
                               組出該 NPC 的離線對戲 system prompt

寫入 (成功時輸出 {"ok":true,...}; 驗證失敗不寫入, exit 1)
  set <路徑> <值>              值先試 JSON.parse, 失敗就當字串; --str 強制字串
  patch <路徑> <JSON物件>      淺層合併
  add <清單路徑> [JSON]        新增項目, 缺的欄位補預設值, 輸出新 id
  rm <路徑> [--cascade]        刪除; 被引用時需要 --cascade
  mv <集合>/<id> <新id>        改 id 並更新所有引用
  reorder <路徑> <index>       移動清單項目
  undo                         回到上一個快照
  --force                      略過驗證 (寫入仍會快照)

導演對戲 (見 DIRECTOR.md)
  play start <演出> <場景id> <導演>
  play actor <演出> <角色id>
  play step <演出> <revision> <JSON或->
  play fork <演出> <新演出> <保留輪數> <理由>
  play status|script|log <演出>

其他
  export [--out 路徑] [--force] 匯出為含 GENERATED - DO NOT EDIT 檔頭的 ES module
  serve [--port 4170] [--host 127.0.0.1]   開網頁編輯器`;

const argv = process.argv.slice(2);
const flags = {};
const args = [];
for (let i = 0; i < argv.length; i++)
{
    const arg = argv[i];
    if (!arg.startsWith("--"))
    {
        args.push(arg);
        continue;
    }
    const key = arg.slice(2);
    if (["file", "context", "scene", "port", "host", "out"].includes(key))
    {
        flags[key] = argv[++i];
    }
    else
    {
        flags[key] = true;
    }
}

const file = path.resolve(flags.file ?? process.env.CAST_FILE ?? "data/world.json");

function out(val)
{
    process.stdout.write((typeof val === "string" ? val : JSON.stringify(val, null, 2)) + "\n");
}

function fail(msg, errors)
{
    out({ ok: false, error: msg, ...(errors?.length ? { errors } : {}) });
    process.exit(1);
}

function parse_val(str)
{
    if (flags.str)
    {
        return str;
    }
    try
    {
        return JSON.parse(str);
    }
    catch
    {
        return str;
    }
}

function need(count, usage)
{
    if (args.length < count)
    {
        fail(`用法: cast ${usage}`);
    }
}

function write_op(op)
{
    const res = commit_op(file, op, { force: !!flags.force });
    out({
        ok: true,
        path: res.path,
        ...(res.id ? { id: res.id } : {}),
        ...(res.errors.length ? { warnings: res.errors } : {}),
    });
}

function find_text(val, query, cur_path, hits)
{
    if (typeof val === "string" || typeof val === "number")
    {
        if (String(val).toLowerCase().includes(query))
        {
            hits.push({ path: cur_path, value: val });
        }
        return;
    }
    if (Array.isArray(val))
    {
        val.forEach((item, idx) =>
        {
            const seg = item && typeof item === "object" && item.id ? item.id : idx;
            find_text(item, query, `${cur_path}/${seg}`, hits);
        });
        return;
    }
    if (val && typeof val === "object")
    {
        for (const [k, sub] of Object.entries(val))
        {
            find_text(sub, query, cur_path ? `${cur_path}/${k}` : k, hits);
        }
    }
}

function run_ls(coll)
{
    const { doc } = read_world(file);
    if (!coll)
    {
        out(Object.fromEntries(Object.keys(ROOT.fields).map(k => [k, doc[k].length])));
        return;
    }
    const node = ROOT.fields[coll];
    if (!node)
    {
        fail(`沒有集合 ${coll}`);
    }
    if (node.item.type !== "object")
    {
        out(doc[coll]);
        return;
    }
    const title_key = node.item.title ?? "id";
    const sub_key = node.item.subtitle;
    out(doc[coll].map(item =>
    {
        if (coll === "rels")
        {
            return `${item.id}\t${item.from} ${item.dir === "two" ? "<->" : "->"} ${item.to}\t${item.text}`;
        }
        return `${item.id}\t${item[title_key] ?? ""}${sub_key ? "\t" + item[sub_key] : ""}`;
    }).join("\n"));
}

try
{
    const [cmd, ...rest] = args;
    args.splice(0, args.length, ...rest);
    switch (cmd)
    {
        case undefined:
        case "help":
            out(HELP);
            break;
        case "play":
            need(2, "play <指令> <演出>");
            out(play_command(file, args));
            break;
        case "ls":
            run_ls(args[0]);
            break;
        case "get":
            need(1, "get <路徑>");
            out(JSON.stringify(get_at(read_world(file).doc, args[0]), null, 2));
            break;
        case "find":
        {
            need(1, "find <文字>");
            const hits = [];
            find_text(read_world(file).doc, args[0].toLowerCase(), "", hits);
            out(hits);
            break;
        }
        case "refs":
        {
            need(1, "refs <集合>/<id>");
            const [coll, id] = split_path(args[0]);
            out(refs_to(read_world(file).doc, coll, id));
            break;
        }
        case "migrate-regions":
        {
            const { migrate_regions } = await import("../scripts/migrate_regions.mjs");
            out({ ok: true, rev: migrate_world(file, migrate_regions) });
            break;
        }
        case "check":
        {
            const errs = validate_doc(read_world(file).doc);
            const hard = errs.filter(e => !e.warn);
            out({ ok: !hard.length, errors: errs });
            if (hard.length)
            {
                process.exit(1);
            }
            break;
        }
        case "path":
        {
            need(2, "path <區域> <區域>");
            const { doc } = read_world(file);
            for (const region_id of args.slice(0, 2))
            {
                if (!ids_of(doc, "regions").includes(region_id))
                {
                    fail(`沒有區域 ${region_id}`);
                }
            }
            const res = shortest_path(doc, args[0], args[1]);
            if (!res)
            {
                fail(`${args[0]} 到 ${args[1]} 沒有路線相連`);
            }
            out(res);
            break;
        }
        case "schema":
            out(args[0] ? describe_world(world_schema_at(split_path(args[0])) ?? fail(`沒有 ${args[0]}`)) : describe_world());
            break;
        case "prompt":
        {
            need(1, "prompt <角色id>");
            const res = build_prompt(read_world(file).doc, args[0], {
                context: flags.context ?? "",
                scene_id: flags.scene ?? "",
            });
            if (flags.json)
            {
                out(res);
            }
            else
            {
                out(res.text);
                if (res.missing.length)
                {
                    process.stderr.write(`未定義的引用: ${res.missing.join(", ")}\n`);
                }
            }
            break;
        }
        case "set":
            need(2, "set <路徑> <值>");
            write_op({ op: "set", path: args[0], value: parse_val(args[1]) });
            break;
        case "patch":
            need(2, "patch <路徑> <JSON>");
            write_op({ op: "patch", path: args[0], value: JSON.parse(args[1]) });
            break;
        case "add":
            need(1, "add <清單路徑> [JSON]");
            write_op({ op: "add", path: args[0], value: args[1] === undefined ? undefined : parse_val(args[1]) });
            break;
        case "rm":
            need(1, "rm <路徑>");
            write_op({ op: "rm", path: args[0], cascade: !!flags.cascade });
            break;
        case "mv":
            need(2, "mv <集合>/<id> <新id>");
            write_op({ op: "mv", path: args[0], to: args[1] });
            break;
        case "reorder":
            need(2, "reorder <路徑> <index>");
            write_op({ op: "reorder", path: args[0], to: +args[1] });
            break;
        case "undo":
            out({ ok: true, ...undo_world(file) });
            break;
        case "export":
        {
            const { doc } = read_world(file);
            const errs = validate_doc(doc).filter(e => !e.warn);
            if (errs.length && !flags.force)
            {
                fail("驗證失敗, 無法匯出 (加 --force 略過)", errs);
            }
            const code = export_world_module(doc);
            if (flags.out)
            {
                const dest = path.resolve(flags.out);
                fs.mkdirSync(path.dirname(dest), { recursive: true });
                const tmp = `${dest}.${process.pid}.tmp`;
                fs.writeFileSync(tmp, code);
                fs.renameSync(tmp, dest);
                out({ ok: true, out: dest });
            }
            else
            {
                process.stdout.write(code);
            }
            break;
        }
        case "serve":
            serve_editor(file, { port: +(flags.port ?? 4170), host: flags.host ?? "127.0.0.1" });
            break;
        default:
            fail(`未知指令 ${cmd}; cast help 看用法`);
    }
}
catch (err)
{
    if (err instanceof OpError)
    {
        fail(err.message, err.errors);
    }
    if (err.code === "EEXIST")
    {
        fail(`檔案已存在或正在寫入 ${err.path}`);
    }
    if (err.code === "ENOENT")
    {
        fail(`找不到檔案 ${err.path}`);
    }
    throw err;
}
