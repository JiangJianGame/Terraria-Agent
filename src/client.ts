import { createInterface } from "node:readline/promises";

type LoginResponse = {
    token: string;
};

type SessionSummary = {
    id: string;
    preview: string;
};

type SessionEvent = {
    sessionId?: string;
    text?: string;
    message?: string;
};

const terminal = createInterface({
    input: process.stdin,
    output: process.stdout,
});

async function responseError(response: Response) {
    const body = await response.text();
    try {
        const parsed: unknown = JSON.parse(body);
        if (typeof parsed === "object" && parsed !== null && "error" in parsed && typeof parsed.error === "string") {
            return parsed.error;
        }
    } catch {
        return body || response.statusText;
    }
    return body || response.statusText;
}

async function getSessions(baseUrl: string, token: string) {
    const response = await fetch(`${baseUrl}/sessions`, {
        headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) {
        throw new Error(`获取会话失败 (${response.status}): ${await responseError(response)}`);
    }

    const result = await response.json() as { sessions?: SessionSummary[] };
    if (!Array.isArray(result.sessions)) throw new Error("服务器返回的会话列表格式无效。");
    return result.sessions;
}

function parseEvent(block: string) {
    let event = "message";
    const data: string[] = [];

    for (const line of block.split("\n")) {
        if (!line || line.startsWith(":")) continue;
        const separator = line.indexOf(":");
        const field = separator < 0 ? line : line.slice(0, separator);
        const value = separator < 0 ? "" : line.slice(separator + 1).replace(/^ /, "");
        if (field === "event") event = value;
        if (field === "data") data.push(value);
    }

    return { event, data: data.join("\n") };
}

async function* readEvents(stream: ReadableStream<Uint8Array>) {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (value) buffer += decoder.decode(value, { stream: !done });
            buffer = buffer.replace(/\r\n/g, "\n");

            let separator = buffer.indexOf("\n\n");
            while (separator >= 0) {
                const block = buffer.slice(0, separator);
                buffer = buffer.slice(separator + 2);
                if (block) yield parseEvent(block);
                separator = buffer.indexOf("\n\n");
            }

            if (done) {
                if (buffer.trim()) yield parseEvent(buffer);
                return;
            }
        }
    } finally {
        reader.releaseLock();
    }
}

async function main() {
    const baseUrl = (process.env.TERRARIA_AGENT_URL ?? "http://127.0.0.1:3000").replace(/\/+$/, "");
    const userId = (process.argv[2] ?? await terminal.question("用户 ID: ")).trim();
    if (!userId) throw new Error("用户 ID 不能为空。");

    const loginResponse = await fetch(`${baseUrl}/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
    });
    if (!loginResponse.ok) {
        throw new Error(`登录失败 (${loginResponse.status}): ${await responseError(loginResponse)}`);
    }

    const login = await loginResponse.json() as LoginResponse;
    if (!login.token) throw new Error("登录响应中缺少 token。");

    console.log(`已连接到 ${baseUrl}。输入 /session 查看会话，/use <会话ID> 切换会话，/exit 退出。`);
    let sessionId: string | undefined;

    while (true) {
        const text = (await terminal.question("\n你: ")).trim();
        if (text === "/exit" || text === "/quit") return;
        if (!text) continue;

        const [command, ...args] = text.split(/\s+/);
        if (command === "/session") {
            try {
                const sessions = await getSessions(baseUrl, login.token);
                if (!sessions.length) {
                    console.log("没有可用会话。");
                } else {
                    for (const session of sessions) {
                        const active = session.id === sessionId ? " (当前)" : "";
                        console.log(`${session.id}${active}\t${session.preview || "（暂无消息）"}`);
                    }
                }
            } catch (error) {
                console.error(error instanceof Error ? error.message : error);
            }
            continue;
        }

        if (command === "/use") {
            if (args.length !== 1) {
                console.log("用法: /use <会话ID>");
                continue;
            }

            try {
                const sessions = await getSessions(baseUrl, login.token);
                const selected = sessions.find((session) => session.id === args[0]);
                if (!selected) {
                    console.log("找不到该会话，可能已被服务端清除；可用 /session 查看会话。");
                } else {
                    sessionId = selected.id;
                    console.log(`已切换到会话 ${sessionId}`);
                }
            } catch (error) {
                console.error(error instanceof Error ? error.message : error);
            }
            continue;
        }

        const path = sessionId
            ? `/sessions/${encodeURIComponent(sessionId)}/messages`
            : "/messages";
        const response = await fetch(`${baseUrl}${path}`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${login.token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({ text }),
        });
        if (!response.ok) {
            console.error(`请求失败 (${response.status}): ${await responseError(response)}`);
            continue;
        }
        if (!response.body) throw new Error("服务器没有返回消息流。");

        process.stdout.write("助手: ");
        let receivedToken = false;
        for await (const item of readEvents(response.body)) {
            if (!item.data) continue;
            const payload = JSON.parse(item.data) as SessionEvent;
            if (payload.sessionId) sessionId = payload.sessionId;

            if (item.event === "token" && typeof payload.text === "string") {
                process.stdout.write(payload.text);
                receivedToken = true;
            } else if (item.event === "done" && !receivedToken && typeof payload.text === "string") {
                process.stdout.write(payload.text);
            } else if (item.event === "error") {
                console.error(`\n本轮失败: ${payload.message ?? "未知错误"}`);
            }
        }
        process.stdout.write("\n");
    }
}

try {
    await main();
} catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
} finally {
    terminal.close();
}
