import type { Message } from "./llm.ts";
import { TERRARIA_SYSTEM_PROMPT } from "./systemPrompt.ts";

/**
 * 对一次完整的对话建立独立、可追加的内存上下文。
 *
 * 内存以系统提示词作为第一条消息，并按调用顺序保存后续的用户消息、
 * 模型消息和工具消息。返回的数组只供只读快照或模型请求使用，内部仍由
 * `addMessage` 统一追加，避免调用方绕过上下文维护逻辑。
 */
export function createConversationMemory() {
    const messages: Message[] = [
        { role: "system", content: TERRARIA_SYSTEM_PROMPT },
    ];

    return {
        /**
         * 将一条 OpenAI兼容消息追加到当前对话末尾。
         */
        addMessage: (message: Message) => {
            messages.push(message);
        },

        /**
         * 返回当前对话的只读快照，供模型请求或日志记录使用。
         */
        getMessages: (): readonly Message[] => messages,
    };
}

/** 对话内存的精确类型，用于 Agent 层的依赖注入和类型约束。 */
export type ConversationMemory = ReturnType<typeof createConversationMemory>;