// NPC system prompt builder for offline director roleplay pipeline.
import { GRADES } from "../schema/world.js";
import { build_tag_maps, expand_refs } from "./tags.js";

function grade_label(v)
{
    return GRADES[v] ?? String(v);
}

export function lore_hit(entry, context)
{
    if (!entry.keys.length)
    {
        return "always";
    }
    const lower = context.toLowerCase();
    return entry.keys.some(k => k && lower.includes(k.toLowerCase())) ? "keyed" : null;
}

function stance_text(doc, stance)
{
    return (doc.stance_axes ?? []).map(ax =>
    {
        const v = stance[ax.id] ?? 0;
        if (v === 0)
        {
            return `${ax.left}/${ax.right}: 中間`;
        }
        return `${ax.left}/${ax.right}: 偏${v < 0 ? ax.left : ax.right} ${Math.abs(v)}/5`;
    }).join("; ");
}

function rel_lines(doc, ch)
{
    const label_of = id =>
    {
        const other = doc.chars.find(y => y.id === id);
        return other ? `${other.name} (${other.role})` : id;
    };
    const out = [];
    for (const rel of doc.rels)
    {
        if (rel.from === ch.id && rel.text)
        {
            out.push(`對 ${label_of(rel.to)}: ${rel.text}`);
        }
        else if (rel.from === ch.id)
        {
            out.push(`與 ${label_of(rel.to)} 相識`);
        }
        else if (rel.to === ch.id && rel.dir === "two")
        {
            const back_text = rel.back || rel.text;
            out.push(back_text ? `對 ${label_of(rel.from)}: ${back_text}` : `與 ${label_of(rel.from)} 相識`);
        }
    }
    return out;
}

export function build_prompt(doc, char_id, { context = "", scene_id = "" } = {})
{
    const ch = doc.chars.find(x => x.id === char_id);
    if (!ch)
    {
        throw new Error(`找不到角色 ${char_id}`);
    }
    const sections = [];
    const add = (title, lines) =>
    {
        const body_lines = lines.filter(Boolean);
        if (body_lines.length)
        {
            sections.push({ title, body: body_lines.join("\n") });
        }
    };
    const used = { lore: [], secrets: [], scene: scene_id || null };

    add("演出規則", doc.rules.map(r => `- ${r}`));

    const lore_blocks = [];
    for (const entry of doc.lore)
    {
        const hit = lore_hit(entry, context);
        if (!hit)
        {
            continue;
        }
        used.lore.push({ id: entry.id, hit });
        lore_blocks.push(`### ${entry.title}\n${entry.text}`);
    }
    add("世界 (一般人都知道)", lore_blocks);

    if (scene_id)
    {
        const scene = doc.scenes.find(x => x.id === scene_id);
        if (!scene)
        {
            throw new Error(`找不到場景 ${scene_id}`);
        }
        const people = scene.people.map(id => doc.chars.find(x => x.id === id)?.name ?? id);
        add(`當下場景: ${scene.title}`, [
            `區域: ${scene.region}`,
            scene.background && `事發背景: ${scene.background}`,
            people.length && `參與人物: ${people.join(", ")}`,
            scene.dialogue && `對話情境 (由 LLM 即時對戲, 不預設台詞): ${scene.dialogue}`,
        ]);
    }

    const counted = doc.axes.filter(ax => !ax.no_avg);
    const avg = counted.length
        ? counted.reduce((sum, ax) => sum + (ch.stats[ax.id] ?? 0), 0) / counted.length
        : 0;

    add(`你是 ${ch.name}`, [
        `身分: ${ch.role}${ch.region ? `; 目前在: ${ch.region}` : ""}`,
        ch.summary && `概要: ${ch.summary}`,
        ch.persona && `個性: ${ch.persona}`,
        `立場傾向: ${stance_text(doc, ch.stance)}`,
        `能力 (F 最低 ... C 普通 ... S+ 超凡): ${doc.axes.map(ax => `${ax.name} ${grade_label(ch.stats[ax.id])}`).join(", ")}; 平均約 ${grade_label(Math.round(avg))}`,
    ]);

    add("說話方式", [ch.voice]);

    const secrets = ch.knows.map(id => doc.secrets.find(s => s.id === id)).filter(Boolean);
    used.secrets = secrets.map(s => s.id);
    add("只有你和少數人知道的事", [
        ...secrets.map(s => `- ${s.text}`),
        secrets.length && ch.guard && `守密方式: ${ch.guard}`,
    ]);

    add("你與其他人的關係", rel_lines(doc, ch).map(line => `- ${line}`));

    const missing = new Set();
    const maps = build_tag_maps(doc);
    for (const sec of sections)
    {
        sec.body = expand_refs(doc, sec.body, missing, maps);
    }
    const text = sections.map(sec => `## ${sec.title}\n${sec.body}`).join("\n\n");
    return { text, sections, used, missing: [...missing] };
}
