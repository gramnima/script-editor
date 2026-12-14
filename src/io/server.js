// Local HTTP server for web UI: static whitelist, API endpoints, and SSE watch.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { export_world_module } from "../core/export.js";
import { OpError } from "../core/path.js";
import { validate_doc } from "../core/validate.js";
import { list_plays, read_play } from "./play.js";
import { commit_op, read_world, undo_world } from "./store.js";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const MIME_TYPES = {
    ".html": "text/html",
    ".js": "text/javascript",
    ".css": "text/css",
    ".svg": "image/svg+xml",
};
const STATIC_FILES = { "/": "web/index.html" };
const STATIC_RE = /^(?:web\/(?:[\w-]+\/)*[\w.-]+\.(?:html|js|css|svg)|src\/(?:schema|core)\/(?:[\w-]+\/)*[\w.-]+\.js)$/;

function send_json(res, code, body)
{
    res.writeHead(code, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(body));
}

function read_body(req)
{
    return new Promise((resolve, reject) =>
    {
        let buf = "";
        req.on("data", chunk => { buf += chunk; });
        req.on("end", () =>
        {
            try
            {
                resolve(JSON.parse(buf || "{}"));
            }
            catch (err)
            {
                reject(err);
            }
        });
    });
}

export function serve_editor(file, { port = 4170, host = "127.0.0.1" } = {})
{
    const clients = new Set();
    let last_rev = read_world(file).rev;

    function broadcast()
    {
        let cur;
        try
        {
            cur = read_world(file);
        }
        catch
        {
            return;
        }
        if (cur.rev === last_rev)
        {
            return;
        }
        last_rev = cur.rev;
        const msg = `data: ${JSON.stringify(cur)}\n\n`;
        for (const client of clients)
        {
            client.write(msg);
        }
    }

    let watch_timer = null;
    const watcher = fs.watch(path.dirname(file), (_, name) =>
    {
        if (name !== path.basename(file))
        {
            return;
        }
        clearTimeout(watch_timer);
        watch_timer = setTimeout(broadcast, 30);
    });

    const server = http.createServer(async (req, res) =>
    {
        const url = new URL(req.url, "http://x");
        try
        {
            if (url.pathname === "/api/plays" && req.method === "GET")
            {
                res.setHeader("Cache-Control", "no-store");
                const name = url.searchParams.get("name");
                if (name === null)
                {
                    return send_json(res, 200, list_plays(file));
                }
                try
                {
                    return send_json(res, 200, read_play(file, name));
                }
                catch (err)
                {
                    return send_json(res, err.code === "ENOENT" ? 404 : 422, { error: "無法讀取演出存檔" });
                }
            }
            if (url.pathname === "/api/doc")
            {
                return send_json(res, 200, { ...read_world(file), file: path.basename(file) });
            }
            if (url.pathname === "/api/events")
            {
                res.writeHead(200, {
                    "content-type": "text/event-stream",
                    "cache-control": "no-cache",
                    connection: "keep-alive",
                });
                res.write(": hi\n\n");
                clients.add(res);
                req.on("close", () => clients.delete(res));
                return;
            }
            if (url.pathname === "/api/op" && req.method === "POST")
            {
                const op = await read_body(req);
                const r = commit_op(file, op, { force: !!op.force });
                return send_json(res, 200, { rev: r.rev, path: r.path, id: r.id, errors: r.errors });
            }
            if (url.pathname === "/api/undo" && req.method === "POST")
            {
                return send_json(res, 200, undo_world(file));
            }
            if (url.pathname === "/api/export" && req.method === "GET")
            {
                const { doc } = read_world(file);
                const errs = validate_doc(doc).filter(e => !e.warn);
                if (errs.length)
                {
                    return send_json(res, 422, { error: "驗證失敗, 無法匯出", errors: errs });
                }
                res.writeHead(200, {
                    "content-type": "text/javascript; charset=utf-8",
                    "content-disposition": "attachment; filename=\"world_data.js\"",
                    "cache-control": "no-cache",
                });
                return res.end(export_world_module(doc));
            }

            const rel = STATIC_FILES[url.pathname] ?? url.pathname.slice(1);
            if (rel.includes("..") || !STATIC_RE.test(rel))
            {
                return send_json(res, 404, { error: "not found" });
            }
            res.writeHead(200, {
                "content-type": `${MIME_TYPES[path.extname(rel)]}; charset=utf-8`,
                "cache-control": "no-cache",
            });
            fs.createReadStream(path.join(ROOT_DIR, rel)).pipe(res);
        }
        catch (err)
        {
            send_json(res, err instanceof OpError ? 422 : 500, {
                error: err.message,
                errors: err.errors ?? [],
            });
        }
    });

    server.on("close", () =>
    {
        clearTimeout(watch_timer);
        watcher.close();
    });
    server.listen(port, host, () =>
    {
        console.log(`cast editor: http://${host}:${port}  (${file})`);
    });
    return server;
}
