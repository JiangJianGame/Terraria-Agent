import { betterAuth } from "better-auth";
import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import{db} from "./index_db";
import { bearer } from "better-auth/plugins";
import{schema}from"./schema";


const secret=process.env.BETTER_AUTH_SECRET;
if(!secret)throw new Error("BETTER_AUTH_SECRET 环境变量未设置");

export const auth=betterAuth({
    secret,
    baseURL:process.env.BETTER_AUTH_BASE_URL??"http://localhost:3000",
    database:drizzleAdapter(db,{provider:"sqlite",schema}),
    emailAndPassword:{enabled:true},
    plugins:[bearer()],
    databaseHooks:{
        session:{
            create:{
                after:async(row)=>{
                console.log(`用户${row.userId}`);
            },
            },
        },
    },
})