import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { isRelevantYuiLocationItem } from './lib/blog-feed-parser.js';
import { loadLocalEnvFile } from './lib/load-local-env.js';

/**
 * クレジットカード不要の無料API（Jina Reader / Tavily / Firecrawl / YouTube Data API v3）を用いて
 * 個人ロケ地ブログの深掘り・聖地巡礼Vlog概要欄収集を行うスクリプト。
 * 未設定のAPIキーはエラーにせず安全スキップし、設定済みのプロバイダのみ実行する。
 */

interface DeepCrawlCandidate {
  readonly provider: 'tavily' | 'firecrawl' | 'youtube' | 'jina';
  readonly title: string;
  readonly url: string;
  readonly snippet: string;
  readonly publishedAt: string | null;
}

const DEFAULT_QUERIES = [
  '"新垣結衣" ロケ地 ブログ',
  '"新垣結衣" "逃げ恥" 聖地巡礼 ブログ',
  '"新垣結衣" ("違国日記" OR "正欲") ロケ地',
] as const;

const DEFAULT_YOUTUBE_QUERIES = ['"新垣結衣" ロケ地巡り', '"逃げ恥" 聖地巡礼'] as const;

function printHelp(): void {
  console.log(`使い方:
  npm run data:deep-crawl -- [オプション]

説明:
  クレカ不要の無料API（Tavily / Firecrawl / YouTube Data API v3 / Jina Reader）で
  個人ブログ記事や聖地巡礼Vlog概要欄を収集し、候補レポートを出力します。
  APIキー未設定のプロバイダは自動スキップされます（Jina Reader は --jina-url 指定時にキー不要で動作）。

環境変数（すべて任意・クレカ不要）:
  TAVILY_API_KEY       Tavily AI Search API（月1,000クレジット無料）
  FIRECRAWL_API_KEY    Firecrawl Map API（月1,000クレジット無料）
  YOUTUBE_API_KEY      YouTube Data API v3（日次10,000 units無料・課金プランなし）
  JINA_API_KEY         Jina Reader API（未設定時はキー不要20RPMで動作）

オプション:
  --query <text>         検索クエリ（省略時は既定クエリ群を実行）
  --map-url <url>        Firecrawl Map でサイト内URL一覧を深掘りする対象ブログURL
  --jina-url <url>       Jina Reader で本文Markdown抽出する記事URL
  --report-json <path>   JSONレポート出力先（任意）
  --report-md <path>     Markdownレポート出力先（任意）
  --dry-run              レポートファイルを書き込まずサマリーのみ表示する
  --help, -h             このヘルプを表示する`);
}

/** Tavily AI Search API による個人ブログ・ロケ地記事検索 */
async function searchWithTavily(
  apiKey: string,
  queries: readonly string[],
): Promise<DeepCrawlCandidate[]> {
  const results: DeepCrawlCandidate[] = [];
  for (const query of queries) {
    const response = await fetch('https://api.tavily.com/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        api_key: apiKey,
        query,
        search_depth: 'basic',
        max_results: 5,
      }),
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      throw new Error(`Tavily HTTP ${response.status}`);
    }
    const payload = (await response.json()) as {
      readonly results?: ReadonlyArray<{
        readonly title?: string;
        readonly url?: string;
        readonly content?: string;
      }>;
    };
    for (const item of payload.results ?? []) {
      if (item.title && item.url) {
        results.push({
          provider: 'tavily',
          title: item.title.trim(),
          url: item.url.trim(),
          snippet: (item.content ?? '').replace(/\s+/g, ' ').trim().slice(0, 180),
          publishedAt: null,
        });
      }
    }
  }
  return results;
}

/** Firecrawl Map API v2 による特定ブログ内URLの深掘り列挙 */
async function mapSiteWithFirecrawl(
  apiKey: string,
  targetUrl: string,
): Promise<DeepCrawlCandidate[]> {
  const response = await fetch('https://api.firecrawl.dev/v2/map', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      url: targetUrl,
      search: '新垣結衣 ロケ地',
      limit: 20,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    throw new Error(`Firecrawl HTTP ${response.status}`);
  }
  const payload = (await response.json()) as {
    readonly links?: ReadonlyArray<string | { readonly url?: string; readonly title?: string }>;
  };
  const results: DeepCrawlCandidate[] = [];
  for (const item of payload.links ?? []) {
    const link = typeof item === 'string' ? item : (item.url ?? '');
    const title = typeof item === 'string' ? item : (item.title ?? link);
    if (link) {
      results.push({
        provider: 'firecrawl',
        title,
        url: link,
        snippet: `Firecrawl Map (${targetUrl}) により発見されたサイト内URL`,
        publishedAt: null,
      });
    }
  }
  return results;
}

/** YouTube Data API v3 による聖地巡礼Vlog検索・概要欄収集 */
async function searchWithYouTube(
  apiKey: string,
  queries: readonly string[],
): Promise<DeepCrawlCandidate[]> {
  const results: DeepCrawlCandidate[] = [];
  for (const query of queries) {
    const params = new URLSearchParams({
      part: 'snippet',
      type: 'video',
      maxResults: '5',
      order: 'date',
      regionCode: 'JP',
      relevanceLanguage: 'ja',
      q: query,
      key: apiKey,
    });
    const response = await fetch(`https://www.googleapis.com/youtube/v3/search?${params}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!response.ok) {
      throw new Error(`YouTube API HTTP ${response.status}`);
    }
    const payload = (await response.json()) as {
      readonly items?: ReadonlyArray<{
        readonly id?: { readonly videoId?: string };
        readonly snippet?: {
          readonly title?: string;
          readonly description?: string;
          readonly publishedAt?: string;
        };
      }>;
    };
    for (const item of payload.items ?? []) {
      const videoId = item.id?.videoId;
      const title = item.snippet?.title;
      if (!videoId || !title) {
        continue;
      }
      results.push({
        provider: 'youtube',
        title: title.trim(),
        url: `https://www.youtube.com/watch?v=${videoId}`,
        snippet: (item.snippet?.description ?? '').replace(/\s+/g, ' ').trim().slice(0, 180),
        publishedAt: item.snippet?.publishedAt?.slice(0, 10) ?? null,
      });
    }
  }
  return results;
}

/** Jina Reader によるブログ記事のクリーンMarkdown抽出（APIキー不要フォールバック対応） */
async function readWithJina(
  targetUrl: string,
  apiKey: string | undefined,
): Promise<DeepCrawlCandidate> {
  const headers: Record<string, string> = { Accept: 'text/plain' };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }
  const response = await fetch(`https://r.jina.ai/${targetUrl}`, {
    headers,
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    throw new Error(`Jina Reader HTTP ${response.status}`);
  }
  const text = await response.text();
  const titleMatch = text.match(/^Title:\s*(.+)$/m);
  return {
    provider: 'jina',
    title: titleMatch?.[1]?.trim() ?? targetUrl,
    url: targetUrl,
    snippet: text.replace(/\s+/g, ' ').trim().slice(0, 240),
    publishedAt: null,
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      query: { type: 'string' },
      'map-url': { type: 'string' },
      'jina-url': { type: 'string' },
      'report-json': { type: 'string' },
      'report-md': { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
    strict: true,
    allowPositionals: false,
  });

  if (values.help) {
    printHelp();
    return;
  }

  // ローカル動作確認用: 既存の環境変数（GitHub Actions Secrets 等）を優先しつつ .env.local を自動読み込み
  await loadLocalEnvFile();

  const repoRoot = process.cwd();
  const tavilyKey = process.env.TAVILY_API_KEY?.trim();
  const firecrawlKey = process.env.FIRECRAWL_API_KEY?.trim();
  const youtubeKey = process.env.YOUTUBE_API_KEY?.trim();
  const jinaKey = process.env.JINA_API_KEY?.trim();

  const queries = values.query ? [values.query] : DEFAULT_QUERIES;
  const candidates: DeepCrawlCandidate[] = [];
  const skippedProviders: string[] = [];
  const errors: string[] = [];

  if (tavilyKey) {
    try {
      const items = await searchWithTavily(tavilyKey, queries);
      candidates.push(...items);
      console.log(`  [OK] Tavily AI Search: ${items.length}件`);
    } catch (error: unknown) {
      errors.push(`Tavily: ${error instanceof Error ? error.message : String(error)}`);
    }
  } else {
    skippedProviders.push('Tavily (TAVILY_API_KEY 未設定)');
  }

  if (firecrawlKey && values['map-url']) {
    try {
      const items = await mapSiteWithFirecrawl(firecrawlKey, values['map-url']);
      candidates.push(...items);
      console.log(`  [OK] Firecrawl Map: ${items.length}件`);
    } catch (error: unknown) {
      errors.push(`Firecrawl: ${error instanceof Error ? error.message : String(error)}`);
    }
  } else if (!firecrawlKey) {
    skippedProviders.push('Firecrawl (FIRECRAWL_API_KEY 未設定)');
  }

  if (youtubeKey) {
    try {
      const ytQueries = values.query ? [values.query] : DEFAULT_YOUTUBE_QUERIES;
      const items = await searchWithYouTube(youtubeKey, ytQueries);
      candidates.push(...items);
      console.log(`  [OK] YouTube Data API v3: ${items.length}件`);
    } catch (error: unknown) {
      errors.push(`YouTube: ${error instanceof Error ? error.message : String(error)}`);
    }
  } else {
    skippedProviders.push('YouTube Data API v3 (YOUTUBE_API_KEY 未設定)');
  }

  if (values['jina-url']) {
    try {
      const item = await readWithJina(values['jina-url'], jinaKey);
      candidates.push(item);
      console.log(`  [OK] Jina Reader: 1件 (${item.title})`);
    } catch (error: unknown) {
      errors.push(`Jina Reader: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  // URL単位で重複除去し、さらに共通関連度フィルタで無関係記事・ゴシップ・切り抜き動画を除外する
  const uniqueMap = new Map<string, DeepCrawlCandidate>();
  let filteredOutCount = 0;
  for (const item of candidates) {
    if (uniqueMap.has(item.url)) {
      continue;
    }
    // Jina / Firecrawl はユーザーが明示指定した記事・サイト深掘りのためフィルタをバイパスする
    if (
      (item.provider === 'tavily' || item.provider === 'youtube') &&
      !isRelevantYuiLocationItem({
        title: item.title,
        excerpt: item.snippet,
        url: item.url,
      })
    ) {
      filteredOutCount += 1;
      continue;
    }
    uniqueMap.set(item.url, item);
  }
  const uniqueCandidates = [...uniqueMap.values()];
  const executedAt = new Date().toISOString();

  const mdLines: string[] = [
    '### 無料AI検索・Vlog深掘り収集結果（deep-crawl-blogs）',
    '',
    `- 実行日時: ${executedAt}`,
    `- 取得候補数: ${uniqueCandidates.length}件（関連度フィルタ除外: ${filteredOutCount}件）`,
    skippedProviders.length > 0
      ? `- スキップ済み（キー未設定）: ${skippedProviders.join(', ')}`
      : '',
    '',
  ].filter(Boolean);

  for (const item of uniqueCandidates.slice(0, 30)) {
    const dt = item.publishedAt ? ` (${item.publishedAt})` : '';
    mdLines.push(`- [${item.provider}] [${item.title}](${item.url})${dt}`);
  }
  if (errors.length > 0) {
    mdLines.push('', '#### エラー', ...errors.map((e) => `- ${e}`));
  }

  if (!values['dry-run']) {
    if (values['report-json']) {
      const jsonPath = path.resolve(repoRoot, values['report-json']);
      await mkdir(path.dirname(jsonPath), { recursive: true });
      await writeFile(
        jsonPath,
        JSON.stringify(
          { executedAt, candidates: uniqueCandidates, skippedProviders, errors },
          null,
          2,
        ),
        'utf-8',
      );
    }
    if (values['report-md']) {
      const mdPath = path.resolve(repoRoot, values['report-md']);
      await mkdir(path.dirname(mdPath), { recursive: true });
      await writeFile(mdPath, `${mdLines.join('\n')}\n`, 'utf-8');
    }
  }

  console.log(
    `deep-crawl 完了: 取得 ${uniqueCandidates.length}件 / スキップ ${skippedProviders.length}件 / エラー ${errors.length}件`,
  );
}

main().catch((error: unknown) => {
  console.error(
    `deep-crawl-blogs でエラーが発生しました: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
