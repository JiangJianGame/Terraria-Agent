import readline from "node:readline/promises"

//url网址
const baseURL="http://127.0.0.1:3000";

//登录or注册错误信息类型
const authHints:Record<string,string>={
    PASSWOARD_TOO_SHORT:"密码太短，至少8位",
    PASSWOARD_TOO_LONG:"密码太长",
    INVALID_EMAIL:"邮箱格式不对",
    USER_ALREADY_EXISTS:"这个邮箱已经注册过了",
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL:"这个邮箱已经注册过了",
    INVALID_EMAIL_OR_PASSWORD:"邮箱或密码不对",
}

//发送登录or注册信息
async function authCall(path:string,body:Record<string,string>) {
    //发送登录or注册请求，获取结果信息
    const resp=await fetch(`${baseURL}${path}`,{
        method:"POST",
        headers:{"content-type":"application/json"},
        body:JSON.stringify(body),
    })

    //获取Better Auth 给我给我token
    const token=resp.headers.get("set-auth-token");

    //令牌有效
    if(resp.ok&&token)return token;

    //获取响应结果
    const text=await resp.text();
    let hint="登录没有成功";
    try
    {
        const playload=JSON.parse(text)as {code?:string;message?:string};
        if(playload.code&&authHints[playload.code])hint=authHints[playload.code];
        else if(playload.message)hint=playload.message;
    }
    catch{
        if(text)hint=text;
    }
    console.log(hint);
    return null;
}


function parseSse(block:string)
{
    let event="message";
    const dataLines:string[]=[];
    for(const line of block.split("\n"))
    {
        if(line.startsWith("event:"))event=line.slice(6).replace(/^ /,"");
        else if(line.startsWith("data:"))dataLines.push(line.slice(5).replace(/^ /,""));
    }
    if(!dataLines.length)return null;
    return {event,date:JSON.parse(dataLines.join("\n"))as {chatId?:string;text?:string;message?:string}};
}


async function chats(token:string) {
    const resp=await fetch(`${baseURL}/sessions`,{
        headers:{authorization:`Bearer ${token}`},
    });
    if(!resp.ok)throw new Error(await resp.text());
    const data=(await resp.json())as {sessions:{id:string;preview:string}[]};
    return data.sessions;
}

async function say(token:string,text:string,chatId?:string) {
    const path=chatId?`/chats/${chatId}/messages`:"/messages";

    const resp=await fetch(`${baseURL}${path}`,{
        method:"POST",
        headers:{
            authorization:`Bearer ${token}`,
            "content-type":"application/json",
        },
        body:JSON.stringify({text}),
    });

    if(!resp.ok||!resp.body)throw new Error(await resp.text());

    const reader=resp.body.getReader();
    const decoder=new TextDecoder();
    let buf="";
    let current=chatId;
    let started=false;
    let completed=false;
    const writeToken=(chunk:string)=>{
        if(!started)
        {
            process.stdout.write("助手：");
            started=true;
        }
        process.stdout.write(chunk);
    };

    while(true)
    {
        const {done,value}=await reader.read();
        if(done)break;
        buf+=decoder.decode(value,{stream:true});
        let split=buf.indexOf("\n\n");
        while(split>=0)
        {
            const parsed=parseSse(buf.slice(0,split));
            buf=buf.slice(split+2);
            if(parsed?.event=="chat"&& parsed.date.chatId){
                if(!current)console.log(`[聊天${parsed.date.chatId}]`);
                current=parsed.date.chatId;
            }
            else if(parsed?.event=="token"&& parsed.date.text)
            {
                writeToken(parsed.date.text);
            }
            else if(parsed?.event=="done")
            {
                completed=true;
                if(!started) {
                    writeToken(parsed.date.text || "（模型未返回文本）");
                }
                process.stdout.write("\n");
            }
            else if(parsed?.event=="error")
            {
                completed=true;
                process.stdout.write(`\n[错误]${parsed.date.message??""}\n`);
            }
            split=buf.indexOf("\n\n");
        }
    }
    if(!completed)console.error("\n[错误] 回复流提前结束，未收到完成事件。");
    return current;
}

const rl=readline.createInterface({input:process.stdin,output:process.stdout});
let token:string|null=null;
while(!token)
{
    let mode="";
    while(mode!=="login"&&mode!=="register"){
        mode=await rl.question("login/register:");
    }
    if(mode=="register"){
        const name=await rl.question("name:");
        const email=await rl.question("email:");
        const password=await rl.question("password:");
        token=await authCall("/api/auth/sign-up/email",{name,email,password});
    }
    else
    {
        const email=await rl.question("emali:");
        const password=await rl.question("password:");
        token=await authCall("/api/auth/sign-in/email",{email,password});
    }
}

console.log("已登录。直接说话会新建聊天。/chats看已有聊天，/use聊天id接上，/new换一个，exit 退出。");

let chatId:string|undefined;
while(true)
{
    const input=await rl.question("\n你：");
    if(input=="exit")break;
    if(input=="/new"){
        chatId=undefined;
        console.log("下一条消息会新开一个聊天");
        continue;
    }
    if(input=="/chats")
    {
        const items=await chats(token);
        if(!items.length)console.log("还没有聊天");
        for(const item of items)console.log(`${item.id} ${item.preview}`);
        continue;
    }
    if(input==="/use" || /^\/use\s/.test(input))
    {
        const id=input.slice("/use".length).trim();
        if(!id){
            console.log("用法：/use <聊天 ID>");
            continue;
        }
        const items=await chats(token);
        if(!items.some((item)=>item.id===id))
        {
            console.log("没有这个聊天");
            continue;
        }
        chatId=id;
        console.log(`已接上聊天${id}`);
        continue;
    }
    chatId=await say(token,input,chatId);
}
rl.close();
