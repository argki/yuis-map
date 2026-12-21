import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import {
  OverridesDocumentSchema,
  type SpotOverrideEntry,
  SpotsDocumentSchema,
} from '../src/shared/schema/spot-schema.js';
import {
  calculateDistanceMeters,
  normalizeSpotNameForMatch,
} from './lib/coocan-location-parser.js';

/**
 * OpenPOI API（https://api.openpoiapi.com/v1/search）を利用した
 * 完全無料・APIキー不要・データ永続保存許可の施設照合・営業状態補完スクリプト。
 * Overture Maps / 自治体食品営業許可台帳と座標半径150m以内かつ名称一致したスポットの
 * 営業状態（「不明」→「営業中」）や公式URLをオーバーライドYAMLへ非破壊追記する。
 */

interface OpenPoiResultItem {
  readonly name?: string;
  readonly prefecture?: string;
  readonly city?: string;
  readonly address?: string;
  readonly lat?: number;
  readonly lng?: number;
  readonly source?: string;
  readonly website?: string;
  readonly attributions?: readonly string[];
}

interface OpenPoiSearchResponse {
  readonly count?: number;
  readonly results?: readonly OpenPoiResultItem[];
}

const OPENPOI_SEARCH_URL = 'https://api.openpoiapi.com/v1/search';

function printHelp(): void {
  console.log(`使い方:
  npm run data:enrich-openpoi -- [オプション]

説明:
  営業状態が「不明」のスポットを対象に OpenPOI API（完全無料・APIキー不要・DB永続保存可）で照合し、
  座標半径150m以内かつ名称一致した店舗の営業状態（営業中）および公式URLを
  data/overrides/spot-overrides.yml へ非破壊追記します。

オプション:
  --spots <path>        入力スポット YAML（デフォルト: data/spots/spots.yml）
  --overrides <path>    出力先オーバーライド YAML（デフォルト: data/overrides/spot-overrides.yml）
  --limit <number>      1回の実行で照合する最大件数（デフォルト: 40）
  --radius-m <number>   一致判定する最大距離メートル（デフォルト: 150）
  --delay-ms <number>   API呼び出し間隔ミリ秒（デフォルト: 300）
  --dry-run             オーバーライドを書き換えず照合結果のみ表示する
  --help, -h            このヘルプを表示する`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatTodayIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

async function queryOpenPoi(query: string): Promise<readonly OpenPoiResultItem[]> {
  const url = `${OPENPOI_SEARCH_URL}?q=${encodeURIComponent(query)}&limit=5`;
  const response = await fetch(url, {
    headers: { 'User-Agent': 'yuis-map-openpoi/1.0 (+https://github.com/argk/yuis-map)' },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }
  const payload = (await response.json()) as OpenPoiSearchResponse;
  return payload.results ?? [];
}

function isValidHttpUrl(url: string | undefined): url is string {
  if (!url) {
    return false;
  }
  return /^https?:\/\/[^\s]+$/i.test(url.trim());
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      spots: { type: 'string' },
      overrides: { type: 'string' },
      limit: { type: 'string' },
      'radius-m': { type: 'string' },
      'delay-ms': { type: 'string' },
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
  const overridesPath = path.resolve(
    repoRoot,
    values.overrides ?? 'data/overrides/spot-overrides.yml',
  );
  const limit = Number.parseInt(values.limit ?? '40', 10);
  const radiusMeters = Number.parseInt(values['radius-m'] ?? '150', 10);
  const delayMs = Number.parseInt(values['delay-ms'] ?? '300', 10);
  const today = formatTodayIso();

  const spotsDoc = SpotsDocumentSchema.parse(parse(await readFile(spotsPath, 'utf-8')));
  const overridesDoc = OverridesDocumentSchema.parse(parse(await readFile(overridesPath, 'utf-8')));

  const overrideMap = new Map<string, SpotOverrideEntry>(
    overridesDoc.スポット上書き一覧.map((entry) => [entry.スポットID, entry]),
  );

  // 営業状態が「不明」かつ名称が汎用（付近・道路等）でない施設スポットを優先対象にする
  const targets = spotsDoc.スポット一覧
    .filter(
      (spot) =>
        spot.営業状態.ステータス === '不明' &&
        !spot.名称.endsWith('付近') &&
        spot.カテゴリ !== '街並み・道路',
    )
    .slice(0, limit);

  let matchedCount = 0;
  let errorCount = 0;

  for (const spot of targets) {
    try {
      const results = await queryOpenPoi(spot.名称);
      const normTarget = normalizeSpotNameForMatch(spot.名称);

      const bestMatch = results.find((item) => {
        if (typeof item.lat !== 'number' || typeof item.lng !== 'number' || !item.name) {
          return false;
        }
        const dist = calculateDistanceMeters(spot.座標.緯度, spot.座標.経度, item.lat, item.lng);
        if (dist > radiusMeters) {
          return false;
        }
        const normItem = normalizeSpotNameForMatch(item.name);
        return (
          normItem.length >= 3 &&
          normTarget.length >= 3 &&
          (normItem.includes(normTarget) || normTarget.includes(normItem))
        );
      });

      if (bestMatch) {
        matchedCount += 1;
        const attribution = bestMatch.attributions?.[0] ?? 'OpenPOI API';
        const existingOverride = overrideMap.get(spot.スポットID);
        const addedSources = [...(existingOverride?.出典追加 ?? [])];
        if (isValidHttpUrl(bestMatch.website)) {
          const cleanUrl = bestMatch.website.trim();
          const alreadyHasUrl =
            spot.出典一覧.some((s) => s.参照URL === cleanUrl) ||
            addedSources.some((s) => s.参照URL === cleanUrl);
          if (!alreadyHasUrl) {
            addedSources.push({
              ソースID: 'official-site',
              ソース名: `${spot.名称} 公式サイト（OpenPOI補完）`,
              参照URL: cleanUrl,
              元ファイル名: 'data/overrides/spot-overrides.yml',
              取得日: today,
            });
          }
        }

        const updatedEntry: SpotOverrideEntry = {
          ...(existingOverride ?? { スポットID: spot.スポットID }),
          営業状態: {
            ステータス: '営業中',
            補足メモ: `OpenPOI API (${attribution}) により実在・営業を確認`,
            最終確認日: today,
          },
          ...(addedSources.length > 0 ? { 出典追加: addedSources } : {}),
        };
        overrideMap.set(spot.スポットID, updatedEntry);
        console.log(`  [MATCH] ${spot.名称} <- ${bestMatch.name} (${attribution})`);
      }
    } catch (error: unknown) {
      errorCount += 1;
      console.warn(
        `  [WARN] ${spot.名称}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    await sleep(delayMs);
  }

  if (!values['dry-run'] && matchedCount > 0) {
    const nextOverrides = OverridesDocumentSchema.parse({
      ...overridesDoc,
      スポット上書き一覧: [...overrideMap.values()].sort((a, b) =>
        a.スポットID.localeCompare(b.スポットID, 'en'),
      ),
    });
    const yamlText = stringify(nextOverrides, {
      lineWidth: 0,
      defaultStringType: 'PLAIN',
      defaultKeyType: 'PLAIN',
    });
    await writeFile(overridesPath, yamlText, 'utf-8');
  }

  console.log(`\n=== OpenPOI 照合補完サマリー${values['dry-run'] ? '（DRY-RUN）' : ''} ===`);
  console.log(
    `照合対象: ${targets.length}件 / 一致補完: ${matchedCount}件 / エラー: ${errorCount}件`,
  );
}

main().catch((error: unknown) => {
  console.error(
    `OpenPOI 補完スクリプトでエラーが発生しました: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
