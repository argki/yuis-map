import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import {
  type OverridesDocument,
  OverridesDocumentSchema,
  type SpotOverrideEntry,
  type SpotRecord,
  SpotsDocumentSchema,
} from '../src/shared/schema/spot-schema.js';

const HEARTRAILS_GEO_API_URL = 'https://geoapi.heartrails.com/api/json';

interface HeartRailsLocationRaw {
  readonly prefecture?: string;
  readonly city?: string;
  readonly town?: string;
}

interface HeartRailsGeoResponse {
  readonly response?: {
    readonly location?: readonly HeartRailsLocationRaw[];
  };
}

function printHelp(): void {
  console.log(`使い方:
  npm run data:enrich-locations -- [オプション]

説明:
  data/spots/spots.yml 内の都道府県・市区町村が未設定の国内スポットに対し、
  HeartRails Geo API（無料・APIキー不要）による逆ジオコーディングで都道府県・市区町村を取得し、
  data/overrides/spot-overrides.yml へ非破壊・冪等に保存します。
  これにより Google マップ名称検索の曖昧さ回避精度とエリア検索性を向上させます。

オプション:
  --spots <path>        入力スポット YAML（デフォルト: data/spots/spots.yml）
  --overrides <path>    出力先オーバーライド YAML（デフォルト: data/overrides/spot-overrides.yml）
  --concurrency <n>     並列リクエスト数（デフォルト: 4、最大 6）
  --delay-ms <ms>       リクエスト間の待機ミリ秒（デフォルト: 120）
  --limit <n>           処理件数上限（動作確認向け）
  --force               既に設定済みのスポットも再取得する
  --dry-run             ファイルを書き込まず取得サマリーのみ表示する
  --help, -h            このヘルプを表示する`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isJapanCoordinate(lat: number, lng: number): boolean {
  return lat >= 20 && lat <= 46 && lng >= 122 && lng <= 154;
}

/**
 * HeartRails Geo API で座標から都道府県・市区町村を逆ジオコーディングする。
 */
async function fetchPrefectureAndCity(
  lat: number,
  lng: number,
): Promise<{ readonly prefecture: string; readonly city: string } | null> {
  const params = new URLSearchParams({
    method: 'searchByGeoLocation',
    x: lng.toFixed(6),
    y: lat.toFixed(6),
  });
  const url = `${HEARTRAILS_GEO_API_URL}?${params.toString()}`;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'yuis-map-location-enricher/1.0 (+https://github.com/)',
        },
        signal: AbortSignal.timeout(15_000),
      });

      if (response.status === 429 || response.status >= 500) {
        await sleep(1000 * (attempt + 1));
        continue;
      }
      if (!response.ok) {
        return null;
      }

      const json = (await response.json()) as HeartRailsGeoResponse;
      const first = json.response?.location?.[0];
      const prefecture = first?.prefecture?.trim();
      const city = first?.city?.trim();
      if (!prefecture || !city) {
        return null;
      }
      return { prefecture, city };
    } catch {
      await sleep(1000 * (attempt + 1));
    }
  }
  return null;
}

async function loadOverrides(overridesPath: string): Promise<OverridesDocument> {
  try {
    const rawText = await readFile(overridesPath, 'utf-8');
    const parsed: unknown = parse(rawText);
    if (parsed === null || parsed === undefined) {
      return OverridesDocumentSchema.parse({});
    }
    return OverridesDocumentSchema.parse(parsed);
  } catch (error: unknown) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return OverridesDocumentSchema.parse({});
    }
    throw new Error(
      `オーバーライド YAML の読み込みに失敗しました (${overridesPath}): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      spots: { type: 'string' },
      overrides: { type: 'string' },
      concurrency: { type: 'string' },
      'delay-ms': { type: 'string' },
      limit: { type: 'string' },
      force: { type: 'boolean', default: false },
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
  const concurrency = Math.max(1, Math.min(6, Number.parseInt(values.concurrency ?? '4', 10) || 4));
  const delayMs = Math.max(50, Number.parseInt(values['delay-ms'] ?? '120', 10) || 120);
  const limit = values.limit ? Math.max(1, Number.parseInt(values.limit, 10)) : null;

  const spotsRaw = await readFile(spotsPath, 'utf-8');
  const spotsDoc = SpotsDocumentSchema.parse(parse(spotsRaw));
  const overridesDoc = await loadOverrides(overridesPath);

  const existingOverrideMap = new Map<string, SpotOverrideEntry>(
    overridesDoc.スポット上書き一覧.map((entry) => [entry.スポットID, entry]),
  );

  const targetSpotsAll = spotsDoc.スポット一覧.filter((spot) => {
    if (!isJapanCoordinate(spot.座標.緯度, spot.座標.経度)) {
      return false;
    }
    if (values.force) {
      return true;
    }
    const existing = existingOverrideMap.get(spot.スポットID);
    const hasPref = Boolean(existing?.所在地?.都道府県 ?? spot.所在地.都道府県);
    const hasCity = Boolean(existing?.所在地?.市区町村 ?? spot.所在地.市区町村);
    return !hasPref || !hasCity;
  });

  const targetSpots = limit ? targetSpotsAll.slice(0, limit) : targetSpotsAll;
  console.log(
    `所在地逆ジオコーディング開始: 対象 ${targetSpots.length}件（国内未設定 ${targetSpotsAll.length}件 / 並列 ${concurrency}）`,
  );

  const saveOverrides = async (): Promise<number> => {
    const nextOverridesList = Array.from(existingOverrideMap.values()).sort((a, b) =>
      a.スポットID.localeCompare(b.スポットID, 'en'),
    );
    const nextOverridesDoc = OverridesDocumentSchema.parse({
      オーバーライド概要: overridesDoc.オーバーライド概要,
      スポット上書き一覧: nextOverridesList,
      作品上書き一覧: overridesDoc.作品上書き一覧,
    });
    await mkdir(path.dirname(overridesPath), { recursive: true });
    const yamlText = stringify(nextOverridesDoc, {
      lineWidth: 0,
      defaultStringType: 'PLAIN',
      defaultKeyType: 'PLAIN',
    });
    await writeFile(overridesPath, yamlText, 'utf-8');
    return nextOverridesList.length;
  };

  // 小数点3桁（約100m四方）のキャッシュで同一エリアのAPI呼び出しを節約する
  const coordCache = new Map<
    string,
    { readonly prefecture: string; readonly city: string } | null
  >();
  let nextIdx = 0;
  let processed = 0;
  let enrichedCount = 0;
  let missedCount = 0;

  const runWorker = async () => {
    while (nextIdx < targetSpots.length) {
      const current = nextIdx;
      nextIdx += 1;
      const spot: SpotRecord | undefined = targetSpots[current];
      if (!spot) {
        break;
      }

      const coordKey = `${spot.座標.緯度.toFixed(3)},${spot.座標.経度.toFixed(3)}`;
      let loc: { readonly prefecture: string; readonly city: string } | null;
      if (coordCache.has(coordKey)) {
        loc = coordCache.get(coordKey) ?? null;
      } else {
        loc = await fetchPrefectureAndCity(spot.座標.緯度, spot.座標.経度);
        coordCache.set(coordKey, loc);
        await sleep(delayMs);
      }

      if (loc) {
        const existing = existingOverrideMap.get(spot.スポットID);
        existingOverrideMap.set(spot.スポットID, {
          ...existing,
          スポットID: spot.スポットID,
          所在地: {
            ...existing?.所在地,
            都道府県: existing?.所在地?.都道府県 ?? spot.所在地.都道府県 ?? loc.prefecture,
            市区町村: existing?.所在地?.市区町村 ?? spot.所在地.市区町村 ?? loc.city,
          },
        });
        enrichedCount += 1;
      } else {
        missedCount += 1;
      }

      processed += 1;
      if (processed % 150 === 0 || processed === targetSpots.length) {
        console.log(
          `  進捗: ${processed}/${targetSpots.length}件完了（補完成功: ${enrichedCount}件 / 未取得: ${missedCount}件）`,
        );
        if (!values['dry-run']) {
          await saveOverrides();
        }
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => runWorker()));

  console.log('\n--- 所在地逆ジオコーディングサマリー ---');
  console.log(
    `対象: ${targetSpots.length}件 / 補完成功: ${enrichedCount}件 / 未取得: ${missedCount}件`,
  );

  if (values['dry-run']) {
    console.log('(--dry-run のためオーバーライド YAML は更新しませんでした)');
    return;
  }

  const savedCount = await saveOverrides();
  console.log(
    `オーバーライド YAML を更新しました: ${path.relative(repoRoot, overridesPath)}（計 ${savedCount}件）`,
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
