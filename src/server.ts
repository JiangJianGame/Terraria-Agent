import { Hono } from "hono";
import type { Context } from "hono";
import { streamSSE } from "hono/streaming";
import { finishSessionTurn, listSessions, startSessionTurn } from "./store.ts";
import { runTurn } from "./turn.ts";
import { auth } from "./auth.ts";

type Env = { Variables: { userId: string } };

export const app = new Hono<Env>();

// ==================== 身份认证路由 ====================

// 注册认证相关路由
// /api/auth/*：匹配 /api/auth/ 路径下的所有子路由
// auth.handler：将请求交给认证模块处理
// 注意：这里的认证路由放在全局认证中间件之前，
// 因此登录、注册等认证请求不会被下面的登录检查拦截。
app.all("/api/auth/*",(c)=>auth.handler(c.req.raw));

// ==================== 全局身份认证中间件 ====================
// 中间件会在对应路由处理函数之前执行
app.use("*", async (c, next) => {
    const session=await auth.api.getSession({headers:c.req.raw.headers});
    if (!session) return c.json({ error: "未登录" }, 401);
    c.set("userId", session.user.id);
    await next();
})

// 从当前 HTTP 请求的请求头中获取登录会话信息
app.get("/sessions", (c) => {
    const userId = c.get("userId");
    const items = listSessions(userId);
    console.log(`用户${userId} 查看会话， 共${items.length}个`);
    return c.json({ sessions: items });
})

app.post("/messages", (c) => messageTurn(c));
app.post("/chats/:id/messages", (c) => messageTurn(c, c.req.param("id")));

async function messageTurn(c: Context<Env>, sessionId?: string) {

    //检测请求信息是否符合标准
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
        if(started.error=="busy")return c.json({error:"当前会话正在处理中，请稍后再试"},409);
        return c.json({error:"没有这个会话！"},404);
        }
    if(started.created)console.log(`用户${userId}创建会话${started.session.id}`);
    const id=started.session.id;
    return streamSSE(c,async (stream)=>{
        try {
            await stream.writeSSE({event:"chat",data:JSON.stringify({chatId:id})});
            if (!stream.aborted) {
                await runTurn(userId,id,text,(event,data)=>stream.writeSSE({event,data:JSON.stringify(data)}));
            }
        } finally {
            finishSessionTurn(id);
        }
    });
}

export function listen(port=3000)
{
    Bun.serve({port, hostname:"127.0.0.1",fetch:app.fetch});
    console.log(`http://127.0.0.1:${port}`);
}
