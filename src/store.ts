import type{Message} from "./llm.ts";
import { db } from "./index_db.ts";
import { chatMessages, chats } from "./schema.ts";
import { asc, eq } from "drizzle-orm";

export type Session={
    id:string;
    userId:string;
    running:boolean;
    seq:number;
}

const running=new Map<string,boolean>();
const seqs=new Map<string,number>();

//新建会话
export function openSession(userId:string)
{
    const id=crypto.randomUUID();
    db.insert(chats).values({id,userId,createdAt:new Date()}).run();
    return id;
}

//获取会话
export function getSession(userId:string,sessionId:string)
{
    const row=db.select().from(chats).where(eq(chats.id,sessionId)).get();
    if(!row)return null;
    if(row.userId!==userId)return "forbidden" as const;//防止被窜台
    return {
        id:row.id,
        userId:row.userId,
        running:running.get(row.id)??false,
        seq:seqs.get(row.id)??0,
    }satisfies Session;
}

//获取会话摘要列表
export function listSessions(userId:string)
{
    return db.select().from(chats).where(eq(chats.userId,userId)).orderBy(asc(chats.createdAt)).all().map((session)=>{
        const stored=db.select().from(chatMessages).where(eq(chatMessages.chatId,session.id)).orderBy(asc(chatMessages.id)).all();
        const first=stored.map((row)=>JSON.parse(row.body)as Message).find((message)=>message.role=="user"&&typeof message.content=="string");
        return {id:session.id,preview:typeof first?.content=="string"?first.content:"" };
    });
}

//返回消息会话
export function load(userId:string,sessionId:string)
{
    const session=getSession(userId,sessionId);
    if(session==="forbidden"||session==null)return session;
    return db.select().from(chatMessages).where(eq(chatMessages.chatId,sessionId)).orderBy(asc(chatMessages.id)).all().map((row)=>JSON.parse(row.body)as Message);
}

//追加会话
export function append(userId:string,chatId:string,message:Message)
{
    const session=getSession(userId,chatId);
    if(session=="forbidden"||session==null)return session;
    db.insert(chatMessages).values({chatId,body:JSON.stringify(message)}).run();
    return session;
}

//会话内单调递增序号生成器
export function nextSeq(session:Session)
{
    session.seq+=1;
    seqs.set(session.id,session.seq);
    return session.seq;
}

export function finishSessionTurn(sessionId:string)
{
    running.delete(sessionId);
}

//开始一轮会话"的入口函数
export function startSessionTurn(userId:string,sessionId?:string)
{
    if(!sessionId)//如果没有传入会话id就证明这里需要创建一个会话
    {
        const id=openSession(userId);//创建一个会话
        const session=getSession(userId,id);//获取创建的会话
        if(session=="forbidden"||session==null)return {ok:false as const,error:"mission"as const};
        running.set(id,true);
        session.running=true;
        return {ok:true as const,session,created:true};
    }


    const session=getSession(userId,sessionId);//这里就是获取会话
    if(session=="forbidden")return {ok:false as const,error:"forbidden"as const};
    if(session==null)return{ok:false as const,error:"missing" as const};
    if(session.running)return {ok:false as const,error:"busy" as const};
    running.set(session.id,true);
    session.running=true;
    return{ok:true as const,session,created:false};
}
