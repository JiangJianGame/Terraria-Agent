import { Hono } from "hono";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { login, userIdOf } from "./tokens";
import { listSessions, startSessionTurn } from "./store.ts";
import { runTurn } from "./turn.ts";

type Env = { Variables: { userId: string } };

export const app = new Hono<Env>();

app.post("/login", async (c) => {
    let body: unknown;
    try {
        body = await c.req.json();
    }
    catch {
        return c.json({ error: "请求体不是合法 JSON" }, 400);
    }

    const userId = typeof body === "object" && body !== null && "userId" in body ? body.userId : undefined;
    if (typeof userId !== "string" || userId.length == 0) return c.json({ error: "缺少 userId" }, 400);
    const token = login(userId);
    console.log(`用户${userId}登录`);
    return c.json({ token, userId });
});

app.use("*", async (c, next) => {
    const header = c.req.header("authorization");
    const token = header?.match(/^Bearer\s+(\S+)$/i)?.[1] ?? null;
    const userId = token == null ? null : userIdOf(token);
    if (!userId) return c.json({ error: "未登录" }, 401);
    c.set("userId", userId);
    await next();
})

app.get("/sessions", (c) => {
    const userId = c.get("userId");
    const items = listSessions(userId);
    console.log(`用户${userId} 查看会话， 共${items.length}个`);
    return c.json({ sessions: items });
})

app.post("/messages", (c) => messageTurn(c));
app.post("/sessions/:id/messages", (c) => messageTurn(c, c.req.param("id")));

async function messageTurn(c: Context<Env>, sessionId?: string) {
    let body: unknown;
    try {
        body = await c.req.json();
    }
    catch {
        return c.json({ error: "请求体不是合法 JSON" }, 400);
    }

    const text = typeof body === "object" && body !== null && "text" in body ? body.text : undefined;
    if (typeof text !== "string" || text.length == 0) return c.json({ error: "缺少 text" }, 400);

    const userId = c.get("userId");
    const started = startSessionTurn(userId, sessionId);
    if (!started.ok) {
        if (started.error == "forbidden") {
            console.log(`用户${userId}拒绝访问会话 ${sessionId ?? ""}`);
            return c.json({ error: "这个会话不属于当前用户" },403);
        }
        if(started.error=="busu")return c.json({error:"当前会话正在处理中，请稍后再试"},409);
        return c.json({error:"没有这个会话！"},404);
        }
    if(started.created)console.log(`用户${userId}创建会话${started.session.id}`);
    const id=started.session.id;
    return streamSSE(c,async (stream)=>{
        await stream.writeSSE({event:"seddion0",data:JSON.stringify({sessionId:id})});
        await runTurn(userId,id,text,(event,data)=>stream.writeSSE({event,data:JSON.stringify(data)}));
    });
}

export function listen(port=3000)
{
    Bun.serve({port, hostname:"127.0.0.1",fetch:app.fetch});
    console.log(`http://127.0.0.1:${port}`);
}
