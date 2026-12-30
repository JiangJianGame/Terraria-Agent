import { sqliteTable,integer, text } from "drizzle-orm/sqlite-core";

export const user=sqliteTable("user",{
    id:text("id").primaryKey(),
    name:text("name").notNull(),
    email:text("email").notNull().unique(),
    emailVerified:integer("email_verified",{mode:"boolean"}).notNull().default(false),
    image:text("image"),
    createdAt:integer("created_at",{mode:"timestamp_ms"}).notNull(),
    updateAt:integer("updated_at",{mode:"timestamp_ms"}).notNull(),
});

export const session=sqliteTable("session",{
    id:text("id").primaryKey(),
    expiresAt:integer("expires_at",{mode:"timestamp_ms"}).notNull(),
    token:text("token").notNull().unique(),
    createdAt:integer("created_at",{mode:"timestamp_ms"}).notNull(),
    updateAt:integer("updated_at",{mode:"timestamp_ms"}).notNull(),
    ipAddress:text("ipAddress"),
    userAgent:text("userAgent"),
    userId:text("user_id").notNull().references(()=>user.id,{onDelete:"cascade"}),
})

export const account=sqliteTable("account",{
    id:text("id").primaryKey(),
    accountId:text("account_id").notNull(),
    providerId:text("provider_id").notNull(),
    userId:text("user_id").notNull().references(()=>user.id,{onDelete:"cascade"}),
    assessToken:text("assessToken"),
    refreshToken:text("refreshToken"),
    idToken:text("id_token"),
    accessTokenExpiresAt:integer("access_token_expires_at",{mode:"timestamp_ms"}),
    refreshTokenExpiresAt:integer("refresh_token_expires_at",{mode:"timestamp_ms"}),
    scope:text("scope"),
    password:text("password"),
    createdAt:integer("created_at",{mode:"timestamp_ms"}).notNull(),
    updateAt:integer("updated_at",{mode:"timestamp_ms"}).notNull(),
})

export const verification=sqliteTable("verification",{
    id:text("id").primaryKey(),
    identifier:text("identifier").notNull(),
    value:text("value").notNull(),
    experesAt:integer("experes_at",{mode:"timestamp_ms"}).notNull(),
    createdAt:integer("created_at",{mode:"timestamp_ms"}).notNull(),
    updateAt:integer("updated_at",{mode:"timestamp_ms"}).notNull(),
})

export const chats=sqliteTable("chats",{
        id:text("id").primaryKey(),
    userId:text("user_id").notNull().references(()=>user.id),
    createdAt:integer("created_at",{mode:"timestamp_ms"}).notNull(),
})

export const chatMessages=sqliteTable("chat_messages",{
        id:text("id").primaryKey(),
    chatId:text("chat_id").notNull().references(()=>chats.id),
    body:text("body").notNull(),
})

export const schema={user,session,account,verification,chats,chatMessages};