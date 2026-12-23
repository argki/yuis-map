import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import { SpotsDocumentSchema } from '../src/shared/schema/spot-schema.js';
import {
  BlogWatchlistSchema,
  formatBlogHarvestMarkdown,
  type HarvestedBlogItem,
  parseRssOrAtomFeed,
  parseWpRestPosts,
} from './lib/blog-feed-parser.js';

function printHelp(): void {
  console.log(`使い方:
  npm run data:harvest-blogs -- [オプション]

説明:
  個人ブログ巡回台帳（data/raw/blog-sources/watchlist.yml）に登録された
  APIキー不要の完全無料ソース（WP REST API / はてなブックマークRSS / Google News RSS / 個人ブログRSS）を巡回し、
  既存 spots.yml に未参照のロケ地・聖地巡礼記事レポートを出力します。

オプション:
  --watchlist <path>     巡回台帳 YAML（デフォルト: data/raw/blog-sources/watchlist.yml）
  --spots <path>         既存参照URL確認用スポット YAML（デフォルト: data/spots/spots.yml）
  --report-json <path>   JSONレポート出力先（任意）
  --report-md <path>     Markdownレポート出力先（任意）
  --max-per-source <n>   1ソースあたりの最大取得件数（デフォルト: 10）
  --dry-run              レポートファイルを書き込まずサマリーのみ表示する
  --help, -h             このヘルプを表示する`);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      watchlist: { type: 'string' },
      spots: { type: 'string' },
      'report-json': { type: 'string' },
      'report-md': { type: 'string' },
      'max-per-source': { type: 'string' },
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

  const repoRoot = process.cwd();
  const watchlistPath = path.resolve(
    repoRoot,
    values.watchlist ?? 'data/raw/blog-sources/watchlist.yml',
  );
  const spotsPath = path.resolve(repoRoot, values.spots ?? 'data/spots/spots.yml');
  const maxPerSource = Number.parseInt(values['max-per-source'] ?? '10', 10);

  const watchlist = BlogWatchlistSchema.parse(parse(await readFile(watchlistPath, 'utf-8')));
  const spotsDoc = SpotsDocumentSchema.parse(parse(await readFile(spotsPath, 'utf-8')));

  const existingUrls = new Set<string>();
  for (const spot of spotsDoc.スポット一覧) {
    for (const src of spot.出典一覧) {
      if (src.参照URL) {
        existingUrls.add(src.参照URL);
      }
    }
  }

  const activeSources = watchlist.巡回対象一覧.filter((src) => src.有効);
  const allItems: HarvestedBlogItem[] = [];
  const seenUrls = new Set<string>();
  const errors: Array<{ readonly sourceId: string; readonly message: string }> = [];
  let succeededSources = 0;

  for (const source of activeSources) {
    try {
      const requestHeaders: Record<string, string> = {
        'User-Agent': 'yuis-map-blog-harvester/1.0 (+https://github.com/argk/yuis-map)',
        Accept:
          source.種別 === 'wp-rest'
            ? 'application/json, text/plain, */*'
            : 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
        'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
      };

      const response = await fetch(source.URL, {
        headers: requestHeaders,
        signal: AbortSignal.timeout(15000),
      });

      let items: HarvestedBlogItem[];
      if (response.ok) {
        items =
          source.種別 === 'wp-rest'
            ? parseWpRestPosts(await response.json(), source, existingUrls, maxPerSource)
            : parseRssOrAtomFeed(await response.text(), source, existingUrls, maxPerSource);
      } else if (source.種別 === 'wp-rest' && response.status === 403) {
        // REST API が制限（HTTP 403）されている WordPress サイト向け: 公開 RSS (/feed/) へ正規フォールバック
        const origin = new URL(source.URL).origin;
        const fallbackFeedUrl = `${origin}/feed/`;
        const fallbackRes = await fetch(fallbackFeedUrl, {
          headers: {
            'User-Agent': 'yuis-map-blog-harvester/1.0 (+https://github.com/argk/yuis-map)',
            Accept:
              'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8',
            'Accept-Language': 'ja,en-US;q=0.9,en;q=0.8',
          },
          signal: AbortSignal.timeout(15000),
        });
        if (!fallbackRes.ok) {
          throw new Error(
            `HTTP ${response.status} (RSS fallback ${fallbackFeedUrl}: HTTP ${fallbackRes.status})`,
          );
        }
        items = parseRssOrAtomFeed(
          await fallbackRes.text(),
          { ...source, 種別: 'rss' },
          existingUrls,
          maxPerSource,
        );
        console.log(`  [INFO] ${source.名称}: REST API 403 のため RSS (/feed/) へ切替成功`);
      } else {
        throw new Error(`HTTP ${response.status}`);
      }

      let uniqueAdded = 0;
      for (const item of items) {
        if (!seenUrls.has(item.url)) {
          seenUrls.add(item.url);
          allItems.push(item);
          uniqueAdded += 1;
        }
      }
      succeededSources += 1;
      console.log(`  [OK] ${source.名称}: ${uniqueAdded}件`);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      errors.push({ sourceId: source.ソースID, message });
      console.warn(`  [WARN] ${source.名称} (${source.ソースID}): ${message}`);
    }
    // 同一ドメイン連続アクセスによる HTTP 429 を避けるため礼儀正しい間隔を空ける
    await new Promise((resolve) => setTimeout(resolve, 800));
  }

  const executedAt = new Date().toISOString();
  const reportObj = {
    executedAt,
    totalSources: activeSources.length,
    succeededSources,
    totalItems: allItems.length,
    newItemCount: allItems.filter((it) => !it.isAlreadyReferenced).length,
    items: allItems,
    errors,
  };
  const reportMd = formatBlogHarvestMarkdown({
    executedAt,
    totalSources: activeSources.length,
    succeededSources,
    items: allItems,
    errors,
  });

  if (!values['dry-run']) {
    if (values['report-json']) {
      const jsonPath = path.resolve(repoRoot, values['report-json']);
      await mkdir(path.dirname(jsonPath), { recursive: true });
      await writeFile(jsonPath, JSON.stringify(reportObj, null, 2), 'utf-8');
    }
    if (values['report-md']) {
      const mdPath = path.resolve(repoRoot, values['report-md']);
      await mkdir(path.dirname(mdPath), { recursive: true });
      await writeFile(mdPath, reportMd, 'utf-8');
    }
  }

  console.log('\n=== 個人ブログ・フィード巡回サマリー ===');
  console.log(
    `成功ソース: ${succeededSources}/${activeSources.length} / 検知記事: ${allItems.length}件（うち未参照URL: ${reportObj.newItemCount}件）`,
  );
}

main().catch((error: unknown) => {
  console.error(
    `ブログ収集スクリプトでエラーが発生しました: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
