import { appendFileSync } from "node:fs";

const LOG_FILE_PATH = "log.txt";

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