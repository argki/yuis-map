import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import {
  type BusinessStatus,
  BusinessStatusSchema,
  type OverridesDocument,
  OverridesDocumentSchema,
  SafeHttpUrlSchema,
  type SpotCategory,
  SpotCategorySchema,
  type SpotOverrideEntry,
  type SpotRecord,
  type SpotSource,
  SpotsDocumentSchema,
} from '../src/shared/schema/spot-schema.js';
import {
  evaluateOsmOpeningHours,
  formatOsmOpeningHoursToJapanese,
} from '../src/shared/utils/opening-hours.js';
import {
  extractOpeningHoursFromHtmlJsonLd,
  isOfficialJsonLdCandidateUrl,
} from './lib/jsonld-opening-hours.js';
import {
  calculateNameSimilarity,
  computeDistanceMeters,
  type OsmCandidateElement,
} from './lib/osm-status-matcher.js';

const OSM_MAP_API_URL = 'https://api.openstreetmap.org/api/0.6/map.json';

type HoursProviderMode = 'all' | 'osm' | 'json-ld';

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

/**
 * --merge-json で受け取る Web 調査結果 1 件分のフォーマット。
 */
interface HoursResearchEntry {
  readonly id: string;
  readonly name?: string;
  readonly status?: string | null;
  readonly osmHours?: string | null;
  readonly displayText?: string | null;
  readonly officialUrl?: string | null;
  readonly memo?: string | null;
  readonly categoryFix?: string | null;
  readonly verified?: string | null;
}

function printHelp(): void {
  console.log(`使い方:
  npm run data:enrich-hours -- [オプション]

説明:
  data/spots/spots.yml 内で存続ステータスが「営業中」かつ営業時間が未設定のスポットに対し、
  OpenStreetMap 公式 Map API v0.6（無料・APIキー不要）および公式サイトの Schema.org JSON-LD から
  営業時間情報を抽出して data/overrides/spot-overrides.yml へ非破壊・冪等に保存します。
  また --merge-json により Web 調査結果 JSON を安全に一括マージできます。

オプション:
  --provider <mode>     取得プロバイダ（all | osm | json-ld、デフォルト: all）
  --spots <path>        入力スポット YAML（デフォルト: data/spots/spots.yml）
  --overrides <path>    出力先オーバーライド YAML（デフォルト: data/overrides/spot-overrides.yml）
  --radius <meters>     OSM 照合半径（デフォルト: 120）
  --concurrency <n>     並列リクエスト数（デフォルト: 3、最大 5）
  --delay-ms <ms>       リクエスト間の待機ミリ秒（デフォルト: 250）
  --limit <n>           処理件数上限
  --force               既に営業時間設定済みのスポットも再取得する
  --merge-json <paths>  Web調査結果 JSON（カンマ区切り複数可）をオーバーライド YAML へ非破壊マージする
  --report <path>       未設定のまま残った営業中スポット一覧 JSON の出力先
  --dry-run             ファイルを書き込まずサマリーのみ表示する
  --help, -h            このヘルプを表示する`);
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

function parseProviderMode(raw: string | undefined): HoursProviderMode {
  if (!raw || raw === 'all') {
    return 'all';
  }
  if (raw === 'osm' || raw === 'json-ld') {
    return raw;
  }
  throw new Error(
    `オプション --provider には all / osm / json-ld のいずれかを指定してください（指定値: ${raw}）`,
  );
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
          'User-Agent': 'yuis-map-hours-enricher/1.1 (+https://github.com/)',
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

/**
 * スポットに紐づく公式サイト候補 URL（出典一覧＋オーバーライド出典追加）を抽出する。
 */
function collectOfficialCandidateUrls(
  spot: SpotRecord,
  overrideEntry: SpotOverrideEntry | undefined,
): string[] {
  const seen = new Set<string>();
  const urls: string[] = [];
  const allSources = [...(overrideEntry?.出典追加 ?? []), ...spot.出典一覧];

  // official-site ソースを最優先にする
  const sorted = [...allSources].sort((a, b) => {
    const aScore = a.ソースID === 'official-site' ? 0 : 1;
    const bScore = b.ソースID === 'official-site' ? 0 : 1;
    return aScore - bScore;
  });

  for (const src of sorted) {
    const url = src.参照URL;
    if (!url || seen.has(url) || !isOfficialJsonLdCandidateUrl(url)) {
      continue;
    }
    seen.add(url);
    urls.push(url);
  }
  return urls;
}

/**
 * 公式サイト HTML を取得し、Schema.org JSON-LD から営業時間を抽出する。
 */
async function fetchOpeningHoursFromOfficialJsonLd(urls: readonly string[]): Promise<{
  readonly osmHours: string;
  readonly displayText: string;
  readonly url: string;
} | null> {
  for (const url of urls) {
    try {
      const response = await fetch(url, {
        headers: {
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ja,en-US;q=0.7,en;q=0.3',
          'User-Agent': 'yuis-map-hours-enricher/1.1 (+https://github.com/)',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) {
        continue;
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
        continue;
      }
      const html = await response.text();
      const extracted = extractOpeningHoursFromHtmlJsonLd(html);
      if (extracted) {
        return {
          osmHours: extracted.osmHours,
          displayText: extracted.displayText,
          url,
        };
      }
    } catch {
      // タイムアウトや接続不可は安全にスキップする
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

/**
 * 既存の補足メモを壊さずに調査メモを統合する。
 * 自動照合のみの簡素なメモ（"OpenStreetMap照合（...）"）は具体的な調査メモで置き換える。
 */
function mergeStatusMemo(
  existingMemo: string | null | undefined,
  newMemo: string | null | undefined,
): string | null | undefined {
  const cleanedNew = newMemo?.trim();
  if (!cleanedNew) {
    return existingMemo;
  }
  const cleanedOld = existingMemo?.trim();
  if (!cleanedOld || cleanedOld.startsWith('OpenStreetMap照合')) {
    return cleanedNew;
  }
  if (cleanedOld.includes(cleanedNew)) {
    return cleanedOld;
  }
  if (cleanedNew.includes(cleanedOld)) {
    return cleanedNew;
  }
  return `${cleanedOld} / ${cleanedNew}`;
}

/**
 * Web 調査結果 JSON を spot-overrides.yml へ非破壊・冪等にマージする。
 */
async function mergeResearchJsonFiles(params: {
  readonly filePaths: readonly string[];
  readonly spotMap: ReadonlyMap<string, SpotRecord>;
  readonly overrideMap: Map<string, SpotOverrideEntry>;
  readonly force: boolean;
}): Promise<{
  readonly mergedRecords: number;
  readonly hoursUpdated: number;
  readonly statusUpdated: number;
  readonly categoryUpdated: number;
  readonly officialUrlAdded: number;
  readonly skippedUnknownIds: number;
}> {
  const { filePaths, spotMap, overrideMap, force } = params;
  const today = formatTodayIsoDate();
  let mergedRecords = 0;
  let hoursUpdated = 0;
  let statusUpdated = 0;
  let categoryUpdated = 0;
  let officialUrlAdded = 0;
  let skippedUnknownIds = 0;

  for (const filePath of filePaths) {
    const raw = await readFile(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) {
      throw new Error(`--merge-json の入力が JSON 配列ではありません: ${filePath}`);
    }

    for (const item of parsed as HoursResearchEntry[]) {
      const spot = spotMap.get(item.id);
      if (!spot) {
        skippedUnknownIds += 1;
        continue;
      }

      const existing = overrideMap.get(item.id);
      const next: SpotOverrideEntry = {
        ...existing,
        スポットID: item.id,
      };

      // 1. 営業ステータス・補足メモ・最終確認日の更新
      let effectiveStatus: BusinessStatus =
        existing?.営業状態?.ステータス ?? spot.営業状態.ステータス;
      if (item.status) {
        const statusResult = BusinessStatusSchema.safeParse(item.status);
        if (statusResult.success) {
          const prevStatus = existing?.営業状態?.ステータス ?? spot.営業状態.ステータス;
          effectiveStatus = statusResult.data;
          if (effectiveStatus !== prevStatus) {
            statusUpdated += 1;
          }
          const mergedMemo = mergeStatusMemo(
            existing?.営業状態?.補足メモ ?? spot.営業状態.補足メモ,
            item.memo,
          );
          next.営業状態 = {
            ...existing?.営業状態,
            ステータス: effectiveStatus,
            ...(mergedMemo ? { 補足メモ: mergedMemo } : {}),
            最終確認日: today,
          };
        }
      } else if (item.memo?.trim()) {
        const mergedMemo = mergeStatusMemo(
          existing?.営業状態?.補足メモ ?? spot.営業状態.補足メモ,
          item.memo,
        );
        next.営業状態 = {
          ...existing?.営業状態,
          ステータス: effectiveStatus,
          ...(mergedMemo ? { 補足メモ: mergedMemo } : {}),
          最終確認日: today,
        };
      }

      // 2. 営業時間の更新（営業中以外のステータスへ変更された場合は不要な営業時間をクリアする）
      if (effectiveStatus !== '営業中') {
        if (existing?.営業時間 || spot.営業時間) {
          next.営業時間 = null;
        }
      } else if (force || (!existing?.営業時間 && !spot.営業時間)) {
        const validOsm =
          item.osmHours && evaluateOsmOpeningHours(item.osmHours) !== null
            ? item.osmHours.trim()
            : null;
        const displayText =
          item.displayText?.trim() || (validOsm ? formatOsmOpeningHoursToJapanese(validOsm) : '');

        if (displayText.length > 0) {
          next.営業時間 = {
            OSM形式: validOsm,
            表示テキスト: displayText,
          };
          hoursUpdated += 1;
        }
      }

      // 3. カテゴリ誤分類修正の反映
      if (item.categoryFix) {
        const catResult = SpotCategorySchema.safeParse(item.categoryFix);
        if (catResult.success) {
          const validCat: SpotCategory = catResult.data;
          if (validCat !== (existing?.カテゴリ ?? spot.カテゴリ)) {
            next.カテゴリ = validCat;
            categoryUpdated += 1;
          }
        }
      }

      // 4. 公式サイト URL の重複チェック付き出典追記
      if (item.officialUrl) {
        const urlResult = SafeHttpUrlSchema.safeParse(item.officialUrl.trim());
        if (urlResult.success) {
          const officialUrl = urlResult.data;
          const existingUrls = new Set<string>(
            [...(existing?.出典追加 ?? []), ...spot.出典一覧]
              .map((s) => s.参照URL)
              .filter((u): u is string => Boolean(u)),
          );
          if (!existingUrls.has(officialUrl)) {
            const newSource: SpotSource = {
              ソースID: 'official-site',
              ソース名: item.verified?.trim()
                ? `公式サイト・参照情報（${item.verified.trim()}）`
                : '公式サイト',
              参照URL: officialUrl,
              元ファイル名: null,
              取得日: today,
            };
            next.出典追加 = [...(existing?.出典追加 ?? []), newSource];
            officialUrlAdded += 1;
          }
        }
      }

      overrideMap.set(item.id, next);
      mergedRecords += 1;
    }
  }

  return {
    mergedRecords,
    hoursUpdated,
    statusUpdated,
    categoryUpdated,
    officialUrlAdded,
    skippedUnknownIds,
  };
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
      force: { type: 'boolean', default: false },
      'merge-json': { type: 'string' },
      report: { type: 'string' },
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
  const provider = parseProviderMode(values.provider);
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
  const spotMap = new Map<string, SpotRecord>(
    spotsDoc.スポット一覧.map((spot) => [spot.スポットID, spot]),
  );
  const overridesDoc = await loadOverrides(overridesPath);
  const overrideMap = new Map<string, SpotOverrideEntry>(
    overridesDoc.スポット上書き一覧.map((entry) => [entry.スポットID, entry]),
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

  // --merge-json が指定された場合は外部調査 JSON の非破壊マージのみ実行する
  if (values['merge-json']) {
    const jsonPaths = values['merge-json']
      .split(',')
      .map((p) => p.trim())
      .filter((p) => p.length > 0)
      .map((p) => path.resolve(repoRoot, p));

    const summary = await mergeResearchJsonFiles({
      filePaths: jsonPaths,
      spotMap,
      overrideMap,
      force: values.force,
    });

    console.log('\n--- 営業時間・調査結果 JSON マージサマリー ---');
    console.log(
      `処理レコード: ${summary.mergedRecords}件（不明IDスキップ: ${summary.skippedUnknownIds}件）`,
    );
    console.log(`営業時間更新: ${summary.hoursUpdated}件`);
    console.log(`営業ステータス変更: ${summary.statusUpdated}件`);
    console.log(`カテゴリ修正: ${summary.categoryUpdated}件`);
    console.log(`公式サイト出典追加: ${summary.officialUrlAdded}件`);

    if (!values['dry-run']) {
      const saved = await saveOverrides();
      console.log(
        `オーバーライド YAML を更新しました: ${path.relative(repoRoot, overridesPath)}（計 ${saved}件）`,
      );
    }
    return;
  }

  const targetsAll = spotsDoc.スポット一覧.filter((spot) => {
    const effectiveStatus =
      overrideMap.get(spot.スポットID)?.営業状態?.ステータス ?? spot.営業状態.ステータス;
    if (effectiveStatus !== '営業中') {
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
    `営業時間自動取得開始: プロバイダ=${provider} / 対象 ${targets.length}件（営業中未設定 ${targetsAll.length}件 / 半径 ${radiusMeters}m / 並列 ${concurrency}）`,
  );

  let nextIdx = 0;
  let processed = 0;
  let foundByJsonLd = 0;
  let foundByOsm = 0;

  const worker = async () => {
    while (nextIdx < targets.length) {
      const idx = nextIdx;
      nextIdx += 1;
      const spot = targets[idx];
      if (!spot) {
        break;
      }

      const existing = overrideMap.get(spot.スポットID);
      let resolved: { readonly osmHours: string; readonly displayText: string } | null = null;

      // 1. 公式サイト JSON-LD 抽出（公式サイトの最新構造化データを優先）
      if (provider === 'all' || provider === 'json-ld') {
        const candidateUrls = collectOfficialCandidateUrls(spot, existing);
        if (candidateUrls.length > 0) {
          const jsonLdResult = await fetchOpeningHoursFromOfficialJsonLd(candidateUrls);
          if (jsonLdResult) {
            resolved = {
              osmHours: jsonLdResult.osmHours,
              displayText: jsonLdResult.displayText,
            };
            foundByJsonLd += 1;
          }
        }
      }

      // 2. OpenStreetMap Map API v0.6 照合
      if (!resolved && (provider === 'all' || provider === 'osm')) {
        const candidates = await fetchOsmElementsInBbox(
          spot.座標.緯度,
          spot.座標.経度,
          radiusMeters,
        );
        const matched = findBestOpeningHoursCandidate(spot, candidates, radiusMeters);
        if (matched) {
          resolved = {
            osmHours: matched.osmHours,
            displayText: formatOsmOpeningHoursToJapanese(matched.osmHours),
          };
          foundByOsm += 1;
        }
      }

      if (resolved) {
        overrideMap.set(spot.スポットID, {
          ...existing,
          スポットID: spot.スポットID,
          営業時間: {
            OSM形式: resolved.osmHours,
            表示テキスト: resolved.displayText,
          },
        });
      }

      processed += 1;
      if (processed % 50 === 0 || processed === targets.length) {
        console.log(
          `  進捗: ${processed}/${targets.length}件完了（JSON-LD: ${foundByJsonLd}件 / OSM: ${foundByOsm}件）`,
        );
        if (!values['dry-run']) {
          await saveOverrides();
        }
      }
      await sleep(delayMs);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => worker()));

  const totalFound = foundByJsonLd + foundByOsm;
  console.log('\n--- 営業時間自動取得サマリー ---');
  console.log(
    `対象: ${targets.length}件 / 取得成功: ${totalFound}件（JSON-LD: ${foundByJsonLd}件 / OSM: ${foundByOsm}件）`,
  );

  if (values.report) {
    const remaining = spotsDoc.スポット一覧
      .filter((spot) => {
        const effectiveStatus =
          overrideMap.get(spot.スポットID)?.営業状態?.ステータス ?? spot.営業状態.ステータス;
        if (effectiveStatus !== '営業中') {
          return false;
        }
        const existing = overrideMap.get(spot.スポットID);
        return !existing?.営業時間 && !spot.営業時間;
      })
      .map((spot) => ({
        id: spot.スポットID,
        name: spot.名称,
        category: spot.カテゴリ,
        yui: spot.本人登場,
        prefecture: spot.所在地.都道府県,
        city: spot.所在地.市区町村,
      }));
    const reportPath = path.resolve(repoRoot, values.report);
    await mkdir(path.dirname(reportPath), { recursive: true });
    await writeFile(reportPath, JSON.stringify(remaining, null, 2), 'utf-8');
    console.log(
      `未登録スポット一覧を出力しました: ${path.relative(repoRoot, reportPath)}（${remaining.length}件）`,
    );
  }

  if (!values['dry-run'] && totalFound > 0) {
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
