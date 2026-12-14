import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const LAYER_MAP = new Map([
    ["src/schema", 0],
    ["src/core", 1],
    ["src/io", 2],
    ["bin", 3],
    ["web", 3],
    ["tools", 3],
]);
const CODE_DIRS = ["src", "bin", "web", "tools", "scripts"];
const ISOLATED_DIRS = ["src/schema", "src/core"];
const FORBIDDEN_GLOBALS = ["window", "document", "localStorage", "sessionStorage", "location", "fetch", "EventSource", "process"];
const FORBIDDEN_NODE_RE = /["']node:[^"']+["']/;
const MAX_FILE_LINES = 400;
const SKIP_DIRS = new Set([".git", "node_modules", ".claude", "data"]);
const EXCLUDED_FILES = new Set(["web/theme.js"]);
const CODE_EXTS = new Set([".js", ".mjs"]);
const TEXT_EXTS = new Set([".md", ".js", ".mjs"]);
const FULL_WIDTH_REGEX = /[\u3000-\u303F\uFF01-\uFF60]/;

function rel_path(file_path)
{
    return path.relative(ROOT_DIR, file_path).replaceAll("\\", "/");
}

function walk_files(dir_path, exts, out = [])
{
    if (!fs.existsSync(dir_path))
    {
        return out;
    }
    for (const entry of fs.readdirSync(dir_path, { withFileTypes: true }))
    {
        if (SKIP_DIRS.has(entry.name))
        {
            continue;
        }
        const full_path = path.join(dir_path, entry.name);
        if (entry.isDirectory())
        {
            walk_files(full_path, exts, out);
        }
        else if (entry.isFile() && exts.has(path.extname(entry.name)))
        {
            if (!EXCLUDED_FILES.has(rel_path(full_path)))
            {
                out.push(full_path);
            }
        }
    }
    return out;
}

function line_at(text, index)
{
    let line = 1;
    for (let i = 0; i < index; i++)
    {
        if (text[i] === "\n")
        {
            line++;
        }
    }
    return line;
}

function mask_js(source, mask_strings)
{
    let out = "";
    let i = 0;
    while (i < source.length)
    {
        const ch = source[i];
        const next = source[i + 1];
        if (ch === "/" && next === "/")
        {
            while (i < source.length && source[i] !== "\n")
            {
                out += " ";
                i++;
            }
            continue;
        }
        if (ch === "/" && next === "*")
        {
            out += "  ";
            i += 2;
            while (i < source.length && !(source[i] === "*" && source[i + 1] === "/"))
            {
                out += source[i] === "\n" ? "\n" : " ";
                i++;
            }
            if (i < source.length)
            {
                out += "  ";
                i += 2;
            }
            continue;
        }
        if (ch === "\"" || ch === "'" || ch === "`")
        {
            const quote = ch;
            out += quote;
            i++;
            while (i < source.length)
            {
                const cur = source[i];
                if (cur === "\\")
                {
                    out += mask_strings ? "  " : source.slice(i, i + 2);
                    i += 2;
                    continue;
                }
                if (cur === quote)
                {
                    out += quote;
                    i++;
                    break;
                }
                out += cur === "\n" ? "\n" : (mask_strings ? " " : cur);
                i++;
            }
            continue;
        }
        out += ch;
        i++;
    }
    return out;
}

function layer_of(rel)
{
    for (const [prefix, rank] of LAYER_MAP)
    {
        if (rel === prefix || rel.startsWith(`${prefix}/`))
        {
            return { prefix, rank };
        }
    }
    return null;
}

function check_layer_deps()
{
    const errors = [];
    let scanned = 0;
    const import_regex = /(?:import|export)\s+(?:[\s\S]*?\s+from\s+)?["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)/g;

    for (const prefix of LAYER_MAP.keys())
    {
        const files = walk_files(path.join(ROOT_DIR, prefix), CODE_EXTS);
        for (const file_path of files)
        {
            scanned++;
            const src_rel = rel_path(file_path);
            const src_layer = layer_of(src_rel);
            const masked = mask_js(fs.readFileSync(file_path, "utf8"), false);
            import_regex.lastIndex = 0;
            let match;
            while ((match = import_regex.exec(masked)) !== null)
            {
                const spec = match[1] ?? match[2];
                if (!spec || (!spec.startsWith(".") && !spec.startsWith("/")))
                {
                    continue;
                }
                const target_abs = spec.startsWith("/")
                    ? path.join(ROOT_DIR, spec.slice(1))
                    : path.resolve(path.dirname(file_path), spec);
                const target_rel = rel_path(target_abs);
                if (target_rel.startsWith(".."))
                {
                    continue;
                }
                const dst_layer = layer_of(target_rel);
                if (!dst_layer)
                {
                    continue;
                }
                const ln = line_at(masked, match.index);
                if (dst_layer.rank > src_layer.rank)
                {
                    errors.push(`${src_rel}:${ln} (${src_layer.prefix} -> ${dst_layer.prefix} via "${spec}")`);
                }
                else if (src_layer.prefix === "web" && (dst_layer.prefix === "src/io" || dst_layer.prefix === "bin"))
                {
                    errors.push(`${src_rel}:${ln} (web must not import ${dst_layer.prefix} via "${spec}")`);
                }
                else if (src_layer.prefix === "bin" && dst_layer.prefix === "web")
                {
                    errors.push(`${src_rel}:${ln} (bin must not import web via "${spec}")`);
                }
            }
        }
    }
    return { name: "layer_deps", scanned, errors };
}

function check_core_isolation()
{
    const errors = [];
    let scanned = 0;
    const global_regex = new RegExp(`\\b(${FORBIDDEN_GLOBALS.join("|")})\\b`);

    for (const dir of ISOLATED_DIRS)
    {
        const files = walk_files(path.join(ROOT_DIR, dir), CODE_EXTS);
        for (const file_path of files)
        {
            scanned++;
            const raw = fs.readFileSync(file_path, "utf8");
            const no_comments = mask_js(raw, false).split(/\r?\n/);
            const no_strings = mask_js(raw, true).split(/\r?\n/);
            for (let i = 0; i < no_strings.length; i++)
            {
                const hit_global = global_regex.exec(no_strings[i]);
                if (hit_global)
                {
                    errors.push(`${rel_path(file_path)}:${i + 1} (forbidden "${hit_global[1]}")`);
                }
                const hit_node = FORBIDDEN_NODE_RE.exec(no_comments[i]);
                if (hit_node)
                {
                    errors.push(`${rel_path(file_path)}:${i + 1} (forbidden ${hit_node[0]})`);
                }
            }
        }
    }
    return { name: "core_isolation", scanned, errors };
}

function check_file_lines()
{
    const errors = [];
    let scanned = 0;
    for (const dir of CODE_DIRS)
    {
        for (const file_path of walk_files(path.join(ROOT_DIR, dir), CODE_EXTS))
        {
            scanned++;
            const raw = fs.readFileSync(file_path, "utf8");
            const count = raw.length === 0 ? 0 : raw.split(/\r?\n/).length;
            if (count > MAX_FILE_LINES)
            {
                errors.push(`${rel_path(file_path)} (${count} lines > ${MAX_FILE_LINES})`);
            }
        }
    }
    return { name: "file_line_ceiling", scanned, errors };
}

function check_ascii_punctuation()
{
    const errors = [];
    const files = walk_files(ROOT_DIR, TEXT_EXTS);
    for (const file_path of files)
    {
        const lines = fs.readFileSync(file_path, "utf8").split(/\r?\n/);
        for (let i = 0; i < lines.length; i++)
        {
            if (FULL_WIDTH_REGEX.test(lines[i]))
            {
                errors.push(`${rel_path(file_path)}:${i + 1}`);
            }
        }
    }
    return { name: "ascii_punctuation", scanned: files.length, errors };
}

function main()
{
    const results = [
        check_layer_deps(),
        check_core_isolation(),
        check_file_lines(),
        check_ascii_punctuation(),
    ];

    let failed = false;
    for (const res of results)
    {
        if (res.errors.length === 0)
        {
            console.log(`PASS ${res.name} (${res.scanned} files)`);
        }
        else
        {
            failed = true;
            console.log(`FAIL ${res.name} (${res.errors.length} violations in ${res.scanned} files)`);
            for (const err of res.errors)
            {
                console.log(`  - ${err}`);
            }
        }
    }
    process.exit(failed ? 1 : 0);
}

main();
