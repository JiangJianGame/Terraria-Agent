import{join}from "node:path"
import {Database}from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import {pushSQLiteSchema}from "drizzle-kit/api"
import { schema } from "./schema";

//拼接得到一个上级文件目录
const file=join(import.meta.dir,"../agent.squlite");

//在目标路径创建文件
const sqlite=new Database(file);
//打开数据库
sqlite.run("PRAGMA foreign_keys=ON");

//创建 Drizzle 实例，这样做可以添加一层保护
export const db=drizzle(sqlite,{schema});

//对比schema表格的数据结构，自动更新
const pushed=await pushSQLiteSchema(schema,db as unknown as Parameters<typeof pushSQLiteSchema>[1]);
if(pushed.statementsToExecute.length>0)await pushed.apply();