import { appendFileSync } from "node:fs";

const LOG_FILE_PATH = "log.txt";

/**
 * 在日志文件中记录一个对话轮次及其开始时间。
 *
 * 轮次编号由控制台入口统一递增，日志中的时间使用系统本地时区的中文格式，
 * 方便人工对照请求、响应和终端交互。
 */
export function logConversationRound(round: number): void {
    const timestamp = new Date().toLocaleString("zh-CN");
    appendFileSync(
        LOG_FILE_PATH,
        `--- 第 ${round} 轮 · ${timestamp} ---\n`,
    );
}

/**
 * 将请求、响应或其他结构化运行数据追加写入日志。
 *
 * 数据会先序列化为带缩进的 JSON；对文本标题和未知类型值只做最小假设，
 * 从而避免日志格式逻辑与调用方耦合。
 */
export function appendRequestLog(title: string, data: unknown): void {
    appendFileSync(
        LOG_FILE_PATH,
        `--- ${title} ---\n${JSON.stringify(data, null, 2)}\n\n`,
    );
}