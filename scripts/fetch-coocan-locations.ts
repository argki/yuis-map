import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import {
  SpotsDocumentSchema,
  type WorkMaster,
  WorksDocumentSchema,
} from '../src/shared/schema/spot-schema.js';
import {
  type CoocanLocationFile,
  CoocanLocationFileSchema,
  type CoocanSpotEntry,
} from './adapters/coocan-location/schema.js';
import {
  type ExistingSpotRef,
  findDuplicateSpot,
  parseCoocanWorkHtml,
} from './lib/coocan-location-parser.js';

/**
 * ドラマロケ地案内（location.la.coocan.jp）の対象26作品と本プロジェクト作品IDの対応表。
 */
interface CoocanWorkTarget {
  readonly workId: string;
  readonly pageFile: string;
}

const COOCAN_WORK_TARGETS: readonly CoocanWorkTarget[] = [
  { workId: 'd201610_nigehaji', pageFile: 'NIGEHAJI_tbs.html' },
  { workId: 'e2021_nigehaji', pageFile: 'NIGEHAJI_tbs-SP.html' },
  { workId: 'd201810_kemonare', pageFile: 'kemonare.html' },
  { workId: 'd201304_soratobu', pageFile: 'soratobu-tbs.html' },
  { workId: 'd202304_kyojo0', pageFile: 'kyojo0.html' },
  { workId: 'd202008_oyabaka', pageFile: 'oyabaka.html' },
  { workId: 'd202104_dragon', pageFile: 'dragonzakura2021.html' },
  { workId: 'd200507_dragon', pageFile: 'dragonzakura.html' },
  { workId: 'd201510_okitegami', pageFile: 'okitegami.html' },
  { workId: 'd201204_legalhigh', pageFile: 'legal-high.html' },
  { workId: 'e2013_legalhigh', pageFile: 'legal-high-SP.html' },
  { workId: 'd201310_legalhigh', pageFile: 'legal-high2.html' },
  { workId: 'e2014_legalhigh', pageFile: 'legal-high-SP2.html' },
  { workId: 'd200807_codeblue', pageFile: 'codeblue.html' },
  { workId: 'e2009_codeblue', pageFile: 'codeblue-SP.html' },
  { workId: 'd201001_codeblue', pageFile: 'codeblue2nd.html' },
  { workId: 'd201707_codeblue', pageFile: 'codeblue3rd.html' },
  { workId: 'm2018_codeblue', pageFile: 'codeblue-movie.html' },
  { workId: 'd201107_zenkaigirl', pageFile: 'zenkai_girl.html' },
  { workId: 'd200904_smile09', pageFile: 'smile09.html' },
  { workId: 'd201401_ssaigo', pageFile: 'S-saigonokeikan.html' },
  { workId: 'd200707_papamusume', pageFile: 'papa-musume7.html' },
  { workId: 'd200604_gal', pageFile: 'gal.html' },
  { workId: 'e2012_yukai', pageFile: 'yukai.html' },
  { workId: 'e2011_ranma', pageFile: 'ranma.html' },
  { workId: 'e2006_truelove', pageFile: 'truelove.html' },
];

const COOCAN_BASE_URL = 'https://location.la.coocan.jp/';
const GSI_SEARCH_URL = 'https://msearch.gsi.go.jp/address-search/AddressSearch';

function printHelp(): void {
  console.log(`使い方:
  npm run data:fetch-coocan -- [オプション]

説明:
  ドラマロケ地案内（location.la.coocan.jp）の26作品ページを取得してHTML解析し、
  座標未記載行は国土地理院住所検索APIでジオコーディング補完したうえで、
  既存スポットと重複排除した純粋未収録スポットを data/raw/coocan-location/coocan-locations.yml へ保存します。

オプション:
  --output <path>       出力先 YAML（デフォルト: data/raw/coocan-location/coocan-locations.yml）
  --existing <path>     重複排除の基準にする既存スポット YAML（デフォルト: data/spots/spots.yml）
  --works <path>        作品マスタ YAML（デフォルト: data/spots/works.yml）
  --delay-ms <number>   作品ページ取得間隔ミリ秒（デフォルト: 800）
  --threshold-m <num>   同一スポット判定距離メートル（デフォルト: 120）
  --dry-run             ファイルを書き込まず抽出・重複排除統計のみ表示する
  --help, -h            このヘルプを表示する`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function formatTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Shift_JIS / UTF-8 混在に対応して HTML テキストを取得する。
 */
async function fetchHtmlText(url: string): Promise<string> {
  const response = await fetch(url, {
    headers: { 'User-Agent': 'yuis-map-coocan-fetcher/1.0 (+https://github.com/argk/yuis-map)' },
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: ${url}`);
  }
  const buffer = await response.arrayBuffer();
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(buffer);
  // 文字化け置換文字（U+FFFD）が多い場合は Shift_JIS として再デコードする
  if ((utf8.match(/\uFFFD/g)?.length ?? 0) > 5) {
    return new TextDecoder('shift_jis', { fatal: false }).decode(buffer);
  }
  return utf8;
}

interface GsiFeature {
  readonly geometry?: { readonly coordinates?: readonly [number, number] };
  readonly properties?: { readonly title?: string };
}

/**
 * 国土地理院住所検索APIで住所を緯度・経度へ変換する。
 * 誤ジオコーディングを防ぐため、返却タイトルが指定都道府県で始まる結果のみ採用する。
 */
async function geocodeWithGsi(
  address: string,
  expectedPrefecture: string | null,
  cache: Map<string, { readonly lat: number; readonly lng: number } | null>,
): Promise<{ readonly lat: number; readonly lng: number } | null> {
  const key = `${expectedPrefecture ?? ''}|${address}`;
  if (cache.has(key)) {
    return cache.get(key) ?? null;
  }

  try {
    const url = `${GSI_SEARCH_URL}?q=${encodeURIComponent(address)}`;
    const response = await fetch(url, {
      headers: { 'User-Agent': 'yuis-map-coocan-fetcher/1.0' },
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok) {
      cache.set(key, null);
      return null;
    }
    const items = (await response.json()) as GsiFeature[];
    for (const item of items) {
      const coords = item.geometry?.coordinates;
      const title = item.properties?.title ?? '';
      if (!coords || coords.length < 2) {
        continue;
      }
      if (expectedPrefecture && !title.startsWith(expectedPrefecture)) {
        continue;
      }
      const result = { lat: Number(coords[1].toFixed(6)), lng: Number(coords[0].toFixed(6)) };
      cache.set(key, result);
      return result;
    }
  } catch {
    // 通信失敗時は安全にスキップする
  }

  cache.set(key, null);
  return null;
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      output: { type: 'string' },
      existing: { type: 'string' },
      works: { type: 'string' },
      'delay-ms': { type: 'string' },
      'threshold-m': { type: 'string' },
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
  const outputPath = path.resolve(
    repoRoot,
    values.output ?? 'data/raw/coocan-location/coocan-locations.yml',
  );
  const existingPath = path.resolve(repoRoot, values.existing ?? 'data/spots/spots.yml');
  const worksPath = path.resolve(repoRoot, values.works ?? 'data/spots/works.yml');
  const delayMs = Number.parseInt(values['delay-ms'] ?? '800', 10);
  const thresholdMeters = Number.parseInt(values['threshold-m'] ?? '120', 10);
  const today = formatTodayIso();

  // 1. 既存スポットと作品マスタを読み込む
  const existingSpotsDoc = SpotsDocumentSchema.parse(parse(await readFile(existingPath, 'utf-8')));
  const worksDoc = WorksDocumentSchema.parse(parse(await readFile(worksPath, 'utf-8')));
  const workMasterById = new Map<string, WorkMaster>(
    worksDoc.作品一覧.map((work) => [work.作品ID, work]),
  );

  // coocan-location 自身由来の既存スポットは再実行時の冪等性を保つため重複基準から除外する
  const baselineExisting: ExistingSpotRef[] = existingSpotsDoc.スポット一覧
    .filter((spot) => spot.出典一覧.some((src) => src.ソースID !== 'coocan-location'))
    .map((spot) => ({
      id: spot.スポットID,
      name: spot.名称,
      aliases: spot.別名一覧,
      lat: spot.座標.緯度,
      lng: spot.座標.経度,
    }));

  const acceptedRefs: ExistingSpotRef[] = [...baselineExisting];
  const acceptedSpots: CoocanSpotEntry[] = [];
  const usedWorks: WorkMaster[] = [];
  const geocodeCache = new Map<string, { readonly lat: number; readonly lng: number } | null>();

  let totalParsed = 0;
  let skippedDuplicate = 0;
  let skippedGeocodeFail = 0;
  let explicitCoordCount = 0;
  let geocodedCoordCount = 0;

  for (const target of COOCAN_WORK_TARGETS) {
    const workMaster = workMasterById.get(target.workId);
    if (!workMaster) {
      console.warn(`警告: 作品マスタに存在しない作品IDをスキップしました: ${target.workId}`);
      continue;
    }
    usedWorks.push(workMaster);

    const pageUrl = `${COOCAN_BASE_URL}${target.pageFile}`;
    let html: string;
    try {
      html = await fetchHtmlText(pageUrl);
    } catch (error: unknown) {
      console.warn(
        `警告: ${workMaster.タイトル} (${pageUrl}) の取得に失敗: ${error instanceof Error ? error.message : String(error)}`,
      );
      continue;
    }

    const parsedEntries = parseCoocanWorkHtml(html);
    totalParsed += parsedEntries.length;
    let workAdded = 0;

    for (const entry of parsedEntries) {
      let lat = entry.lat;
      let lng = entry.lng;
      let coordSource: 'site-explicit' | 'gsi-geocoded' = 'site-explicit';

      if (lat === null || lng === null) {
        if (!entry.address) {
          skippedGeocodeFail += 1;
          continue;
        }
        const geo = await geocodeWithGsi(entry.address, entry.prefecture, geocodeCache);
        await sleep(120);
        if (!geo) {
          skippedGeocodeFail += 1;
          continue;
        }
        lat = geo.lat;
        lng = geo.lng;
        coordSource = 'gsi-geocoded';
      }

      // 既存スポットおよび既に採用済みのスポットと重複チェック
      const duplicate = findDuplicateSpot(
        { spotName: entry.spotName, lat, lng },
        acceptedRefs,
        thresholdMeters,
      );
      if (duplicate) {
        skippedDuplicate += 1;
        continue;
      }

      if (coordSource === 'site-explicit') {
        explicitCoordCount += 1;
      } else {
        geocodedCoordCount += 1;
      }

      const spotEntry: CoocanSpotEntry = {
        名称: entry.spotName,
        別名一覧: [],
        所在地: {
          都道府県: entry.prefecture,
          市区町村: entry.city,
          住所: entry.address,
        },
        座標: {
          緯度: lat,
          経度: lng,
        },
        座標ソース: coordSource,
        説明: entry.scene,
        作品ID: target.workId,
        参照URL: pageUrl,
        取得日: today,
      };

      acceptedSpots.push(spotEntry);
      acceptedRefs.push({
        id: `coocan-${acceptedSpots.length}`,
        name: entry.spotName,
        aliases: [],
        lat,
        lng,
      });
      workAdded += 1;
    }

    console.log(
      `  ${workMaster.タイトル}: 解析 ${parsedEntries.length}件 -> 新規採用 ${workAdded}件`,
    );
    await sleep(delayMs);
  }

  const outputDoc: CoocanLocationFile = CoocanLocationFileSchema.parse({
    ソースID: 'coocan-location',
    ソース名: 'ドラマロケ地案内（location.la.coocan.jp）26作品網羅抽出',
    更新日: today,
    概要: 'ドラマロケ地案内（location.la.coocan.jp）26作品から自動抽出し、国土地理院APIジオコーディングおよび既存スポット重複排除（距離120m・名称一致）を通過した未収録スポット原本データ。',
    作品一覧: usedWorks,
    スポット一覧: acceptedSpots,
  });

  if (!values['dry-run']) {
    await mkdir(path.dirname(outputPath), { recursive: true });
    const yamlText = stringify(outputDoc, {
      lineWidth: 0,
      defaultStringType: 'PLAIN',
      defaultKeyType: 'PLAIN',
    });
    await writeFile(outputPath, yamlText, 'utf-8');
  }

  console.log(
    values['dry-run']
      ? '\n=== ドラマロケ地案内 抽出サマリー（DRY-RUN） ==='
      : '\n=== ドラマロケ地案内 抽出サマリー ===',
  );
  console.log(`対象作品数: ${usedWorks.length}作品`);
  console.log(`解析総行数: ${totalParsed}件`);
  console.log(`重複除外数: ${skippedDuplicate}件`);
  console.log(`ジオコーディング不可スキップ: ${skippedGeocodeFail}件`);
  console.log(
    `純粋未収録・新規採用数: ${acceptedSpots.length}件（サイト明記座標: ${explicitCoordCount}件 / 国土地理院補完: ${geocodedCoordCount}件）`,
  );
  if (!values['dry-run']) {
    console.log(`出力完了: ${path.relative(repoRoot, outputPath)}`);
  }
}

main().catch((error: unknown) => {
  console.error(
    `ドラマロケ地案内取得スクリプトでエラーが発生しました: ${error instanceof Error ? error.message : String(error)}`,
  );
  process.exitCode = 1;
});
