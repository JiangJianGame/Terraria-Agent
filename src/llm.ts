import OpenAI from "openai";
import { appendRequestLog } from "./logger.js";

export type Message = OpenAI.Chat.ChatCompletionMessageParam;
export type Tool = OpenAI.Chat.ChatCompletionTool;

const client = new OpenAI({
    apiKey: process.env.SILICONFLOW_API_KEY,
    baseURL: "https://api.siliconflow.cn/v1",
});

/**
 * 调用 DeepSeek兼容的聊天补全接口。
 *
 * 当前服务商使用 SiliconFlow 的 OpenAI兼容协议，因而复用官方 OpenAI
 * SDK 类型和请求格式。消息数组与工具描述均由调用方传入，便于保留完整
 * 对话上下文并让 Agent 层决定何时执行工具。
 */
export async function callChatCompletion(
    messages: readonly Message[],
    tools?: readonly Tool[],
) {
    if (!process.env.SILICONFLOW_API_KEY) {
        throw new Error("未配置 SILICONFLOW_API_KEY，请检查环境变量或 .env 文件。");
    }

    const request = {
        model: "deepseek-ai/DeepSeek-V4-Flash",
        messages: [...messages],
        tools: tools?.length ? [...tools] : undefined,
    };

    appendRequestLog("request", request);
    const response = await client.chat.completions.create(request);
    appendRequestLog("response", response);

    const usage = response.usage;
    console.log(
        `Token usage: prompt=${usage?.prompt_tokens ?? 0}, completion=${usage?.completion_tokens ?? 0}, total=${usage?.total_tokens ?? 0}`,
    );

    return response.choices[0].message;
}