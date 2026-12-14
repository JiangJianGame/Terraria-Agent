import readline from "node:readline/promises";
import { generateReply } from "./agent.js";
import { logConversationRound } from "./logger.js";
import { createConversationMemory } from "./memory.js";

// 创建终端交互接口，将标准输入绑定到问题提示，将标准输出绑定到回答展示。
const terminal = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
});

// 每个终端进程维护一份独立的对话内存。
const memory = createConversationMemory();
let round = 0;

/**
 * 命令行主循环。
 *
 * 每轮读取用户输入，遇到 `exit` 时退出；普通输入会追加到对话内存，
 * 然后交给 Agent 处理工具调用并输出最终回复。
 */
while (true) {
    const input = await terminal.question("你：");

    if (input.trim().toLowerCase() === "exit") {
        break;
    }

    round++;
    memory.addMessage({ role: "user", content: input });

    logConversationRound(round);
    console.log("助手：", await generateReply(memory));
}

terminal.close();