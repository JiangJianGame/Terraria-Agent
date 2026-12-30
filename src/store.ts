import type{Message} from "./llm.ts";

export type Session={
    id:string;
    userId:string;
    message:Message[];
    running:boolean;
    seq:number;
}

//用户列表
const users=new Map<string,{id:string}>();
//会话列表
const sessions=new Map<string,Session>();

//存入用户信息
export function ensureUser(userId:string)
{
    users.set(userId,{id:userId});
}

//新建会话
export function openSession(userId:string)
{
    const id=crypto.randomUUID();
    sessions.set(id,{id,userId,message:[],running:false,seq:0});
    return id;
}

//获取会话
export function getSession(userId:string,sessionId:string)
{
    const session=sessions.get(sessionId);
    if(!session)return null;
    if(session.userId!=userId)return "forbidden" as const;//防止被窜台
    return session;
}

//获取会话摘要列表
export function listSessions(userId:string)
{
    return[...sessions.values()].filter((session)=>session.userId==userId).map((session)=>{
        const first=session.message.find((message)=>message.role=="user"&&typeof message.content=="string");
        return {id:session.id,preview:typeof first?.content=="string"?first.content:"" };
    });
}

//返回消息会话
export function load(userId:string,sessionId:string)
{
    const session=getSession(userId,sessionId);
    if(session==="forbidden"||session==null)return session;
    return session.message;
}

//追加会话
export function append(userId:string,sessionId:string,message:Message)
{
    const session=getSession(userId,sessionId);
    if(session=="forbidden"||session==null)return session;
    session.message.push(message);
    return session;
}

//会话内单调递增序号生成器
export function nextSeq(session:Session)
{
    session.seq+=1;
    return session.seq;
}

//开始一轮会话"的入口函数
export function startSessionTurn(userId:string,sessionId?:string)
{
    if(!sessionId)//如果没有传入会话id就证明这里需要创建一个会话
    {
        const id=openSession(userId);//创建一个会话
        const session=sessions.get(id);//获取创建的会话
        if(!session)return {ok:false as const,error:"mission"as const};
        session.running=true;
        return {ok:true as const,session,created:true};
    }


    const session=getSession(userId,sessionId);//这里就是获取会话
    if(session=="forbidden")return {ok:false as const,error:"forbidden"as const};
    if(session==null)return{ok:false as const,error:"missing" as const};
    if(session.running)return {ok:false as const,error:"busu" as const};
    session.running=true;
    return{ok:true as const,session,created:false};
}