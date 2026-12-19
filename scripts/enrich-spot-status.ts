import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import {
  type BusinessStatus,
  type OverridesDocument,
  OverridesDocumentSchema,
  type SpotOverrideEntry,
  type SpotRecord,
  SpotsDocumentSchema,
} from '../src/shared/schema/spot-schema.js';
import {
  calculateNameSimilarity,
  classifyOsmTagsToStatus,
  computeDistanceMeters,
  matchSpotAgainstOsmCandidates,
  type OsmCandidateElement,
} from './lib/osm-status-matcher.js';

const OSM_MAP_API_URL = 'https://api.openstreetmap.org/api/0.6/map.json';
const GEOAPIFY_SEARCH_API_URL = 'https://api.geoapify.com/v1/geocode/search';
const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
] as const;

type ProviderMode = 'auto' | 'osm-api' | 'geoapify' | 'overpass';

interface OsmApiRawElement {
  readonly type: 'node' | 'way' | 'relation';
  readonly id: number;
  readonly lat?: number;
  readonly lon?: number;
  readonly nodes?: readonly number[];
  readonly center?: { readonly lat: number; readonly lon: number };
  readonly tags?: Record<string, string>;
}

interface OsmApiResponse {
  readonly elements?: readonly OsmApiRawElement[];
}

interface GeoapifyFeature {
  readonly properties?: {
    readonly name?: string;
    readonly address_line1?: string;
    readonly formatted?: string;
    readonly lat?: number;
    readonly lon?: number;
    readonly category?: string;
    readonly result_type?: string;
    readonly datasource?: {
      readonly raw?: Record<string, string | number | boolean>;
    };
  };
}

interface GeoapifyResponse {
  readonly features?: readonly GeoapifyFeature[];
}

function printHelp(): void {
  console.log(`使い方:
  npm run data:enrich-status -- [オプション]

説明:
  data/spots/spots.yml 内で営業状態が「不明」となっているスポットに対し、
  OpenStreetMap 公式 Map API v0.6（APIキー不要）および任意で Geoapify 検索 API を用いて
  座標周辺の地物情報を照合し、特定できた営業状態を data/overrides/spot-overrides.yml へ非破壊・冪等に反映します。

オプション:
  --provider <mode>     照合プロバイダ（auto | osm-api | geoapify | overpass、デフォルト: auto）
  --spots <path>        入力スポット YAML（デフォルト: data/spots/spots.yml）
  --overrides <path>    出力先オーバーライド YAML（デフォルト: data/overrides/spot-overrides.yml）
  --radius <meters>     周辺検索半径（デフォルト: 130）
  --concurrency <n>     並列リクエスト数（デフォルト: 3、最大 5）
  --delay-ms <ms>       リクエスト間の待機ミリ秒（デフォルト: 250）
  --limit <n>           照合対象スポット数の上限（動作確認・分割実行向け）
  --report <path>       未特定スポット一覧を JSON 出力するパス（任意）
  --merge-json <paths>  Web調査等の結果 JSON 配列（カンマ区切り複数指定可）をオーバーライド YAML へ非破壊マージする
  --dry-run             ファイルを書き込まず判定サマリーのみ表示する
  --help, -h            このヘルプを表示する

実行例:
  npm run data:enrich-status -- --limit 30 --dry-run
  npm run data:enrich-status -- --report work/unresolved-spots.json`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function formatTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 環境変数または .env.local から VITE_GEOAPIFY_API_KEY を安全に取得する（ログ出力は一切しない）。
 */
async function resolveGeoapifyApiKey(repoRoot: string): Promise<string | null> {
  const fromEnv = process.env.VITE_GEOAPIFY_API_KEY?.trim();
  if (fromEnv) {
    return fromEnv;
  }
  try {
    const envLocal = await readFile(path.join(repoRoot, '.env.local'), 'utf-8');
    const match = envLocal.match(/^VITE_GEOAPIFY_API_KEY=(.+)$/m);
    const value = match?.[1]?.trim().replace(/^['"]|['"]$/g, '');
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

/**
 * 近接スポットを空間グリッドでクラスタリングし、OSM API v0.6 の bbox リクエスト回数を削減する。
 */
function groupSpotsIntoBboxClusters(
  spots: readonly SpotRecord[],
  radiusMeters: number,
): Array<{
  readonly spots: readonly SpotRecord[];
  readonly south: number;
  readonly west: number;
  readonly north: number;
  readonly east: number;
}> {
  const visited = new Set<string>();
  const clusters: Array<{
    readonly spots: readonly SpotRecord[];
    readonly south: number;
    readonly west: number;
    readonly north: number;
    readonly east: number;
  }> = [];

  for (const seed of spots) {
    if (visited.has(seed.スポットID)) {
      continue;
    }
    const members: SpotRecord[] = [seed];
    visited.add(seed.スポットID);

    // 半径 180m 以内の近接スポットを同一 bbox リクエストへまとめる（bbox 肥大化を防ぐため上限 180m）
    for (const other of spots) {
      if (visited.has(other.スポットID)) {
        continue;
      }
      const dist = computeDistanceMeters(
        seed.座標.緯度,
        seed.座標.経度,
        other.座標.緯度,
        other.座標.経度,
      );
      if (dist <= 180) {
        members.push(other);
        visited.add(other.スポットID);
      }
    }

    let minLat = Number.POSITIVE_INFINITY;
    let maxLat = Number.NEGATIVE_INFINITY;
    let minLng = Number.POSITIVE_INFINITY;
    let maxLng = Number.NEGATIVE_INFINITY;
    for (const member of members) {
      minLat = Math.min(minLat, member.座標.緯度);
      maxLat = Math.max(maxLat, member.座標.緯度);
      minLng = Math.min(minLng, member.座標.経度);
      maxLng = Math.max(maxLng, member.座標.経度);
    }

    const padLat = radiusMeters / 111_320;
    const midLat = (minLat + maxLat) / 2;
    const padLng = radiusMeters / (111_320 * Math.max(0.2, Math.cos((midLat * Math.PI) / 180)));

    clusters.push({
      spots: members,
      south: minLat - padLat,
      west: minLng - padLng,
      north: maxLat + padLat,
      east: maxLng + padLng,
    });
  }

  return clusters;
}

/**
 * OSM Map API v0.6 の JSON レスポンスから、way の代表中心座標も補完して候補地物リストへ変換する。
 */
function parseOsmApiElements(elements: readonly OsmApiRawElement[]): OsmCandidateElement[] {
  const nodeCoords = new Map<number, { readonly lat: number; readonly lng: number }>();
  for (const el of elements) {
    if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
      nodeCoords.set(el.id, { lat: el.lat, lng: el.lon });
    }
  }

  const candidates: OsmCandidateElement[] = [];
  for (const el of elements) {
    if (!el.tags || Object.keys(el.tags).length === 0) {
      continue;
    }

    if (el.type === 'node' && typeof el.lat === 'number' && typeof el.lon === 'number') {
      candidates.push({
        type: 'node',
        id: el.id,
        lat: el.lat,
        lng: el.lon,
        tags: el.tags,
      });
      continue;
    }

    if (el.type === 'way' && el.nodes && el.nodes.length > 0) {
      let sumLat = 0;
      let sumLng = 0;
      let count = 0;
      for (const nodeId of el.nodes) {
        const pt = nodeCoords.get(nodeId);
        if (pt) {
          sumLat += pt.lat;
          sumLng += pt.lng;
          count += 1;
        }
      }
      if (count > 0) {
        candidates.push({
          type: 'way',
          id: el.id,
          lat: sumLat / count,
          lng: sumLng / count,
          tags: el.tags,
        });
      }
      continue;
    }

    if (el.center && typeof el.center.lat === 'number' && typeof el.center.lon === 'number') {
      candidates.push({
        type: el.type,
        id: el.id,
        lat: el.center.lat,
        lng: el.center.lon,
        tags: el.tags,
      });
    }
  }

  return candidates;
}

/**
 * OpenStreetMap Map API v0.6 から指定 bbox の地物一覧を取得する。
 */
async function fetchOsmMapBbox(bbox: {
  readonly south: number;
  readonly west: number;
  readonly north: number;
  readonly east: number;
}): Promise<readonly OsmCandidateElement[]> {
  const bboxParam = `${bbox.west.toFixed(6)},${bbox.south.toFixed(6)},${bbox.east.toFixed(6)},${bbox.north.toFixed(6)}`;
  const url = `${OSM_MAP_API_URL}?bbox=${bboxParam}`;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'User-Agent': 'yuis-map-status-enricher/1.0 (+https://github.com/)',
        },
        signal: AbortSignal.timeout(25_000),
      });

      if (response.status === 429 || response.status >= 500) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      if (!response.ok) {
        return [];
      }
      const json = (await response.json()) as OsmApiResponse;
      return parseOsmApiElements(json.elements ?? []);
    } catch {
      await sleep(1200 * (attempt + 1));
    }
  }
  return [];
}

/**
 * Geoapify Search API（OSM ベース）でスポット名＋周辺座標バイアス検索を行い、一致する現役地物を照合する。
 */
async function matchSpotViaGeoapify(
  spot: SpotRecord,
  apiKey: string,
): Promise<{
  readonly status: BusinessStatus;
  readonly matchedName: string;
  readonly reason: string;
  readonly address: string | null;
} | null> {
  const params = new URLSearchParams({
    text: spot.名称,
    lang: 'ja',
    limit: '5',
    filter: `circle:${spot.座標.経度.toFixed(6)},${spot.座標.緯度.toFixed(6)},300`,
    bias: `proximity:${spot.座標.経度.toFixed(6)},${spot.座標.緯度.toFixed(6)}`,
    apiKey,
  });

  try {
    const response = await fetch(`${GEOAPIFY_SEARCH_API_URL}?${params.toString()}`, {
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      return null;
    }
    const json = (await response.json()) as GeoapifyResponse;
    const features = json.features ?? [];

    let best: {
      readonly status: BusinessStatus;
      readonly matchedName: string;
      readonly reason: string;
      readonly address: string | null;
      readonly score: number;
    } | null = null;

    for (const feature of features) {
      const props = feature.properties;
      if (!props || typeof props.lat !== 'number' || typeof props.lon !== 'number') {
        continue;
      }
      const dist = computeDistanceMeters(spot.座標.緯度, spot.座標.経度, props.lat, props.lon);
      if (dist > 260) {
        continue;
      }

      const rawObj = props.datasource?.raw ?? {};
      const stringTags: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawObj)) {
        if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
          stringTags[k] = String(v);
        }
      }

      const candidateNames = [
        props.name,
        stringTags['name:ja'],
        stringTags.name,
        stringTags.official_name,
        stringTags.alt_name,
        props.address_line1,
      ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

      let sim = 0;
      let matchedName = candidateNames[0] ?? '';
      for (const candidateName of candidateNames) {
        const s = calculateNameSimilarity(spot.名称, candidateName);
        if (s > sim) {
          sim = s;
          matchedName = candidateName;
        }
      }

      const minSim = dist <= 80 ? 0.58 : dist <= 160 ? 0.68 : 0.78;
      if (sim < minSim) {
        continue;
      }

      const classified = classifyOsmTagsToStatus(stringTags, spot.カテゴリ);
      if (!classified) {
        continue;
      }

      const score = sim * 0.8 + Math.max(0, 1 - dist / 300) * 0.2;
      if (!best || score > best.score) {
        best = {
          status: classified.status,
          matchedName,
          reason: `Geoapify/OSM照合(${classified.reason})`,
          address: props.formatted ?? null,
          score,
        };
      }
    }

    if (!best) {
      return null;
    }
    return {
      status: best.status,
      matchedName: best.matchedName,
      reason: best.reason,
      address: best.address,
    };
  } catch {
    return null;
  }
}

/**
 * Overpass API によるフォールバック取得（--provider overpass 指定時）。
 */
async function fetchOverpassSingleCluster(
  spots: readonly SpotRecord[],
  radiusMeters: number,
): Promise<readonly OsmCandidateElement[]> {
  const latDelta = radiusMeters / 111_320;
  const lines = ['[out:json][timeout:25];', '('];
  for (const spot of spots) {
    const lat = spot.座標.緯度;
    const lng = spot.座標.経度;
    const lngDelta = radiusMeters / (111_320 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
    lines.push(
      `  nw["name"][!"highway"](${(lat - latDelta).toFixed(6)},${(lng - lngDelta).toFixed(6)},${(lat + latDelta).toFixed(6)},${(lng + lngDelta).toFixed(6)});`,
    );
  }
  lines.push(');');
  lines.push('out center tags qt;');
  const body = new URLSearchParams({ data: lines.join('\n') });

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const endpoint =
      OVERPASS_ENDPOINTS[attempt % OVERPASS_ENDPOINTS.length] ?? OVERPASS_ENDPOINTS[0];
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
          'User-Agent': 'yuis-map-status-enricher/1.0',
        },
        body: body.toString(),
        signal: AbortSignal.timeout(35_000),
      });
      if (!response.ok) {
        await sleep(2000 * (attempt + 1));
        continue;
      }
      const json = (await response.json()) as OsmApiResponse;
      return parseOsmApiElements(json.elements ?? []);
    } catch {
      await sleep(2000 * (attempt + 1));
    }
  }
  return [];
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
      provider: { type: 'string' },
      spots: { type: 'string' },
      overrides: { type: 'string' },
      radius: { type: 'string' },
      concurrency: { type: 'string' },
      'delay-ms': { type: 'string' },
      limit: { type: 'string' },
      report: { type: 'string' },
      'merge-json': { type: 'string' },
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

  const provider = (values.provider ?? 'auto') as ProviderMode;
  if (!['auto', 'osm-api', 'geoapify', 'overpass'].includes(provider)) {
    throw new Error(`未対応の --provider です: ${provider}`);
  }

  const repoRoot = process.cwd();
  const spotsPath = path.resolve(repoRoot, values.spots ?? 'data/spots/spots.yml');
  const overridesPath = path.resolve(
    repoRoot,
    values.overrides ?? 'data/overrides/spot-overrides.yml',
  );
  const radiusMeters = Math.max(40, Number.parseInt(values.radius ?? '130', 10) || 130);
  const concurrency = Math.max(1, Math.min(5, Number.parseInt(values.concurrency ?? '3', 10) || 3));
  const delayMs = Math.max(100, Number.parseInt(values['delay-ms'] ?? '250', 10) || 250);
  const limit = values.limit ? Math.max(1, Number.parseInt(values.limit, 10)) : null;

  const geoapifyApiKey = await resolveGeoapifyApiKey(repoRoot);
  if (provider === 'geoapify' && !geoapifyApiKey) {
    throw new Error('VITE_GEOAPIFY_API_KEY が未設定のため --provider geoapify を実行できません');
  }

  const spotsRaw = await readFile(spotsPath, 'utf-8');
  const spotsDoc = SpotsDocumentSchema.parse(parse(spotsRaw));
  const overridesDoc = await loadOverrides(overridesPath);

  const existingOverrideMap = new Map<string, SpotOverrideEntry>(
    overridesDoc.スポット上書き一覧.map((entry) => [entry.スポットID, entry]),
  );

  // ステータスが「不明」かつ既存オーバーライドでステータス未確定のスポットを抽出する
  const targetSpotsAll = spotsDoc.スポット一覧.filter((spot) => {
    if (spot.営業状態.ステータス !== '不明') {
      return false;
    }
    const existing = existingOverrideMap.get(spot.スポットID);
    return !existing?.営業状態?.ステータス || existing.営業状態.ステータス === '不明';
  });

  const targetSpots = limit ? targetSpotsAll.slice(0, limit) : targetSpotsAll;
  const today = formatTodayIsoDate();

  const statusBreakdown: Record<BusinessStatus, number> = {
    開店中: 0,
    閉店: 0,
    閉業: 0,
    休業中: 0,
    '解体・現存せず': 0,
    '常設施設・屋外': 0,
    不明: 0,
  };

  let matchedCount = 0;
  const unresolvedMap = new Map<string, SpotRecord>(targetSpots.map((s) => [s.スポットID, s]));

  const saveOverrides = async (): Promise<number> => {
    const nextOverridesList = Array.from(existingOverrideMap.values()).sort((a, b) =>
      a.スポットID.localeCompare(b.スポットID, 'en'),
    );
    const nextOverridesDoc = OverridesDocumentSchema.parse({
      オーバーライド概要: overridesDoc.オーバーライド概要 ?? {
        目的: '自動変換されたスポット情報（営業状態・住所・補足説明・検索タグ・別名）や作品マスタに対して、手動および自動照合で補完した情報を保持する。',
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

  // --merge-json 指定時は外部調査結果 JSON 配列（{ spotId, status, memo }[]）を検証してオーバーライドへマージする
  if (values['merge-json']) {
    const spotIdSet = new Set(spotsDoc.スポット一覧.map((s) => s.スポットID));
    const jsonPaths = values['merge-json']
      .split(',')
      .map((item) => item.trim())
      .filter((item) => item.length > 0);
    let mergedCount = 0;

    for (const relPath of jsonPaths) {
      const fullPath = path.resolve(repoRoot, relPath);
      const rawJson = await readFile(fullPath, 'utf-8');
      const items = JSON.parse(rawJson) as Array<{
        readonly spotId: string;
        readonly status: BusinessStatus;
        readonly memo?: string;
      }>;

      for (const item of items) {
        if (!spotIdSet.has(item.spotId) || item.status === '不明') {
          continue;
        }
        const existing = existingOverrideMap.get(item.spotId);
        const mergedEntry: SpotOverrideEntry = {
          ...existing,
          スポットID: item.spotId,
          営業状態: {
            ...existing?.営業状態,
            ステータス: item.status,
            補足メモ: item.memo ?? existing?.営業状態?.補足メモ ?? null,
            最終確認日: today,
          },
        };
        existingOverrideMap.set(item.spotId, mergedEntry);
        statusBreakdown[item.status] += 1;
        mergedCount += 1;
      }
    }

    console.log(`JSON マージ完了: ${mergedCount}件（ファイル数: ${jsonPaths.length}）`);
    for (const [status, count] of Object.entries(statusBreakdown)) {
      if (count > 0) {
        console.log(`  ${status}: ${count}件`);
      }
    }
    if (!values['dry-run']) {
      const savedCount = await saveOverrides();
      console.log(
        `オーバーライド YAML を更新しました: ${path.relative(repoRoot, overridesPath)}（計 ${savedCount}件）`,
      );
    }
    return;
  }

  const registerMatch = (spot: SpotRecord, status: BusinessStatus, memoText: string) => {
    matchedCount += 1;
    statusBreakdown[status] += 1;
    unresolvedMap.delete(spot.スポットID);
    const existing = existingOverrideMap.get(spot.スポットID);
    const mergedEntry: SpotOverrideEntry = {
      ...existing,
      スポットID: spot.スポットID,
      営業状態: {
        ...existing?.営業状態,
        ステータス: status,
        補足メモ: existing?.営業状態?.補足メモ ?? memoText,
        最終確認日: today,
      },
    };
    existingOverrideMap.set(spot.スポットID, mergedEntry);
  };

  console.log(
    `照合開始: 対象 ${targetSpots.length}件（全不明 ${targetSpotsAll.length}件 / provider=${provider} / 半径=${radiusMeters}m / 並列=${concurrency}）`,
  );

  // フェーズ 1: OSM Map API v0.6（または Overpass）による空間クラスタ一括照合
  if (provider === 'auto' || provider === 'osm-api' || provider === 'overpass') {
    const clusters = groupSpotsIntoBboxClusters(targetSpots, radiusMeters);
    console.log(`[フェーズ1] OSM空間照合: ${targetSpots.length}件 -> ${clusters.length}クラスタ`);

    let nextIndex = 0;
    let completedClusters = 0;

    const runWorker = async () => {
      while (nextIndex < clusters.length) {
        const currentIdx = nextIndex;
        nextIndex += 1;
        const cluster = clusters[currentIdx];
        if (!cluster) {
          break;
        }

        const candidates =
          provider === 'overpass'
            ? await fetchOverpassSingleCluster(cluster.spots, radiusMeters)
            : await fetchOsmMapBbox(cluster);

        for (const spot of cluster.spots) {
          const match = matchSpotAgainstOsmCandidates({
            spotName: spot.名称,
            spotAliases: spot.別名一覧,
            spotLat: spot.座標.緯度,
            spotLng: spot.座標.経度,
            spotCategory: spot.カテゴリ,
            candidates,
            maxDistanceMeters: radiusMeters + 30,
          });
          if (match) {
            registerMatch(
              spot,
              match.status,
              `OpenStreetMap照合（${match.osmName} / ${match.matchedReason}）`,
            );
          }
        }

        completedClusters += 1;
        if (completedClusters % 25 === 0 || completedClusters === clusters.length) {
          console.log(
            `  進捗: ${completedClusters}/${clusters.length}クラスタ完了（累計一致: ${matchedCount}件）`,
          );
          if (!values['dry-run'] && matchedCount > 0) {
            await saveOverrides();
          }
        }

        await sleep(delayMs);
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
  }

  // フェーズ 2: 未特定スポットに対する Geoapify Search API 補完照合（APIキー利用可能時）
  if (
    (provider === 'auto' || provider === 'geoapify') &&
    geoapifyApiKey &&
    unresolvedMap.size > 0
  ) {
    const remaining = Array.from(unresolvedMap.values());
    console.log(`[フェーズ2] Geoapify/OSM名称検索補完: 残り ${remaining.length}件`);

    let nextIdx = 0;
    let done = 0;

    const runGeoWorker = async () => {
      while (nextIdx < remaining.length) {
        const current = nextIdx;
        nextIdx += 1;
        const spot = remaining[current];
        if (!spot) {
          break;
        }
        const match = await matchSpotViaGeoapify(spot, geoapifyApiKey);
        if (match) {
          registerMatch(spot, match.status, `${match.reason}（${match.matchedName}）`);
        }
        done += 1;
        if (done % 40 === 0 || done === remaining.length) {
          console.log(
            `  補完進捗: ${done}/${remaining.length}件完了（累計一致: ${matchedCount}件）`,
          );
          if (!values['dry-run'] && matchedCount > 0) {
            await saveOverrides();
          }
        }
        await sleep(150);
      }
    };

    await Promise.all(Array.from({ length: concurrency }, () => runGeoWorker()));
  }

  const unresolvedSpots = Array.from(unresolvedMap.values()).map((spot) => ({
    spotId: spot.スポットID,
    name: spot.名称,
    category: spot.カテゴリ,
    lat: spot.座標.緯度,
    lng: spot.座標.経度,
    description: spot.説明,
  }));
  statusBreakdown.不明 = unresolvedSpots.length;

  console.log('\n--- 営業状態照合結果サマリー ---');
  console.log(`照合成功: ${matchedCount}件 / 未特定: ${unresolvedSpots.length}件`);
  for (const [status, count] of Object.entries(statusBreakdown)) {
    if (count > 0) {
      console.log(`  ${status}: ${count}件`);
    }
  }

  if (values.report) {
    const reportPath = path.resolve(repoRoot, values.report);
    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, JSON.stringify(unresolvedSpots, null, 2), 'utf-8');
    console.log(`未特定スポット一覧を出力しました: ${path.relative(repoRoot, reportPath)}`);
  }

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
