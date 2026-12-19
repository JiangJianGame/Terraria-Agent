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
        stream: true as const,
        stream_options: { include_usage: true },
    };

    appendRequestLog("request", request);
    const stream = await client.chat.completions.create(request);

    let currentFullContent = "";
    const currentFullToolsCall: { id: string; name: string; args: string }[] = [];

    for await (const streamContent of stream) {
        // if (streamContent.usage) {
        //     console.log(`输出了 ${streamContent.usage.completion_tokens} tokens，输入了 ${streamContent.usage.prompt_tokens} tokens`,);
        // }

        // include_usage 会额外发送一个只有 usage、没有 choices 的末尾数据块。
        const currentData = streamContent.choices[0]?.delta;
        if (!currentData) {
            continue;
        }

        if (typeof currentData.content === "string") {
            currentFullContent += currentData.content;
            process.stdout.write(currentData.content);
        }

        for (const toolCallDelta of currentData.tool_calls ?? []) {
            const toolCall = currentFullToolsCall[toolCallDelta.index] ?? {
                id: "",
                name: "",
                args: "",
            };

            if (toolCallDelta.id) {
                toolCall.id += toolCallDelta.id;
            }
            if (toolCallDelta.function?.name) {
                toolCall.name += toolCallDelta.function.name;
            }
            if (toolCallDelta.function?.arguments) {
                toolCall.args += toolCallDelta.function.arguments;
            }

            currentFullToolsCall[toolCallDelta.index] = toolCall;
        }
    }

    const message = {
        role: "assistant" as const,
        content: currentFullContent || null,
        tool_calls: currentFullToolsCall.length
            ? currentFullToolsCall.map((toolCall) => ({
                  id: toolCall.id,
                  type: "function" as const,
                  function: { name: toolCall.name, arguments: toolCall.args },
              }))
            : undefined,
    };

    appendRequestLog("返回", message);

    return message;
}