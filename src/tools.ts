import type { Tool } from "./llm.ts";

export const chatTools: readonly Tool[] = [
  {
    type: "function",
    function: {
      name: "get_terraria_item",
      description:
        "查询泰拉瑞亚（Terraria）物品、武器、工具、配饰、盔甲、药水、制作站或材料等的百科信息（包含属性数值、镐力/斧力/锤力、增益效果、自动挥舞、最大堆叠、合成配方、微光嬗变、内部ID及简介）。",
      parameters: {
        type: "object",
        properties: {
          name: {
            type: "string",
            description:
              "物品或工具的名称，优先中文名（例如：天顶剑、铜镐、泰拉闪耀靴、铁砧、铁皮药水），也支持别名或英文名（例如：Zenith）。",
          },
        },
        required: ["name"],
      },
    },
  },
];

export async function runTool(name: string, args: any) {
  if (name === "get_terraria_item" || name === "get_terraria_weapon") {
    const itemName = typeof args?.name === "string" ? args.name.trim() : "";
    if (!itemName) {
      return { error: "请提供要查询的物品或工具名称（name）。" };
    }
    return getTerrariaItem(itemName);
  }
  return { error: `没有这个工具: ${name}` };
}

/** ---------------------------- Wiki API 常量与类型 --------------------------- */

const WIKI_ZH_API = "https://terraria.wiki.gg/zh/api.php";
const WIKI_EN_API = "https://terraria.wiki.gg/api.php";
const WIKI_ZH_PAGE_BASE = "https://terraria.wiki.gg/zh/wiki/";
const REQUEST_TIMEOUT_MS = 15_000;
const MAX_INFOBOX_ITEMS = 6;
const MAX_RECIPES = 15;
const MAX_SUMMARY_LENGTH = 600;

interface WikiParseResponse {
  parse?: {
    title: string;
    pageid: number;
    text: string;
  };
  error?: {
    code: string;
    info: string;
  };
}

interface WikiSearchResponse {
  query?: {
    search?: Array<{
      title: string;
      pageid: number;
    }>;
  };
}

interface WikiLanglinksResponse {
  query?: {
    pages?: Array<{
      title: string;
      missing?: boolean;
      langlinks?: Array<{
        lang: string;
        title: string;
      }>;
    }>;
  };
}

interface ParsedItemInfobox {
  name: string;
  autoReuse?: boolean;
  maxStack?: string;
  toolPower?: Record<string, string>;
  stats: Record<string, string>;
  extraSections?: Record<string, Record<string, string>>;
  ids?: string[];
}

interface ParsedRecipe {
  result: string;
  ingredients: string[];
  station: string;
  versionNote?: string;
}

/** ---------------------------- 主查询逻辑 --------------------------- */

async function getTerrariaItem(query: string) {
  try {
    const resolved = await resolveWikiPage(query);
    if (!resolved) {
      return { error: `在泰拉瑞亚中文 Wiki 中未找到与“${query}”相关的页面。` };
    }

    const { title: pageTitle, html, searchCandidates } = resolved;
    const url = `${WIKI_ZH_PAGE_BASE}${encodeURIComponent(pageTitle)}`;

    const itemDivs = extractBalancedBlocks(
      html,
      /<div\b[^>]*class="[^"]*\binfobox\b[^"]*\bitem\b[^"]*"[^>]*>/gi,
      "div",
    );

    const parsedItems = itemDivs
      .slice(0, MAX_INFOBOX_ITEMS)
      .map(parseItemInfobox)
      .filter((item) => item.name || Object.keys(item.stats).length > 0);

    const summary = extractPageSummary(html);
    const recipes = parseRecipeSection(html, "配方");
    const shimmer = parseRecipeSection(html, "微光嬗变");

    // 若页面没有标准物品信息框（如 NPC、Boss、生物群落或消歧义页），仍返回简介和其它信息框/搜索候选
    if (parsedItems.length === 0) {
      const otherInfoboxes = extractBalancedBlocks(
        html,
        /<div\b[^>]*class="[^"]*\binfobox\b[^"]*"[^>]*>/gi,
        "div",
      )
        .slice(0, 3)
        .map(parseItemInfobox)
        .filter((item) => Object.keys(item.stats).length > 0);

      return {
        query,
        pageTitle,
        url,
        note: `页面“${pageTitle}”不包含标准物品属性信息框，可能不是单个物品/工具页面。`,
        ...(summary ? { summary } : {}),
        ...(otherInfoboxes.length > 0 ? { infoboxes: otherInfoboxes } : {}),
        ...(searchCandidates.length > 0 ? { relatedPages: searchCandidates } : {}),
      };
    }

    const result: Record<string, unknown> = {
      query,
      pageTitle,
      url,
      ...(summary ? { summary } : {}),
      items: parsedItems,
    };

    if (itemDivs.length > MAX_INFOBOX_ITEMS) {
      result.itemsTruncated = `共找到 ${itemDivs.length} 个物品条目，已展示前 ${MAX_INFOBOX_ITEMS} 个。`;
    }

    if (recipes.items.length > 0) {
      result.recipes = recipes.items;
      if (recipes.truncated) {
        result.recipesNote = `共 ${recipes.totalCount} 条配方，已展示前 ${recipes.items.length} 条。`;
      }
    }

    if (shimmer.items.length > 0) {
      result.shimmer = shimmer.items;
      if (shimmer.truncated) {
        result.shimmerNote = `共 ${shimmer.totalCount} 条微光嬗变，已展示前 ${shimmer.items.length} 条。`;
      }
    }

    return result;
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { error: `查询异常：${message}` };
  }
}

/** ---------------------------- 页面解析与搜索 --------------------------- */

async function fetchJson<T>(url: string): Promise<T> {
  const maxAttempts = 3;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const resp = await fetch(url, {
        headers: {
          "User-Agent": "Terraria-Agent/1.0 (https://terraria.wiki.gg)",
          Connection: "close",
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      if (resp.status === 429 || resp.status >= 500) {
        throw new Error(`Wiki 请求失败 (${resp.status} ${resp.statusText})`);
      }
      if (!resp.ok) {
        throw new Error(`Wiki 请求失败 (${resp.status} ${resp.statusText})`);
      }
      return (await resp.json()) as T;
    } catch (err) {
      lastError = err;
      if (attempt < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 250 * attempt));
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

async function fetchZhParsedPage(pageTitle: string): Promise<{ title: string; html: string } | null> {
  const url =
    `${WIKI_ZH_API}?action=parse&page=${encodeURIComponent(pageTitle)}` +
    `&prop=text&redirects=1&uselang=zh-cn&format=json&formatversion=2`;
  const data = await fetchJson<WikiParseResponse>(url);
  if (data.error || !data.parse?.text) {
    return null;
  }
  return { title: data.parse.title, html: data.parse.text };
}

async function searchWikiTitles(apiBase: string, query: string, limit = 5): Promise<string[]> {
  const url =
    `${apiBase}?action=query&list=search&srsearch=${encodeURIComponent(query)}` +
    `&srlimit=${limit}&uselang=zh-cn&format=json&formatversion=2`;
  const data = await fetchJson<WikiSearchResponse>(url);
  return (data.query?.search ?? []).map((item) => item.title).filter(Boolean);
}

async function resolveEnglishToZhTitle(englishQuery: string): Promise<string | null> {
  const resolveLanglink = async (title: string): Promise<string | null> => {
    const url =
      `${WIKI_EN_API}?action=query&titles=${encodeURIComponent(title)}` +
      `&redirects=1&prop=langlinks&lllang=zh&format=json&formatversion=2`;
    const data = await fetchJson<WikiLanglinksResponse>(url);
    const page = data.query?.pages?.[0];
    if (!page || page.missing) return null;
    return page.langlinks?.find((link) => link.lang === "zh")?.title ?? null;
  };

  const direct = await resolveLanglink(englishQuery);
  if (direct) return direct;

  const enCandidates = await searchWikiTitles(WIKI_EN_API, englishQuery, 3);
  for (const candidate of enCandidates) {
    const zhTitle = await resolveLanglink(candidate);
    if (zhTitle) return zhTitle;
  }
  return null;
}

function hasItemInfobox(html: string): boolean {
  return /<div\b[^>]*class="[^"]*\binfobox\b[^"]*\bitem\b[^"]*"/i.test(html);
}

async function resolveWikiPage(
  query: string,
): Promise<{ title: string; html: string; searchCandidates: string[] } | null> {
  const isAscii = /^[\x00-\x7F]+$/.test(query);

  // 英文名优先通过英文 Wiki 跨语言链接映射到精确中文词条
  if (isAscii) {
    const zhTitle = await resolveEnglishToZhTitle(query);
    if (zhTitle) {
      const parsed = await fetchZhParsedPage(zhTitle);
      if (parsed) {
        return { ...parsed, searchCandidates: [] };
      }
    }
  }

  // 1. 尝试直接解析（自动处理繁简/别名重定向）
  const direct = await fetchZhParsedPage(query);
  if (direct && hasItemInfobox(direct.html)) {
    return { ...direct, searchCandidates: [] };
  }

  // 2. 直接命中无结果或无物品信息框时，通过中文 Wiki 搜索兜底
  const searchCandidates = await searchWikiTitles(WIKI_ZH_API, query, 5);
  let fallback = direct;

  for (const candidate of searchCandidates) {
    if (direct && candidate === direct.title) continue;
    const parsed = await fetchZhParsedPage(candidate);
    if (!parsed) continue;

    if (hasItemInfobox(parsed.html)) {
      return { ...parsed, searchCandidates };
    }
    if (!fallback) {
      fallback = parsed;
    }
  }

  return fallback ? { ...fallback, searchCandidates } : null;
}

/** ---------------------------- HTML 提取与清洗工具 --------------------------- */

/**
 * 基于标签嵌套深度提取完整的平衡 HTML 元素块（如 <div class="infobox item">...</div>），
 * 避免非贪婪正则遇到内部嵌套标签时提前截断。
 */
function extractBalancedBlocks(html: string, openTagRegex: RegExp, tagName: string): string[] {
  const flags = openTagRegex.flags.includes("g") ? openTagRegex.flags : `${openTagRegex.flags}g`;
  const startRegex = new RegExp(openTagRegex.source, flags);
  const tagRegex = new RegExp(`<(\\/)?${tagName}\\b[^>]*>`, "gi");
  const blocks: string[] = [];

  let match: RegExpExecArray | null;
  let minSearchIndex = 0;

  while ((match = startRegex.exec(html)) !== null) {
    if (match.index < minSearchIndex) continue;

    tagRegex.lastIndex = match.index;
    let depth = 0;
    let tagMatch: RegExpExecArray | null;

    while ((tagMatch = tagRegex.exec(html)) !== null) {
      const isClosing = Boolean(tagMatch[1]);
      if (isClosing) {
        depth--;
        if (depth === 0) {
          const endIndex = tagMatch.index + tagMatch[0].length;
          blocks.push(html.slice(match.index, endIndex));
          minSearchIndex = endIndex;
          startRegex.lastIndex = endIndex;
          break;
        }
      } else {
        depth++;
      }
    }
  }

  return blocks;
}

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  times: "×",
  minus: "−",
  ndash: "–",
  mdash: "—",
  ensp: " ",
  emsp: " ",
};

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (full, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower.startsWith("#x")) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    if (lower.startsWith("#")) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    return NAMED_ENTITIES[lower] ?? full;
  });
}

function stripNoiseHtml(html: string): string {
  return html
    .replace(/<audio\b[\s\S]*?<\/audio>/gi, "")
    .replace(/<script\b[\s\S]*?<\/script>/gi, "")
    .replace(/<style\b[\s\S]*?<\/style>/gi, "")
    .replace(/<sup\b[^>]*class="[^"]*\breference\b[^"]*"[^>]*>[\s\S]*?<\/sup>/gi, "");
}

function htmlToText(html: string, preserveNewlines = false): string {
  let cleaned = stripNoiseHtml(html);
  cleaned = cleaned.replace(/<br\s*\/?>/gi, preserveNewlines ? "\n" : " ");
  cleaned = cleaned.replace(/<[^>]+>/g, "");
  cleaned = decodeHtmlEntities(cleaned);

  if (preserveNewlines) {
    return cleaned
      .split("\n")
      .map((line) => line.replace(/\s+/g, " ").trim())
      .filter(Boolean)
      .join("\n");
  }
  return cleaned.replace(/\s+/g, " ").trim();
}

/** ---------------------------- 信息框解析 --------------------------- */

function parseItemInfobox(infoboxHtml: string): ParsedItemInfobox {
  // 1. 物品名称
  const titleDiv = extractBalancedBlocks(
    infoboxHtml,
    /<div\b[^>]*class="[^"]*\btitle\b[^"]*"[^>]*>/i,
    "div",
  )[0];
  const name = titleDiv
    ? htmlToText(
        titleDiv.replace(
          /<div\b[^>]*class="[^"]*\bcollapsible-toggle-wrapper\b[^"]*"[^>]*>[\s\S]*?<\/div>/gi,
          "",
        ),
      )
    : "";

  // 2. 自动挥舞 & 最大堆叠
  const autoReuse = /<div\b[^>]*class="[^"]*\bauto\b[^"]*"/i.test(infoboxHtml);
  const stackTitle = infoboxHtml.match(/<div\b[^>]*class="[^"]*\bstack\b[^"]*"[^>]*title="([^"]+)"/i)?.[1];
  const maxStack = stackTitle
    ? decodeHtmlEntities(stackTitle).replace(/^最大堆叠[：:]\s*/, "").trim()
    : undefined;

  // 3. 工具力（镐力 / 斧力 / 锤力）
  const toolPower: Record<string, string> = {};
  const toolPowerUl = infoboxHtml.match(/<ul\b[^>]*class="[^"]*\btoolpower\b[^"]*"[^>]*>([\s\S]*?)<\/ul>/i)?.[1];
  if (toolPowerUl) {
    for (const liMatch of toolPowerUl.matchAll(/<li\b([^>]*)>([\s\S]*?)<\/li>/gi)) {
      const attrs = liMatch[1];
      if (/\bzero\b/i.test(attrs)) continue;
      const label = attrs.match(/\btitle="([^"]+)"/i)?.[1];
      const value = htmlToText(liMatch[2]);
      if (label && value) {
        toolPower[decodeHtmlEntities(label).trim()] = value;
      }
    }
  }

  // 4. 属性、增益、减益等统计表格区块（跳过声音）
  const stats: Record<string, string> = {};
  const extraSections: Record<string, Record<string, string>> = {};
  const sectionDivs = extractBalancedBlocks(
    infoboxHtml,
    /<div\b[^>]*class="[^"]*\bsection\b[^"]*"[^>]*>/gi,
    "div",
  );

  for (const sectionHtml of sectionDivs) {
    const secTitleDiv = extractBalancedBlocks(
      sectionHtml,
      /<div\b[^>]*class="[^"]*\btitle\b[^"]*"[^>]*>/i,
      "div",
    )[0];
    const secTitle = secTitleDiv ? htmlToText(secTitleDiv) : "属性";
    if (/^(声音|Sound)$/i.test(secTitle)) continue;

    const statTable = extractBalancedBlocks(
      sectionHtml,
      /<table\b[^>]*class="[^"]*\bstat\b[^"]*"[^>]*>/i,
      "table",
    )[0];
    if (!statTable) continue;

    const targetMap: Record<string, string> = {};
    for (const trMatch of statTable.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
      const rowHtml = trMatch[1];
      const thHtml = rowHtml.match(/<th\b[^>]*>([\s\S]*?)<\/th>/i)?.[1];
      const tdHtml = rowHtml.match(/<td\b[^>]*>([\s\S]*?)<\/td>/i)?.[1];
      if (!thHtml || !tdHtml) continue;

      const label = htmlToText(thHtml);
      if (!label) continue;

      const value = parseStatCellValue(label, tdHtml);
      if (value) {
        targetMap[label] = value;
      }
    }

    if (Object.keys(targetMap).length === 0) continue;

    if (/^(属性|Statistics)$/i.test(secTitle)) {
      Object.assign(stats, targetMap);
    } else {
      extraSections[secTitle] = targetMap;
    }
  }

  // 5. 内部 ID
  const idsDiv = extractBalancedBlocks(
    infoboxHtml,
    /<div\b[^>]*class="[^"]*\bsection\b[^"]*\bids\b[^"]*"[^>]*>/i,
    "div",
  )[0];
  const ids = idsDiv
    ? [...idsDiv.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)]
        .map((m) => htmlToText(m[1]))
        .filter(Boolean)
    : [];

  return {
    name,
    ...(autoReuse ? { autoReuse: true } : {}),
    ...(maxStack ? { maxStack } : {}),
    ...(Object.keys(toolPower).length > 0 ? { toolPower } : {}),
    stats,
    ...(Object.keys(extraSections).length > 0 ? { extraSections } : {}),
    ...(ids.length > 0 ? { ids } : {}),
  };
}

function parseStatCellValue(label: string, tdHtml: string): string {
  // 稀有度图标通常只在 <a title="..."> 或 <img alt="..."> 中保留文本
  if (/稀有度|Rarity/i.test(label) || /class="[^"]*\brarity\b[^"]*"/i.test(tdHtml)) {
    const rarityTitle =
      tdHtml.match(/<a\b[^>]*title="([^"]+)"/i)?.[1] ??
      tdHtml.match(/<img\b[^>]*alt="([^"]+)"/i)?.[1];
    if (rarityTitle) {
      return decodeHtmlEntities(rarityTitle).trim();
    }
  }

  // 类型标签（如：靴子、配饰）用顿号连接避免粘连
  if (/class="[^"]*\btags\b[^"]*"/i.test(tdHtml)) {
    const tags = [...tdHtml.matchAll(/<span\b[^>]*class="[^"]*\btag\b[^"]*"[^>]*>([\s\S]*?)<\/span>/gi)]
      .map((m) => htmlToText(m[1]))
      .filter(Boolean);
    if (tags.length > 0) {
      return tags.join("、");
    }
  }

  // 工具提示 / 套装奖励等保留 <br> 换行
  const keepNewlines = /<br\s*\/?>/i.test(tdHtml);
  return htmlToText(tdHtml, keepNewlines);
}

/** ---------------------------- 配方与简介解析 --------------------------- */

function extractPageSummary(html: string): string {
  // 从最后一个信息框之后（或正文起始）截取到首个目录/二级标题之前的段落
  const tocIndex = html.search(/<div\b[^>]*id="toc"|<h2\b/i);
  const bodyBeforeToc = tocIndex === -1 ? html : html.slice(0, tocIndex);

  const infoboxMatches = [...bodyBeforeToc.matchAll(/<div\b[^>]*class="[^"]*\binfobox\b[^"]*"[^>]*>/gi)];
  let startOffset = 0;
  if (infoboxMatches.length > 0) {
    const lastInfoboxes = extractBalancedBlocks(
      bodyBeforeToc,
      /<div\b[^>]*class="[^"]*\binfobox\b[^"]*"[^>]*>/gi,
      "div",
    );
    const lastBlock = lastInfoboxes[lastInfoboxes.length - 1];
    if (lastBlock) {
      const idx = bodyBeforeToc.lastIndexOf(lastBlock);
      if (idx !== -1) startOffset = idx + lastBlock.length;
    }
  }

  const introSlice = bodyBeforeToc.slice(startOffset);
  const paragraphs = [...introSlice.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)]
    .map((m) => htmlToText(m[1]).replace(/[（(]\s*[)）]/g, "").replace(/\s+/g, " ").trim())
    .filter((text) => text.length > 0);

  const joined = paragraphs.join("\n");
  if (joined.length <= MAX_SUMMARY_LENGTH) return joined;
  return `${joined.slice(0, MAX_SUMMARY_LENGTH)}…`;
}

function parseRecipeSection(
  html: string,
  headingId: string,
): { items: ParsedRecipe[]; totalCount: number; truncated: boolean } {
  const headingMatch = html.match(
    new RegExp(`<span\\b[^>]*id="${headingId}"[^>]*>`, "i"),
  );
  if (!headingMatch || headingMatch.index === undefined) {
    return { items: [], totalCount: 0, truncated: false };
  }

  const afterHeading = html.slice(headingMatch.index);
  const nextHeadingIdx = afterHeading.slice(1).search(/<h[23]\b/i);
  const sectionSlice = nextHeadingIdx === -1 ? afterHeading : afterHeading.slice(0, nextHeadingIdx + 1);

  const recipeTable = extractBalancedBlocks(
    sectionSlice,
    /<table\b[^>]*class="[^"]*\brecipes\b[^"]*"[^>]*>/i,
    "table",
  )[0];
  if (!recipeTable) {
    return { items: [], totalCount: 0, truncated: false };
  }

  const captionMatch = recipeTable.match(/<caption\b[^>]*>([\s\S]*?)<\/caption>/i);
  const captionStation = captionMatch
    ? htmlToText(stripRecipeCellDecorations(captionMatch[1]))
    : "";
  const hasStationCol = /<th\b[^>]*class="[^"]*\bstation\b[^"]*"/i.test(recipeTable);
  const colCount = hasStationCol ? 3 : 2;

  const rows = [...recipeTable.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => m[1]);
  const parsed: ParsedRecipe[] = [];

  // 处理合并单元格（rowspan）对产物、材料、制作站列的跨行延续
  const pending: Array<{ remaining: number; cellHtml: string } | null> = [null, null, null];

  for (const rowHtml of rows) {
    if (/<th\b/i.test(rowHtml)) continue;

    const cells = [...rowHtml.matchAll(/<td\b([^>]*)>([\s\S]*?)<\/td>/gi)];
    if (cells.length === 0) continue;

    let cellCursor = 0;
    const rowCells: string[] = ["", "", ""];

    for (let col = 0; col < colCount; col++) {
      const carried = pending[col];
      if (carried && carried.remaining > 0) {
        rowCells[col] = carried.cellHtml;
        carried.remaining--;
        if (carried.remaining === 0) pending[col] = null;
        continue;
      }

      const cell = cells[cellCursor++];
      if (!cell) break;

      const attrs = cell[1];
      const innerHtml = cell[2];
      rowCells[col] = innerHtml;

      const rowspan = Number.parseInt(attrs.match(/\browspan="(\d+)"/i)?.[1] ?? "1", 10);
      if (rowspan > 1) {
        pending[col] = { remaining: rowspan - 1, cellHtml: innerHtml };
      }
    }

    const { text: result, versionNote } = parseRecipeItemCell(rowCells[0]);
    const ingredients = parseIngredientsCell(rowCells[1]);
    const station = hasStationCol
      ? parseStationCell(rowCells[2]) || "未知"
      : captionStation || (headingId === "微光嬗变" ? "微光" : "未知");

    if (result && ingredients.length > 0) {
      parsed.push({
        result,
        ingredients,
        station,
        ...(versionNote ? { versionNote } : {}),
      });
    }
  }

  const items = parsed.slice(0, MAX_RECIPES);
  return {
    items,
    totalCount: parsed.length,
    truncated: parsed.length > MAX_RECIPES,
  };
}

function stripRecipeCellDecorations(html: string): string {
  let result = html;
  for (const span of extractBalancedBlocks(
    result,
    /<span\b[^>]*class="[^"]*\b(?:eico|id)\b[^"]*"[^>]*>/gi,
    "span",
  )) {
    result = result.replace(span, "");
  }
  return result;
}

function formatItemWithAmount(html: string): string {
  const cleaned = stripRecipeCellDecorations(html);
  const amount = cleaned.match(/<span\b[^>]*class="[^"]*\bam\b[^"]*"[^>]*>([\s\S]*?)<\/span>/i)?.[1];
  const withoutAmount = cleaned.replace(/<span\b[^>]*class="[^"]*\bam\b[^"]*"[^>]*>[\s\S]*?<\/span>/gi, "");
  const name = htmlToText(withoutAmount);
  const amountText = amount ? htmlToText(amount) : "";
  if (!name) return "";
  return amountText ? `${name} ×${amountText}` : name;
}

function parseRecipeItemCell(cellHtml: string): { text: string; versionNote?: string } {
  const versionMatch = cellHtml.match(/<div\b[^>]*class="[^"]*\bversion-note\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
  let versionNote: string | undefined;
  let bodyHtml = cellHtml;

  if (versionMatch) {
    // 版本图标的文字在 <a title="..."> 中
    const platforms = [...versionMatch[1].matchAll(/\btitle="([^"]+)"/gi)]
      .map((m) => decodeHtmlEntities(m[1]).trim())
      .filter(Boolean);
    if (platforms.length > 0) {
      versionNote = `仅限 ${platforms.join("、")}`;
    }
    bodyHtml = cellHtml.replace(versionMatch[0], "");
  }

  return {
    text: formatItemWithAmount(bodyHtml),
    versionNote,
  };
}

function parseIngredientsCell(cellHtml: string): string[] {
  const listItems = [...cellHtml.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => m[1]);
  if (listItems.length === 0) {
    const single = formatItemWithAmount(cellHtml);
    return single ? [single] : [];
  }
  return listItems.map(formatItemWithAmount).filter(Boolean);
}

function parseStationCell(cellHtml: string): string {
  const cleaned = stripRecipeCellDecorations(cellHtml);
  return htmlToText(cleaned.replace(/<br\s*\/?>/gi, " / "))
    .replace(/\s*\/\s*或\s*\/\s*/g, " 或 ")
    .replace(/\s+/g, " ")
    .trim();
}
