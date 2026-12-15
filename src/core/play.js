import { OpError } from "./path.js";
import { build_prompt } from "./prompt.js";

function check(ok, message)
{
    if (!ok)
    {
        throw new OpError(message);
    }
}

function nonempty(value)
{
    return typeof value === "string" && value.trim().length > 0;
}

export function start_play(doc, id, director)
{
    const scene = doc.scenes.find(s => s.id === id);
    check(scene && nonempty(director), "需要有效場景與導演");
    const cast = [...new Set(scene.people)];
    check(cast.length && cast.every(key => doc.chars.some(c => c.id === key)), "需要有效參與人物");
    return {
        scene, director, present: cast, lines: [], pending: null, request: null, end: null,
        actors: Object.fromEntries(cast.map(key => [key, { finished: false, history: [] }])),
    };
}

function inform(state, audience, message)
{
    check(Array.isArray(audience) && audience.every(id => state.present.includes(id)), "接收者必須在場");
    for (const id of new Set(audience))
    {
        const actor = state.actors[id];
        if (state.pending?.id === id && message.kind !== "speech")
        {
            state.pending.finished = false;
        }
        actor.history.push(message);
        actor.finished = false;
    }
}

function publish(state, id, kind, text, audience = state.present)
{
    const line = { id, kind, text };
    state.lines.push(line);
    inform(state, id ? [...audience, id] : audience, line);
}

function interrupt(state)
{
    if (state.pending)
    {
        const { id, spoken } = state.pending;
        inform(state, [id], { interrupted_after: spoken });
        state.lines.findLast(line => line.kind === "speech").interrupted = true;
        state.pending = null;
    }
}

function speak(state)
{
    const turn = state.pending;
    check(turn, "沒有待續台詞");
    const part = turn.parts.shift();
    turn.spoken += part;
    publish(state, turn.id, "speech", part, turn.audience);
    if (!turn.parts.length)
    {
        state.actors[turn.id].finished = turn.finished;
        state.pending = null;
    }
}

function split_speech(text)
{
    return text.match(/[\s\S]*?(?:[.!?,;:\u3002\uff0c\uff1f\uff01\uff1b\u2026]+[\u300d\u300f"]*\s*|$)/gu).filter(Boolean);
}

function respond(state, event)
{
    const { id, action, finished, speech = "", behavior = "", audience } = event;
    check(state.present.includes(id) && state.pending?.id !== id, "無法輪詢此角色");
    check(["WAIT", "ACT", "SPEAK", "LEAVE", "BREAK"].includes(action), "未知動作");
    check(typeof finished === "boolean" && typeof behavior === "string", "需要 finished 布林值與有效動作描述");
    check(action === "SPEAK" ? nonempty(speech) : speech === "", "只有 SPEAK 可帶非空台詞");
    check(action !== "ACT" || nonempty(behavior), "ACT 缺少動作");
    check(audience === undefined || Array.isArray(audience), "audience 必須是陣列");
    state.actors[id].history.push({ self: { action, behavior, speech, finished,
        thought: event.thought, intention: event.intention, request: event.request } });
    if (event.request)
    {
        check(nonempty(event.request) && action === "WAIT" && !behavior, "請先用 WAIT 單獨提出設定問題");
        state.request = { id, question: event.request };
        state.actors[id].finished = false;
        return;
    }
    if (action === "SPEAK" || action === "BREAK")
    {
        interrupt(state);
    }
    if (behavior)
    {
        publish(state, id, "behavior", behavior, audience);
    }
    state.actors[id].finished = finished;
    if (action === "SPEAK")
    {
        event.parts ??= split_speech(speech);
        const parts = event.parts;
        check(Array.isArray(parts) && parts.every(nonempty) && parts.join("") === speech, "切句必須完整保留台詞");
        state.pending = { id, parts: [...parts], spoken: "", finished, audience };
        speak(state);
    }
    if (action === "LEAVE" || action === "BREAK")
    {
        publish(state, id, "action", action === "BREAK" ? "翻臉" : "離場");
        if (action === "BREAK")
        {
            state.end = "break";
        }
        else
        {
            state.present = state.present.filter(key => key !== id);
            if (state.pending?.audience)
            {
                state.pending.audience = state.pending.audience.filter(key => key !== id);
            }
        }
    }
}

export function apply_event(state, event)
{
    check(!state.end, "場景已結束");
    check(event && typeof event === "object", "需要事件物件");
    const { type, text, audience } = event;
    if (state.request)
    {
        const { id } = state.request;
        check(type === "review" && nonempty(text) && ["known", "detail", "proposal", "condition", "deny"].includes(event.decision),
            "先以 review 回覆設定請求");
        inform(state, [id], { answer: text });
        state.request = null;
    }
    else if (type === "reply")
    {
        respond(state, event);
    }
    else if (type === "next")
    {
        speak(state);
    }
    else if (type === "event" && nonempty(text))
    {
        publish(state, null, "event", text, audience);
    }
    else if (["brief", "condition"].includes(type) && nonempty(text))
    {
        inform(state, audience ?? [], { knowledge: text });
    }
    else
    {
        throw new OpError("無效事件或缺少 text");
    }
    if (!state.pending && !state.request && !state.end && state.present.every(id => state.actors[id].finished))
    {
        state.end = "consensus";
    }
}

export function actor_view(doc, state, id, revision)
{
    check(!state.end && !state.request && state.present.includes(id) && state.pending?.id !== id, "目前不可輪詢此角色");
    const { history } = state.actors[id];
    const { region } = state.scene;
    const chars = doc.chars.map(ch => ch.id === id ? { ...ch, region } : ch);
    const context = [region, ...history.map(h => h.text ?? h.knowledge ?? h.answer)].join("\n");
    const prompt = build_prompt({ ...doc, chars }, id, { context });
    return {
        revision, id, region, prompt: prompt.text,
        history: history.map(h => h.id ? { ...h, name: chars.find(ch => ch.id === h.id)?.name } : h),
        instructions: [
            "只扮演自己. history 是已感知內容, interrupted_after 表示你只說到該處. 可說謊或誤解.",
            "只回 JSON, action 選 WAIT/ACT/SPEAK/LEAVE/BREAK. behavior 只寫自己可見的動作.",
            "speech 只在 SPEAK 給完整原話. finished 表示此刻願結束, 可改變. BREAK 立即終止全場.",
            "需確認客觀設定時用 WAIT 加 request, 暫不演出. thought 只寫簡短角色心聲.",
        ],
        format: { action: "WAIT", behavior: "", speech: "", finished: false, thought: "", intention: "", request: "" },
    };
}

export function script_rows(state)
{
    const rows = [];
    for (const line of state.lines)
    {
        const last = rows.at(-1);
        if (line.kind === "speech" && last?.kind === "speech" && last.id === line.id && !last.interrupted)
        {
            last.text += line.text;
            last.interrupted = line.interrupted;
        }
        else
        {
            rows.push({ ...line });
        }
    }
    return rows;
}

export function script_text(doc, state)
{
    const names = new Map(doc.chars.map(c => [c.id, c.name]));
    return script_rows(state).map(line =>
    {
        const who = names.get(line.id) ?? "";
        return line.kind === "speech"
            ? who + ": " + line.text + (line.interrupted ? "--" : "")
            : "[" + who + (who ? " " : "") + line.text + "]";
    }).join("\n");
}
