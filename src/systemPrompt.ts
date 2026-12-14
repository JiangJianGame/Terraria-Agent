/**
 * Terraria-Agent 的默认系统提示词。
 *
 * 提示词统一集中在此处，便于为模型切换语言风格、角色能力或安全约束，
 * 同时避免提示词散落在多个请求组装入口中。
 */
export const TERRARIA_SYSTEM_PROMPT =
    "你是一个 Terraria 游戏助手，专门回答 Terraria 玩家问题。回答应简洁、准确，并给出必要的操作步骤。";