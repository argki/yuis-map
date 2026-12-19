import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import {
  estimateWalkMinutes,
  type NearestStation,
  type OverridesDocument,
  OverridesDocumentSchema,
  type SpotOverrideEntry,
  type SpotRecord,
  SpotsDocumentSchema,
} from '../src/shared/schema/spot-schema.js';

const HEARTRAILS_STATIONS_API_URL = 'https://express.heartrails.com/api/json';

interface HeartRailsStationRaw {
  readonly name?: string;
  readonly line?: string;
  readonly distance?: string;
}

interface HeartRailsResponse {
  readonly response?: {
    readonly station?: readonly HeartRailsStationRaw[];
  };
}

function printHelp(): void {
  console.log(`使い方:
  npm run data:enrich-stations -- [オプション]

説明:
  data/spots/spots.yml 内の最寄り駅未設定スポットに対し、HeartRails Express API（無料・APIキー不要）から
  最寄り駅（駅名・路線名・直線距離・概算徒歩分数）を取得し、data/overrides/spot-overrides.yml へ
  非破壊・冪等に保存します。離島や山間部での誤付与を防ぐため、指定距離上限を超える駅は除外します。

オプション:
  --spots <path>        入力スポット YAML（デフォルト: data/spots/spots.yml）
  --overrides <path>    出力先オーバーライド YAML（デフォルト: data/overrides/spot-overrides.yml）
  --max-distance <m>    最寄り駅として採用する最大直線距離（メートル、デフォルト: 5000）
  --concurrency <n>     並列リクエスト数（デフォルト: 4、最大 6）
  --delay-ms <ms>       リクエスト間の待機ミリ秒（デフォルト: 120）
  --limit <n>           処理件数上限（動作確認向け）
  --force               既に最寄り駅設定済みのスポットも再取得する
  --dry-run             ファイルを書き込まず取得サマリーのみ表示する
  --help, -h            このヘルプを表示する

実行例:
  npm run data:enrich-stations -- --limit 20 --dry-run
  npm run data:enrich-stations`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

/**
 * HeartRails Express の距離表記（例: "350m", "1.2km"）をメートル整数へパースする。
 */
export function parseHeartRailsDistanceMeters(raw: string | undefined): number | null {
  if (!raw) {
    return null;
  }
  const trimmed = raw.trim().toLowerCase();
  const kmMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*km$/);
  if (kmMatch?.[1]) {
    return Math.round(Number.parseFloat(kmMatch[1]) * 1000);
  }
  const mMatch = trimmed.match(/^(\d+(?:\.\d+)?)\s*m$/);
  if (mMatch?.[1]) {
    return Math.round(Number.parseFloat(mMatch[1]));
  }
  return null;
}

/**
 * HeartRails Express API から指定座標の最寄り駅（距離上限以内）を取得する。
 */
async function fetchNearestStation(
  lat: number,
  lng: number,
  maxDistanceMeters: number,
): Promise<NearestStation | null> {
  const params = new URLSearchParams({
    method: 'getStations',
    x: lng.toFixed(6),
    y: lat.toFixed(6),
  });
  const url = `${HEARTRAILS_STATIONS_API_URL}?${params.toString()}`;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'yuis-map-station-enricher/1.0 (+https://github.com/)',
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

      const json = (await response.json()) as HeartRailsResponse;
      const stations = json.response?.station ?? [];
      if (stations.length === 0) {
        return null;
      }

      // 距離が最も近く有効な駅名・路線名を持つ候補を採用する
      let best: NearestStation | null = null;
      for (const st of stations) {
        const name = st.name?.trim();
        const line = st.line?.trim();
        const dist = parseHeartRailsDistanceMeters(st.distance);
        if (!name || !line || dist === null || dist > maxDistanceMeters) {
          continue;
        }
        if (!best || dist < best.距離メートル) {
          best = {
            駅名: name,
            路線名: line,
            距離メートル: dist,
            徒歩分数: estimateWalkMinutes(dist),
          };
        }
      }
      return best;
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
      'max-distance': { type: 'string' },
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
  const maxDistanceMeters = Math.max(
    500,
    Number.parseInt(values['max-distance'] ?? '5000', 10) || 5000,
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
    if (values.force) {
      return true;
    }
    const existing = existingOverrideMap.get(spot.スポットID);
    return existing?.最寄り駅 === undefined && spot.最寄り駅 === null;
  });

  const targetSpots = limit ? targetSpotsAll.slice(0, limit) : targetSpotsAll;
  console.log(
    `最寄り駅取得開始: 対象 ${targetSpots.length}件（全未設定 ${targetSpotsAll.length}件 / 上限距離 ${maxDistanceMeters}m / 並列 ${concurrency}）`,
  );

  const saveOverrides = async (): Promise<number> => {
    const nextOverridesList = Array.from(existingOverrideMap.values()).sort((a, b) =>
      a.スポットID.localeCompare(b.スポットID, 'en'),
    );
    const nextOverridesDoc = OverridesDocumentSchema.parse({
      オーバーライド概要: overridesDoc.オーバーライド概要 ?? {
        目的: '自動変換されたスポット情報（営業状態・最寄り駅・住所・補足説明）や作品マスタに対して補完した情報を保持する。',
        運用ルール: [
          'スポットの上書きは data/spots/spots.yml 内の不変な スポットID を指定して記述する。',
          '営業状態を確認した場合は 営業状態.ステータス と 営業状態.最終確認日（YYYY-MM-DD）を記録する。',
        ],
      },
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

  // 同一座標付近（小数点4桁 ≒ 約10m四方）の結果をキャッシュして API 呼び出しを節約する
  const coordCache = new Map<string, NearestStation | null>();
  let nextIdx = 0;
  let processed = 0;
  let foundCount = 0;
  let noNearbyCount = 0;

  const runWorker = async () => {
    while (nextIdx < targetSpots.length) {
      const current = nextIdx;
      nextIdx += 1;
      const spot: SpotRecord | undefined = targetSpots[current];
      if (!spot) {
        break;
      }

      const coordKey = `${spot.座標.緯度.toFixed(4)},${spot.座標.経度.toFixed(4)}`;
      let station: NearestStation | null;
      if (coordCache.has(coordKey)) {
        station = coordCache.get(coordKey) ?? null;
      } else {
        station = await fetchNearestStation(spot.座標.緯度, spot.座標.経度, maxDistanceMeters);
        coordCache.set(coordKey, station);
        await sleep(delayMs);
      }

      const existing = existingOverrideMap.get(spot.スポットID);
      const mergedEntry: SpotOverrideEntry = {
        ...existing,
        スポットID: spot.スポットID,
        最寄り駅: station,
      };
      existingOverrideMap.set(spot.スポットID, mergedEntry);

      if (station) {
        foundCount += 1;
      } else {
        noNearbyCount += 1;
      }

      processed += 1;
      if (processed % 100 === 0 || processed === targetSpots.length) {
        console.log(
          `  進捗: ${processed}/${targetSpots.length}件完了（駅あり: ${foundCount}件 / ${maxDistanceMeters}m超・駅なし: ${noNearbyCount}件）`,
        );
        if (!values['dry-run']) {
          await saveOverrides();
        }
      }
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => runWorker()));

  console.log('\n--- 最寄り駅取得サマリー ---');
  console.log(
    `取得対象: ${targetSpots.length}件 / 最寄り駅付与: ${foundCount}件 / 周辺駅なし(${maxDistanceMeters}m超): ${noNearbyCount}件`,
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
