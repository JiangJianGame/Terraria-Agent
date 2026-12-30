import{join}from "node:path"
import {Database}from "bun:sqlite";
import { drizzle } from "drizzle-orm/bun-sqlite";
import {pushSQLiteSchema}from "drizzle-kit/api"
import { schema } from "./schema";

const file=join(import.meta.dir,"../../agent.qulite");

const sqlite=new Database(file);

sqlite.run("PRAGMA foreign_keys=ON");

export const db=drizzle(sqlite,{schema});

const pushed=await pushSQLiteSchema(schema,db as unknown as Parameters<typeof pushSQLiteSchema>[1]);

if(pushed.statementsToExecute.length>0)await pushed.apply();