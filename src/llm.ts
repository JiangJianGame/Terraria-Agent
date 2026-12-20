import OpenAI from "openai";
import { appendRequestLog } from "./logger.js";

export type Message = OpenAI.Chat.ChatCompletionMessageParam;
export type Tool = OpenAI.Chat.ChatCompletionTool;

//定义一个openai请求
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
    onDelta?:(text:string)=>void,
) {

    //判断是否配置key
    if (!process.env.SILICONFLOW_API_KEY) {
        throw new Error("未配置 SILICONFLOW_API_KEY，请检查环境变量或 .env 文件。");
    }

    //拼接请求信息
    const request = {
        model: "deepseek-ai/DeepSeek-V4-Flash",
        messages: [...messages],
        tools: tools?.length ? [...tools] : undefined,
        stream: true as const,
        stream_options: { include_usage: true },
    };

    //打印请求信息
    appendRequestLog("request", request);

    //获取LLM返回的数据流
    const stream = await client.chat.completions.create(request);

    let currentFullContent = "";//完整数据流
    const currentFullToolsCall: { id: string; name: string; args: string }[] = [];//完成工具调用流

    //处理字节流
    for await (const streamContent of stream) {
        const delta=streamContent.choices[0]?.delta;

        if(!delta)continue;
        if(delta.content){
            currentFullContent+=delta.content;
            onDelta?.(delta.content);
        }
        for(const toolcall of delta.tool_calls??[])
        {
            const current=currentFullToolsCall[toolcall.index];
            if(current)
            {
                if(toolcall.id)current.id+=toolcall.id;
                if(toolcall.function?.name)current.name+=toolcall.function.name;
                if(toolcall.function?.arguments)current.args+=toolcall.function.arguments;
            }
            else
            {
                currentFullToolsCall[toolcall.index]={
                    id:toolcall.id??"",
                    name:toolcall.function?.name??"",
                    args:toolcall.function?.arguments??"",
                }
            }
        }
    }

    //拼接最终要返回的信息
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