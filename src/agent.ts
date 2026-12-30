import { callChatCompletion,type Message} from "./llm.js";
import { TERRARIA_SYSTEM_PROMPT } from "./systemPrompt.js";
import { chatTools, runTool } from "./tools.js";
import{appendRequestLog}from"./logger.ts"

/**
 * 基于工具调用循环向模型请求回复。
 *
 * 每轮先将当前内存快照发送给模型；若模型产生工具调用，就执行全部工具，
 * 将工具结果以 `role: "tool"` 消息追加到内存，再继续下一轮。达到安全上限
 * 后停止，防止模型或工具异常导致无限循环。
 */
export async function generateReply(histories:Message[],onDelta?:(text:string)=>void,onMessage?:(message:Message)=>void){

    //第一步：拼接会话申请信息
    const messages:Message[]=[
        {role:"system",content:TERRARIA_SYSTEM_PROMPT},
        ...histories
    ];

    //第二步：进入循环等待回答结果
   while(true)
   {

    //第三步：调用请求方法获取执行结果
    const answer=await callChatCompletion(messages,chatTools,onDelta);

    //第四步：将结果追加到会话数据
    messages.push(answer);
    onMessage?.(answer);

    //第六步：若没有工具调用就直接返回
    if(!answer.tool_calls?.length)return answer.content??"";

    //判断如果有工具调用就执行工具
    for(const call of answer.tool_calls)
    {

        if(call.type!="function")continue;
        const args=JSON.parse(call.function.arguments);
        const result=await runTool(call.function.name,args);

        appendRequestLog("调用工具",{name:call.function.name,args,result});

        //最后一步将工具结果追加到会话
        const toolMessage:Message={role:"tool",tool_call_id:call.id,content:JSON.stringify(result)};
        messages.push(toolMessage);
        onMessage?.(toolMessage);
    }
   }

    return "工具调用轮数已达到上限，请简化请求或稍后重试。";
}