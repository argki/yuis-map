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
import {
  evaluateOsmOpeningHours,
  formatOsmOpeningHoursToJapanese,
} from '../src/shared/utils/opening-hours.js';
import {
  calculateNameSimilarity,
  computeDistanceMeters,
  type OsmCandidateElement,
} from './lib/osm-status-matcher.js';

const OSM_MAP_API_URL = 'https://api.openstreetmap.org/api/0.6/map.json';

interface OsmApiRawElement {
  readonly type: 'node' | 'way' | 'relation';
  readonly id: number;
  readonly lat?: number;
  readonly lon?: number;
  readonly nodes?: readonly number[];
  readonly tags?: Record<string, string>;
}

interface OsmApiResponse {
  readonly elements?: readonly OsmApiRawElement[];
}

function printHelp(): void {
  console.log(`使い方:
  npm run data:enrich-hours -- [オプション]

説明:
  data/spots/spots.yml 内で存続ステータスが「営業中」かつ営業時間が未設定のスポットに対し、
  OpenStreetMap 公式 Map API v0.6（無料・APIキー不要）から周辺地物を照合して
  opening_hours タグを抽出し、data/overrides/spot-overrides.yml へ非破壊・冪等に保存します。

オプション:
  --spots <path>        入力スポット YAML（デフォルト: data/spots/spots.yml）
  --overrides <path>    出力先オーバーライド YAML（デフォルト: data/overrides/spot-overrides.yml）
  --radius <meters>     照合半径（デフォルト: 120）
  --concurrency <n>     並列リクエスト数（デフォルト: 3、最大 5）
  --delay-ms <ms>       リクエスト間の待機ミリ秒（デフォルト: 250）
  --limit <n>           処理件数上限
  --force               既に営業時間設定済みのスポットも再取得する
  --dry-run             ファイルを書き込まずサマリーのみ表示する
  --help, -h            このヘルプを表示する`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function fetchOsmElementsInBbox(
  lat: number,
  lng: number,
  radiusMeters: number,
): Promise<OsmCandidateElement[]> {
  const latDelta = radiusMeters / 111_000;
  const lngDelta = radiusMeters / (111_000 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const bbox = `${(lng - lngDelta).toFixed(6)},${(lat - latDelta).toFixed(6)},${(lng + lngDelta).toFixed(6)},${(lat + latDelta).toFixed(6)}`;
  const url = `${OSM_MAP_API_URL}?bbox=${bbox}`;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'yuis-map-hours-enricher/1.0 (+https://github.com/)',
        },
        signal: AbortSignal.timeout(15_000),
      });
      if (response.status === 429 || response.status >= 500) {
        await sleep(1200 * (attempt + 1));
        continue;
      }
      if (!response.ok) {
        return [];
      }
      const json = (await response.json()) as OsmApiResponse;
      const elements = json.elements ?? [];
      const nodeCoords = new Map<number, { lat: number; lng: number }>();
      for (const el of elements) {
        if (el.type === 'node' && el.lat !== undefined && el.lon !== undefined) {
          nodeCoords.set(el.id, { lat: el.lat, lng: el.lon });
        }
      }

      const candidates: OsmCandidateElement[] = [];
      for (const el of elements) {
        if (!el.tags?.opening_hours) {
          continue;
        }
        let elLat: number | undefined = el.lat;
        let elLng: number | undefined = el.lon;
        if ((elLat === undefined || elLng === undefined) && el.nodes && el.nodes.length > 0) {
          let sumLat = 0;
          let sumLng = 0;
          let count = 0;
          for (const nodeId of el.nodes) {
            const c = nodeCoords.get(nodeId);
            if (c) {
              sumLat += c.lat;
              sumLng += c.lng;
              count += 1;
            }
          }
          if (count > 0) {
            elLat = sumLat / count;
            elLng = sumLng / count;
          }
        }
        if (elLat !== undefined && elLng !== undefined) {
          candidates.push({
            id: el.id,
            type: el.type,
            lat: elLat,
            lng: elLng,
            tags: el.tags,
          });
        }
      }
      return candidates;
    } catch {
      await sleep(1200 * (attempt + 1));
    }
  }
  return [];
}

function findBestOpeningHoursCandidate(
  spot: SpotRecord,
  candidates: readonly OsmCandidateElement[],
  radiusMeters: number,
): { readonly osmHours: string; readonly matchedName: string } | null {
  let best: { osmHours: string; matchedName: string; score: number } | null = null;
  for (const el of candidates) {
    const rawHours = el.tags.opening_hours?.trim();
    if (!rawHours) {
      continue;
    }
    const dist = computeDistanceMeters(spot.座標.緯度, spot.座標.経度, el.lat, el.lng);
    if (dist > radiusMeters) {
      continue;
    }
    const nameCandidates = [
      el.tags.name,
      el.tags['name:ja'],
      el.tags['name:en'],
      el.tags.brand,
      el.tags.official_name,
    ].filter((v): v is string => Boolean(v && v.trim().length > 0));

    let bestSim = 0;
    let bestLabel = '';
    for (const candidateName of nameCandidates) {
      const sim = calculateNameSimilarity(spot.名称, candidateName);
      if (sim > bestSim) {
        bestSim = sim;
        bestLabel = candidateName;
      }
      for (const alias of spot.別名一覧) {
        const aliasSim = calculateNameSimilarity(alias, candidateName);
        if (aliasSim > bestSim) {
          bestSim = aliasSim;
          bestLabel = candidateName;
        }
      }
    }

    if (bestSim < 0.55) {
      continue;
    }

    // opening_hours パッケージでパース可能であることを事前検証する
    if (evaluateOsmOpeningHours(rawHours) === null) {
      continue;
    }

    const score = bestSim * 100 - dist * 0.25;
    if (!best || score > best.score) {
      best = { osmHours: rawHours, matchedName: bestLabel, score };
    }
  }
  return best ? { osmHours: best.osmHours, matchedName: best.matchedName } : null;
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
      radius: { type: 'string' },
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
  const radiusMeters = Math.max(50, Number.parseInt(values.radius ?? '120', 10) || 120);
  const concurrency = Math.max(1, Math.min(5, Number.parseInt(values.concurrency ?? '3', 10) || 3));
  const delayMs = Math.max(100, Number.parseInt(values['delay-ms'] ?? '250', 10) || 250);
  const limit = values.limit ? Math.max(1, Number.parseInt(values.limit, 10)) : null;

  const spotsDoc = SpotsDocumentSchema.parse(parse(await readFile(spotsPath, 'utf-8')));
  const overridesDoc = await loadOverrides(overridesPath);
  const overrideMap = new Map<string, SpotOverrideEntry>(
    overridesDoc.スポット上書き一覧.map((entry) => [entry.スポットID, entry]),
  );

  const targetsAll = spotsDoc.スポット一覧.filter((spot) => {
    if (spot.営業状態.ステータス !== '営業中') {
      return false;
    }
    if (values.force) {
      return true;
    }
    const existing = overrideMap.get(spot.スポットID);
    return !existing?.営業時間 && !spot.営業時間;
  });

  const targets = limit ? targetsAll.slice(0, limit) : targetsAll;
  console.log(
    `OSM 営業時間取得開始: 対象 ${targets.length}件（営業中未設定 ${targetsAll.length}件 / 半径 ${radiusMeters}m / 並列 ${concurrency}）`,
  );

  const saveOverrides = async (): Promise<number> => {
    const nextList = Array.from(overrideMap.values()).sort((a, b) =>
      a.スポットID.localeCompare(b.スポットID, 'en'),
    );
    const nextDoc = OverridesDocumentSchema.parse({
      オーバーライド概要: overridesDoc.オーバーライド概要,
      スポット上書き一覧: nextList,
      作品上書き一覧: overridesDoc.作品上書き一覧,
    });
    await mkdir(path.dirname(overridesPath), { recursive: true });
    await writeFile(
      overridesPath,
      stringify(nextDoc, {
        lineWidth: 0,
        defaultStringType: 'PLAIN',
        defaultKeyType: 'PLAIN',
      }),
      'utf-8',
    );
    return nextList.length;
  };

  let nextIdx = 0;
  let processed = 0;
  let foundCount = 0;

  const worker = async () => {
    while (nextIdx < targets.length) {
      const idx = nextIdx;
      nextIdx += 1;
      const spot = targets[idx];
      if (!spot) {
        break;
      }

      const candidates = await fetchOsmElementsInBbox(spot.座標.緯度, spot.座標.経度, radiusMeters);
      const matched = findBestOpeningHoursCandidate(spot, candidates, radiusMeters);
      if (matched) {
        const existing = overrideMap.get(spot.スポットID);
        overrideMap.set(spot.スポットID, {
          ...existing,
          スポットID: spot.スポットID,
          営業時間: {
            OSM形式: matched.osmHours,
            表示テキスト: formatOsmOpeningHoursToJapanese(matched.osmHours),
          },
        });
        foundCount += 1;
      }

      processed += 1;
      if (processed % 50 === 0 || processed === targets.length) {
        console.log(
          `  進捗: ${processed}/${targets.length}件完了（営業時間取得: ${foundCount}件）`,
        );
        if (!values['dry-run']) {
          await saveOverrides();
        }
      }
      await sleep(delayMs);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  console.log('\n--- OSM 営業時間取得サマリー ---');
  console.log(`対象: ${targets.length}件 / 営業時間取得成功: ${foundCount}件`);

  if (!values['dry-run']) {
    const saved = await saveOverrides();
    console.log(
      `オーバーライド YAML を更新しました: ${path.relative(repoRoot, overridesPath)}（計 ${saved}件）`,
    );
  }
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
