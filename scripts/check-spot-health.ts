import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import { type SpotRecord, SpotsDocumentSchema } from '../src/shared/schema/spot-schema.js';
import { calculateNameSimilarity, computeDistanceMeters } from './lib/osm-status-matcher.js';
import {
  buildHealthReportMarkdown,
  classifyUrlCheckResult,
  type HealthCheckReport,
  type HotpepperDiffFinding,
  hasSignificantHoursDifference,
  type UrlCheckFinding,
} from './lib/spot-health-check.js';

const HOTPEPPER_GOURMET_API_URL = 'https://webservice.recruit.co.jp/hotpepper/gourmet/v1/';

interface HotpepperShop {
  readonly id?: string;
  readonly name?: string;
  readonly lat?: number;
  readonly lng?: number;
  readonly open?: string;
  readonly close?: string;
  readonly urls?: { readonly pc?: string };
}

interface HotpepperApiResponse {
  readonly results?: {
    readonly shop?: readonly HotpepperShop[];
    readonly error?: readonly { readonly message?: string }[];
  };
}

interface UrlGroupTarget {
  readonly url: string;
  readonly spotIds: string[];
  readonly spotNames: string[];
  readonly checkClosureSignals: boolean;
}

function printHelp(): void {
  console.log(`使い方:
  npm run data:check-health -- [オプション]

説明:
  data/spots/spots.yml の出典 URL・公式 URL のリンク切れおよび閉業・移転兆候を定期検査し、
  さらに環境変数 HOTPEPPER_API_KEY が設定されている場合のみリクルート ホットペッパーグルメ API（無料）で
  営業中飲食店の営業時間変更・未登録候補を照合して JSON / Markdown レポートを生成します。
  ※ リクルートWEBサービス利用規約（24時間キャッシュ制限）を遵守するため、API 応答は YAML へ保存せずレポート出力のみ行います。

オプション:
  --spots <path>         入力スポット YAML（デフォルト: data/spots/spots.yml）
  --only-open            営業中・休業中・常設施設のみ対象にする（閉業・解体済みの古いURLを除外）
  --only-yui             本人登場スポットのみ対象にする
  --concurrency <n>      並列リクエスト数（デフォルト: 4、最大 6）
  --delay-ms <ms>        同一ホストへのリクエスト間隔ミリ秒（デフォルト: 500）
  --limit <n>            URL チェック件数上限（動作確認向け）
  --skip-hotpepper       HOTPEPPER_API_KEY が設定されていても API 照合をスキップする
  --hotpepper-limit <n>  ホットペッパー API 照合の飲食店上限件数
  --report-json <path>   構造化レポート JSON の出力先
  --report-md <path>     GitHub Issue 向け Markdown レポートの出力先
  --dry-run              外部リクエストを行わず対象件数のみ表示する
  --help, -h             このヘルプを表示する`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * 環境変数または .env.local から HOTPEPPER_API_KEY を安全に取得する（値はログ出力しない）。
 */
async function resolveHotpepperApiKey(repoRoot: string): Promise<string | null> {
  const fromEnv = process.env.HOTPEPPER_API_KEY?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  try {
    const envLocal = await readFile(path.join(repoRoot, '.env.local'), 'utf-8');
    const match = envLocal.match(/^HOTPEPPER_API_KEY=(.+)$/m);
    const value = match?.[1]?.trim().replace(/^['"]|['"]$/g, '');
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

/**
 * ホスト単位の最終アクセス時刻を管理し、同一サーバーへ連続負荷をかけないよう待機する。
 */
function createHostRateLimiter(delayMs: number) {
  const hostNextAvailableAt = new Map<string, number>();
  return async (url: string): Promise<void> => {
    let host = 'unknown';
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      return;
    }
    const now = Date.now();
    const scheduled = Math.max(now, hostNextAvailableAt.get(host) ?? now);
    hostNextAvailableAt.set(host, scheduled + delayMs);
    const waitMs = scheduled - now;
    if (waitMs > 0) {
      await sleep(waitMs);
    }
  };
}

/**
 * URL に対して GET リクエストを送り、ステータスと先頭 HTML（最大 120KB）を取得する。
 */
async function fetchUrlHealth(target: UrlGroupTarget): Promise<UrlCheckFinding> {
  try {
    const response = await fetch(target.url, {
      method: 'GET',
      headers: {
        Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'ja,en-US;q=0.7,en;q=0.3',
        'User-Agent': 'yuis-map-health-checker/1.0 (+https://github.com/)',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(12_000),
    });

    const contentType = response.headers.get('content-type') ?? '';
    let html: string | null = null;
    if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
      const fullText = await response.text();
      html = fullText.slice(0, 120_000);
    }

    return classifyUrlCheckResult({
      url: target.url,
      httpStatus: response.status,
      html,
      errorMessage: null,
      spotIds: target.spotIds,
      spotNames: target.spotNames,
      checkClosureSignals: target.checkClosureSignals,
    });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : String(error);
    return classifyUrlCheckResult({
      url: target.url,
      httpStatus: null,
      html: null,
      errorMessage: message.slice(0, 120),
      spotIds: target.spotIds,
      spotNames: target.spotNames,
      checkClosureSignals: target.checkClosureSignals,
    });
  }
}

/**
 * ホットペッパーグルメ API で座標周辺の飲食店を検索し、名称類似度で最も近い店舗を返す。
 */
async function queryHotpepperBestMatch(
  spot: SpotRecord,
  apiKey: string,
): Promise<HotpepperShop | null> {
  const params = new URLSearchParams({
    key: apiKey,
    format: 'json',
    lat: spot.座標.緯度.toFixed(6),
    lng: spot.座標.経度.toFixed(6),
    range: '1', // 300m 圏内
    count: '20',
  });
  const url = `${HOTPEPPER_GOURMET_API_URL}?${params.toString()}`;
  try {
    const response = await fetch(url, {
      headers: {
        Accept: 'application/json',
        'User-Agent': 'yuis-map-health-checker/1.0 (+https://github.com/)',
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) {
      return null;
    }
    const data = (await response.json()) as HotpepperApiResponse;
    const shops = data.results?.shop ?? [];
    let best: { shop: HotpepperShop; score: number } | null = null;

    for (const shop of shops) {
      if (!shop.name) {
        continue;
      }
      const dist =
        typeof shop.lat === 'number' && typeof shop.lng === 'number'
          ? computeDistanceMeters(spot.座標.緯度, spot.座標.経度, shop.lat, shop.lng)
          : 200;
      if (dist > 250) {
        continue;
      }
      let bestSim = calculateNameSimilarity(spot.名称, shop.name);
      for (const alias of spot.別名一覧) {
        bestSim = Math.max(bestSim, calculateNameSimilarity(alias, shop.name));
      }
      if (bestSim < 0.55) {
        continue;
      }
      const score = bestSim * 100 - dist * 0.2;
      if (!best || score > best.score) {
        best = { shop, score };
      }
    }
    return best?.shop ?? null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      spots: { type: 'string' },
      'only-open': { type: 'boolean', default: false },
      'only-yui': { type: 'boolean', default: false },
      concurrency: { type: 'string' },
      'delay-ms': { type: 'string' },
      limit: { type: 'string' },
      'skip-hotpepper': { type: 'boolean', default: false },
      'hotpepper-limit': { type: 'string' },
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

  const repoRoot = process.cwd();
  const spotsPath = path.resolve(repoRoot, values.spots ?? 'data/spots/spots.yml');
  const concurrency = Math.max(1, Math.min(6, Number.parseInt(values.concurrency ?? '4', 10) || 4));
  const delayMs = Math.max(100, Number.parseInt(values['delay-ms'] ?? '500', 10) || 500);
  const limit = values.limit ? Math.max(1, Number.parseInt(values.limit, 10)) : null;
  const hotpepperLimit = values['hotpepper-limit']
    ? Math.max(1, Number.parseInt(values['hotpepper-limit'], 10))
    : null;

  const spotsDoc = SpotsDocumentSchema.parse(parse(await readFile(spotsPath, 'utf-8')));
  const filteredSpots = spotsDoc.スポット一覧.filter((spot) => {
    if (values['only-yui'] && !spot.本人登場) {
      return false;
    }
    if (
      values['only-open'] &&
      (spot.営業状態.ステータス === '閉業' || spot.営業状態.ステータス === '解体・現存せず')
    ) {
      return false;
    }
    return true;
  });

  // ユニーク URL ごとに集約し、同一 URL への重複リクエストを防ぐ
  const urlGroupMap = new Map<string, UrlGroupTarget>();
  for (const spot of filteredSpots) {
    const isActiveStore = spot.営業状態.ステータス === '営業中';
    for (const src of spot.出典一覧) {
      const url = src.参照URL;
      if (!url) {
        continue;
      }
      const existing = urlGroupMap.get(url);
      // 公式サイトソースまたは単体店舗 URL に限り閉業兆候キーワード検査を有効化する
      const shouldCheckClosure = isActiveStore && src.ソースID === 'official-site';
      if (existing) {
        if (!existing.spotIds.includes(spot.スポットID)) {
          existing.spotIds.push(spot.スポットID);
          existing.spotNames.push(spot.名称);
        }
        if (shouldCheckClosure) {
          urlGroupMap.set(url, { ...existing, checkClosureSignals: true });
        }
      } else {
        urlGroupMap.set(url, {
          url,
          spotIds: [spot.スポットID],
          spotNames: [spot.名称],
          checkClosureSignals: shouldCheckClosure,
        });
      }
    }
  }

  const allTargets = Array.from(urlGroupMap.values()).sort((a, b) =>
    a.url.localeCompare(b.url, 'en'),
  );
  const targets = limit ? allTargets.slice(0, limit) : allTargets;

  const hotpepperApiKey = values['skip-hotpepper'] ? null : await resolveHotpepperApiKey(repoRoot);
  const hotpepperCandidatesAll = filteredSpots.filter(
    (spot) => spot.営業状態.ステータス === '営業中' && spot.カテゴリ === '飲食店',
  );
  const hotpepperTargets = hotpepperLimit
    ? hotpepperCandidatesAll.slice(0, hotpepperLimit)
    : hotpepperCandidatesAll;

  console.log(
    `スポットヘルスチェック設定: 対象URL ${targets.length}件（全体 ${allTargets.length}件 / 関連スポット ${filteredSpots.length}件） / ホットペッパーAPI=${hotpepperApiKey ? `有効(${hotpepperTargets.length}件)` : 'スキップ'}`,
  );

  if (values['dry-run']) {
    console.log('--dry-run のため外部リクエストを実行せず終了します。');
    return;
  }

  const waitForHost = createHostRateLimiter(delayMs);
  const brokenUrls: UrlCheckFinding[] = [];
  const closureSignals: UrlCheckFinding[] = [];
  const warningUrls: UrlCheckFinding[] = [];

  let nextIdx = 0;
  let checked = 0;

  const worker = async () => {
    while (nextIdx < targets.length) {
      const idx = nextIdx;
      nextIdx += 1;
      const target = targets[idx];
      if (!target) {
        break;
      }
      await waitForHost(target.url);
      const finding = await fetchUrlHealth(target);
      if (finding.severity === 'broken') {
        brokenUrls.push(finding);
      } else if (finding.severity === 'closure-signal') {
        closureSignals.push(finding);
      } else if (finding.severity === 'warning') {
        warningUrls.push(finding);
      }
      checked += 1;
      if (checked % 50 === 0 || checked === targets.length) {
        console.log(
          `  URL検査進捗: ${checked}/${targets.length}件（リンク切れ: ${brokenUrls.length} / 閉業兆候: ${closureSignals.length} / 警告: ${warningUrls.length}）`,
        );
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const hotpepperFindings: HotpepperDiffFinding[] = [];
  let hotpepperCheckedCount = 0;

  if (hotpepperApiKey) {
    console.log(`ホットペッパーグルメ API 照合開始: ${hotpepperTargets.length}件`);
    for (const spot of hotpepperTargets) {
      const matched = await queryHotpepperBestMatch(spot, hotpepperApiKey);
      hotpepperCheckedCount += 1;
      if (matched?.open) {
        const currentText = spot.営業時間?.表示テキスト ?? null;
        if (!currentText) {
          hotpepperFindings.push({
            spotId: spot.スポットID,
            spotName: spot.名称,
            kind: 'missing-hours-candidate',
            currentDisplayText: null,
            hotpepperShopName: matched.name ?? null,
            hotpepperOpen: matched.open,
            hotpepperClose: matched.close ?? null,
            hotpepperUrl: matched.urls?.pc ?? null,
            note: `API候補あり（${matched.name ?? ''} / ページ参照で営業時間確認可能）`,
          });
        } else if (hasSignificantHoursDifference(currentText, matched.open)) {
          hotpepperFindings.push({
            spotId: spot.スポットID,
            spotName: spot.名称,
            kind: 'hours-diff-candidate',
            currentDisplayText: currentText,
            hotpepperShopName: matched.name ?? null,
            hotpepperOpen: matched.open,
            hotpepperClose: matched.close ?? null,
            hotpepperUrl: matched.urls?.pc ?? null,
            note: `営業時間に差分候補あり（店舗ページで最新確認推奨: ${matched.urls?.pc ?? matched.name ?? ''}）`,
          });
        }
      }
      await sleep(250);
    }
  }

  const report: HealthCheckReport = {
    generatedAt: new Date().toISOString(),
    checkedUrlCount: targets.length,
    checkedSpotCount: filteredSpots.length,
    brokenUrls: [...brokenUrls].sort((a, b) => a.url.localeCompare(b.url, 'en')),
    closureSignals: [...closureSignals].sort((a, b) => a.url.localeCompare(b.url, 'en')),
    warningUrls: [...warningUrls].sort((a, b) => a.url.localeCompare(b.url, 'en')),
    hotpepperEnabled: Boolean(hotpepperApiKey),
    hotpepperCheckedCount,
    hotpepperFindings,
  };

  const markdown = buildHealthReportMarkdown(report);

  if (values['report-json']) {
    const outPath = path.resolve(repoRoot, values['report-json']);
    await mkdir(path.dirname(outPath), { recursive: true });
    await writeFile(outPath, JSON.stringify(report, null, 2), 'utf-8');
    console.log(`JSON レポートを保存しました: ${path.relative(repoRoot, outPath)}`);
  }

  if (values['report-md']) {
    const outPath = path.resolve(repoRoot, values['report-md']);
    await mkdir(path.dirname(outPath), { recursive: true });
    await writeFile(outPath, markdown, 'utf-8');
    console.log(`Markdown レポートを保存しました: ${path.relative(repoRoot, outPath)}`);
  }

  console.log('\n--- スポットヘルスチェックサマリー ---');
  console.log(
    `検査URL: ${report.checkedUrlCount}件 / リンク切れ: ${report.brokenUrls.length}件 / 閉業兆候: ${report.closureSignals.length}件 / 警告: ${report.warningUrls.length}件 / ホットペッパー候補: ${report.hotpepperFindings.length}件`,
  );
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((error: unknown) => {
    console.error(`エラー: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
