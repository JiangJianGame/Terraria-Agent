import { callChatCompletion } from "./llm.js";
import type { ConversationMemory } from "./memory.js";
import { chatTools, runTool } from "./tools.js";

const MAX_TOOL_ROUNDS = 8;

/**
 * 基于工具调用循环向模型请求回复。
 *
 * 每轮先将当前内存快照发送给模型；若模型产生工具调用，就执行全部工具，
 * 将工具结果以 `role: "tool"` 消息追加到内存，再继续下一轮。达到安全上限
 * 后停止，防止模型或工具异常导致无限循环。
 */
export async function generateReply(memory: ConversationMemory): Promise<string> {
    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
        const message = await callChatCompletion(memory.getMessages(), chatTools);
        memory.addMessage(message);

        if (!message.tool_calls?.length) {
            return message.content ?? "";
        }

        for (const toolCall of message.tool_calls) {
            if (toolCall.type !== "function") {
                continue;
            }

            let toolArguments: unknown = {};

            try {
                toolArguments = JSON.parse(toolCall.function.arguments || "{}");
            } catch {
                toolArguments = {
                    error: "工具参数不是合法 JSON",
                    arguments: toolCall.function.arguments,
                };
            }

            const toolResult = await runTool(
                toolCall.function.name,
                toolArguments,
            );

            memory.addMessage({
                role: "tool",
                tool_call_id: toolCall.id,
                content: JSON.stringify(toolResult),
            });
        }
    }

    return "工具调用轮数已达到上限，请简化请求或稍后重试。";
}