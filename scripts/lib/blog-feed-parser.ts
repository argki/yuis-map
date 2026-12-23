import { XMLParser } from 'fast-xml-parser';
import { z } from 'zod';
import { SafeHttpUrlSchema } from '../../src/shared/schema/spot-schema.js';

/**
 * 個人ブログ巡回台帳（data/raw/blog-sources/watchlist.yml）のスキーマ定義。
 */
export const BlogWatchSourceKindSchema = z.enum([
  'wp-rest',
  'hatena-rss',
  'google-news-rss',
  'rss',
]);

export type BlogWatchSourceKind = z.infer<typeof BlogWatchSourceKindSchema>;

export const BlogWatchSourceSchema = z.object({
  ソースID: z.string().min(1),
  名称: z.string().min(1),
  種別: BlogWatchSourceKindSchema,
  URL: SafeHttpUrlSchema,
  対象キーワード: z.array(z.string().min(1)).default([]),
  有効: z.boolean().default(true),
});

export type BlogWatchSource = z.infer<typeof BlogWatchSourceSchema>;

export const BlogWatchlistSchema = z.object({
  台帳名: z.string().min(1),
  更新日: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  概要: z.string().min(1).optional(),
  巡回対象一覧: z.array(BlogWatchSourceSchema).min(1),
});

export type BlogWatchlist = z.infer<typeof BlogWatchlistSchema>;

export interface HarvestedBlogItem {
  readonly sourceId: string;
  readonly sourceName: string;
  readonly sourceKind: BlogWatchSourceKind;
  readonly title: string;
  readonly url: string;
  readonly publishedAt: string | null;
  readonly excerpt: string;
  readonly isAlreadyReferenced: boolean;
}

/** HTMLタグを除去し単一行の要約テキストへ整形する */
export function stripHtmlToExcerpt(rawHtml: string, maxLength = 160): string {
  const plain = rawHtml
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#8217;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return plain.length > maxLength ? `${plain.slice(0, maxLength)}…` : plain;
}

/**
 * 新垣結衣さん関連のロケ地・聖地巡礼記事として妥当か判定するための共通ルール。
 * 検索エンジン側で広くヒットした無関係記事（他俳優CM・ゴシップ・切り抜き動画・SNS人気ページ）を除外する。
 */
const DEFAULT_REQUIRED_PERSON_OR_WORK_KEYWORDS = [
  '新垣結衣',
  'ガッキー',
  '新垣结衣',
  '逃げ恥',
  '逃げるは恥だが役に立つ',
  '獣になれない私たち',
  'けもなれ',
  '空飛ぶ広報室',
  '掟上今日子',
  '全開ガール',
  'リーガルハイ',
  'リーガル・ハイ',
  'パパとムスメの7日間',
  'コード・ブルー',
  'コードブルー',
  '違国日記',
  '正欲',
  'ゴーストブック',
  'くちびるに歌を',
  'トワイライト ささらさや',
  'ささらさや',
  'ハナミズキ',
  'ミックス。',
  '恋空',
  'フレフレ少女',
  'ワルボロ',
  '恋するマドリ',
  '麒麟の翼',
  '鎌倉殿の13人',
  'フェンス',
  '教場0',
  '親バカ青春白書',
  '十六茶',
  'マルエフ',
] as const;

const DEFAULT_NOISE_EXCLUDE_KEYWORDS = [
  '迷惑行為',
  'トラブル発生',
  '注意喚起',
  '騒動',
  'ヒンシュク',
  '結婚に一切批判',
  'ロス',
  '降板',
  'スポンサーがつかない',
  'チャーター便',
  '舞台挨拶',
  '舞台あいさつ',
  '完成披露',
  '試写会',
  '凱旋舞台',
  'どん兵衛',
  '#shorts',
  'shorts',
  'highlights',
  'clips',
  'キャストの変化',
] as const;

const DEFAULT_EXCLUDED_URL_PATTERNS = [
  /instagram\.com\/popular\//i,
  /web\.archive\.org\//i,
] as const;

/**
 * 収集した記事・動画候補が「新垣結衣さん関連かつノイズでない」かを判定する純粋関数。
 * `extraKeywords` が指定された場合は必須語候補へ合算して判定する。
 */
export function isRelevantYuiLocationItem(params: {
  readonly title: string;
  readonly excerpt: string;
  readonly url: string;
  readonly extraKeywords?: readonly string[] | undefined;
}): boolean {
  if (DEFAULT_EXCLUDED_URL_PATTERNS.some((pattern) => pattern.test(params.url))) {
    return false;
  }

  const combined = `${params.title} ${params.excerpt}`;
  const combinedLower = combined.toLowerCase();

  if (DEFAULT_NOISE_EXCLUDE_KEYWORDS.some((ng) => combinedLower.includes(ng.toLowerCase()))) {
    return false;
  }

  const requiredKeywords =
    params.extraKeywords && params.extraKeywords.length > 0
      ? [...DEFAULT_REQUIRED_PERSON_OR_WORK_KEYWORDS, ...params.extraKeywords]
      : DEFAULT_REQUIRED_PERSON_OR_WORK_KEYWORDS;

  return requiredKeywords.some((kw) => combined.includes(kw));
}

interface WpPostRaw {
  readonly title?: { readonly rendered?: string };
  readonly link?: string;
  readonly date?: string;
  readonly excerpt?: { readonly rendered?: string };
}

/**
 * WordPress REST API (`/wp-json/wp/v2/posts`) のJSON配列から記事一覧を抽出する。
 */
export function parseWpRestPosts(
  rawJson: unknown,
  source: BlogWatchSource,
  existingUrls: ReadonlySet<string>,
  maxItems = 15,
): HarvestedBlogItem[] {
  if (!Array.isArray(rawJson)) {
    return [];
  }
  const items: HarvestedBlogItem[] = [];
  for (const raw of rawJson.slice(0, maxItems)) {
    const post = raw as WpPostRaw;
    const title = stripHtmlToExcerpt(post.title?.rendered ?? '', 120);
    const url = typeof post.link === 'string' ? post.link.trim() : '';
    const excerpt = stripHtmlToExcerpt(post.excerpt?.rendered ?? '', 140);
    if (!title || !url) {
      continue;
    }
    if (!isRelevantYuiLocationItem({ title, excerpt, url })) {
      continue;
    }
    items.push({
      sourceId: source.ソースID,
      sourceName: source.名称,
      sourceKind: source.種別,
      title,
      url,
      publishedAt: typeof post.date === 'string' ? post.date.slice(0, 10) : null,
      excerpt,
      isAlreadyReferenced: existingUrls.has(url),
    });
  }
  return items;
}

function asArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) {
    return [];
  }
  return Array.isArray(value) ? value : [value];
}

function extractTextField(value: unknown): string {
  if (typeof value === 'string') {
    return value.trim();
  }
  if (typeof value === 'object' && value !== null && '#text' in value) {
    const inner = (value as { '#text'?: unknown })['#text'];
    return typeof inner === 'string' ? inner.trim() : '';
  }
  return '';
}

function extractAtomLink(linkField: unknown): string {
  if (typeof linkField === 'string') {
    return linkField.trim();
  }
  const entries: unknown[] = Array.isArray(linkField) ? linkField : [linkField];
  for (const entry of entries) {
    if (typeof entry === 'string') {
      return entry.trim();
    }
    if (typeof entry === 'object' && entry !== null && '@_href' in entry) {
      const href = (entry as { '@_href'?: unknown })['@_href'];
      if (typeof href === 'string') {
        return href.trim();
      }
    }
  }
  return '';
}

/**
 * RSS 1.0 (RDF) / RSS 2.0 / Atom XML から記事一覧を抽出し、必要ならキーワード絞り込みを行う。
 */
export function parseRssOrAtomFeed(
  xmlText: string,
  source: BlogWatchSource,
  existingUrls: ReadonlySet<string>,
  maxItems = 15,
): HarvestedBlogItem[] {
  const parser = new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    trimValues: true,
  });
  const parsed = parser.parse(xmlText) as Record<string, unknown>;

  const rawEntries: Array<{
    readonly title: string;
    readonly url: string;
    readonly date: string | null;
    readonly desc: string;
  }> = [];

  // RSS 2.0: rss.channel.item
  const rss = parsed.rss as { channel?: { item?: unknown } } | undefined;
  if (rss?.channel?.item) {
    for (const item of asArray(rss.channel.item as Record<string, unknown>[])) {
      rawEntries.push({
        title: extractTextField(item.title),
        url: extractTextField(item.link),
        date: extractTextField(item.pubDate) || null,
        desc: extractTextField(item.description),
      });
    }
  }

  // RSS 1.0 (RDF・はてなブックマーク等): rdf:RDF.item
  const rdf = parsed['rdf:RDF'] as { item?: unknown } | undefined;
  if (rdf?.item) {
    for (const item of asArray(rdf.item as Record<string, unknown>[])) {
      rawEntries.push({
        title: extractTextField(item.title),
        url: extractTextField(item.link),
        date: extractTextField(item['dc:date']) || null,
        desc: extractTextField(item.description),
      });
    }
  }

  // Atom: feed.entry
  const feed = parsed.feed as { entry?: unknown } | undefined;
  if (feed?.entry) {
    for (const entry of asArray(feed.entry as Record<string, unknown>[])) {
      rawEntries.push({
        title: extractTextField(entry.title),
        url: extractAtomLink(entry.link),
        date: extractTextField(entry.updated) || extractTextField(entry.published) || null,
        desc: extractTextField(entry.summary) || extractTextField(entry.content),
      });
    }
  }

  const keywords = source.対象キーワード;
  const items: HarvestedBlogItem[] = [];
  for (const entry of rawEntries) {
    if (!entry.title || !entry.url) {
      continue;
    }
    const cleanTitle = stripHtmlToExcerpt(entry.title, 120);
    const cleanDesc = stripHtmlToExcerpt(entry.desc, 140);
    // 全フィード共通で新垣結衣さん関連語必須チェック・NGワード・不要ドメイン除外を適用する
    if (
      !isRelevantYuiLocationItem({
        title: cleanTitle,
        excerpt: cleanDesc,
        url: entry.url,
        extraKeywords: source.種別 === 'rss' ? keywords : undefined,
      })
    ) {
      continue;
    }
    // 個人ブログRSSなど広範なフィードはさらに対象キーワードに1語以上ヒットする記事のみ採用
    if (source.種別 === 'rss' && keywords.length > 0) {
      const combined = `${cleanTitle} ${cleanDesc}`;
      if (!keywords.some((kw) => combined.includes(kw))) {
        continue;
      }
    }
    items.push({
      sourceId: source.ソースID,
      sourceName: source.名称,
      sourceKind: source.種別,
      title: cleanTitle,
      url: entry.url,
      publishedAt: entry.date ? entry.date.slice(0, 16) : null,
      excerpt: cleanDesc,
      isAlreadyReferenced: existingUrls.has(entry.url),
    });
    if (items.length >= maxItems) {
      break;
    }
  }
  return items;
}

/**
 * 収集結果を GitHub Issue 貼り付け用の Markdown レポートへ整形する。
 */
export function formatBlogHarvestMarkdown(params: {
  readonly executedAt: string;
  readonly totalSources: number;
  readonly succeededSources: number;
  readonly items: readonly HarvestedBlogItem[];
  readonly errors: readonly { readonly sourceId: string; readonly message: string }[];
}): string {
  const newItems = params.items.filter((it) => !it.isAlreadyReferenced);
  const lines: string[] = [
    '## 個人ブログ・ロケ地記事 定期収集レポート',
    '',
    `- 実行日時: ${params.executedAt}`,
    `- 巡回ソース数: ${params.succeededSources} / ${params.totalSources} 成功`,
    `- 検知記事総数: ${params.items.length}件（うち未参照URL: **${newItems.length}件**）`,
    '',
  ];

  if (newItems.length > 0) {
    lines.push('### 未参照・新規候補記事一覧（最大50件）', '');
    for (const item of newItems.slice(0, 50)) {
      const dateTag = item.publishedAt ? ` (${item.publishedAt})` : '';
      lines.push(`- [${item.sourceName}] [${item.title}](${item.url})${dateTag}`);
    }
    lines.push('');
  } else {
    lines.push('新規の未参照記事は検出されませんでした。', '');
  }

  if (params.errors.length > 0) {
    lines.push('### 巡回エラー一覧', '');
    for (const err of params.errors) {
      lines.push(`- \`${err.sourceId}\`: ${err.message}`);
    }
    lines.push('');
  }

  return lines.join('\n');
}
