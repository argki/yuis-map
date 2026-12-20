import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import {
  BUSINESS_STATUSES,
  type BusinessStatus,
  type DecadeBucket,
  getBusinessStatusLabel,
  SPOT_CATEGORIES,
  type SpotCategory,
  type SpotsDocument,
  SpotsDocumentSchema,
  type WorksDocument,
  WorksDocumentSchema,
} from '../src/shared/schema/spot-schema.js';
import type {
  CompiledSpot,
  CompiledSpotIndex,
  CompiledWorkFacet,
} from '../src/shared/types/spot-index.js';
import { normalizeForSearch } from '../src/shared/utils/search-normalize.js';

function printHelp(): void {
  console.log(`使い方:
  npm run data:build -- [オプション]

説明:
  data/spots/works.yml と data/spots/spots.yml を Zod 検証したうえで読み込み、
  クライアント側での YAML パースを不要にする最適化済み検索インデックス JSON
  （public/generated/spots-index.json）を生成します。

オプション:
  --spots <path>   入力スポット YAML（デフォルト: data/spots/spots.yml）
  --works <path>   入力作品マスタ YAML（デフォルト: data/spots/works.yml）
  --output <path>  出力 JSON パス（デフォルト: public/generated/spots-index.json）
  --help, -h       このヘルプを表示する`);
}

/**
 * 検証済みの WorksDocument と SpotsDocument からクライアント向け事前コンパイルインデックスを構築する純粋関数。
 * 単体テストから直接検証できるように切り出している。
 */
export function compileSpotIndex(
  worksDoc: WorksDocument,
  spotsDoc: SpotsDocument,
  generatedAt = new Date().toISOString(),
): CompiledSpotIndex {
  const workById = new Map(worksDoc.作品一覧.map((work) => [work.作品ID, work]));
  const workSpotCount = new Map<string, number>();

  const statusCounts = Object.fromEntries(BUSINESS_STATUSES.map((status) => [status, 0])) as Record<
    BusinessStatus,
    number
  >;

  const categoryCounts = Object.fromEntries(
    SPOT_CATEGORIES.map((category) => [category, 0]),
  ) as Record<SpotCategory, number>;

  let minYear = Number.POSITIVE_INFINITY;
  let maxYear = Number.NEGATIVE_INFINITY;

  const compiledSpots: CompiledSpot[] = spotsDoc.スポット一覧.map((spot) => {
    statusCounts[spot.営業状態.ステータス] += 1;
    categoryCounts[spot.カテゴリ] += 1;

    const workIdSet = new Set<string>();
    const yearSet = new Set<number>();
    const decadeSet = new Set<DecadeBucket>();
    const nearestStation = spot.最寄り駅
      ? {
          name: spot.最寄り駅.駅名,
          line: spot.最寄り駅.路線名,
          distanceMeters: spot.最寄り駅.距離メートル,
          walkMinutes: spot.最寄り駅.徒歩分数,
        }
      : null;

    const searchTokens: string[] = [
      spot.名称,
      ...spot.別名一覧,
      spot.所在地.都道府県 ?? '',
      spot.所在地.市区町村 ?? '',
      spot.所在地.住所 ?? '',
      nearestStation ? nearestStation.name : '',
      nearestStation
        ? nearestStation.name.endsWith('駅')
          ? nearestStation.name
          : `${nearestStation.name}駅`
        : '',
      nearestStation ? nearestStation.line : '',
      spot.営業状態.ステータス,
      getBusinessStatusLabel(spot.営業状態.ステータス),
      spot.営業状態.補足メモ ?? '',
      spot.営業時間?.表示テキスト ?? '',
      spot.カテゴリ,
      spot.説明,
      ...(spot.飲食メモ?.メニュー一覧.flatMap((menu) => [menu.メニュー名, menu.補足 ?? '']) ?? []),
      ...(spot.飲食メモ?.エピソード一覧 ?? []),
      ...spot.検索タグ,
    ];

    const appearances = spot.登場作品一覧.map((app) => {
      if (app.作品ID) {
        workIdSet.add(app.作品ID);
      }
      if (app.時期年 !== null) {
        yearSet.add(app.時期年);
        minYear = Math.min(minYear, app.時期年);
        maxYear = Math.max(maxYear, app.時期年);
      }
      if (app.年代区分 !== null) {
        decadeSet.add(app.年代区分);
      }

      searchTokens.push(app.作品タイトル, app.作品種別, app.シーン概要 ?? '', app.時期ラベル ?? '');
      // 作品マスタの別名（例: 「逃げ恥」「けもなれ」）もスポット側検索文字列へ焼き込む
      const linkedWork = app.作品ID ? workById.get(app.作品ID) : undefined;
      if (linkedWork) {
        searchTokens.push(...linkedWork.別名一覧);
      }

      return {
        workId: app.作品ID,
        workTitle: app.作品タイトル,
        workCategory: app.作品種別,
        year: app.時期年,
        periodLabel: app.時期ラベル,
        decade: app.年代区分,
        scene: app.シーン概要,
      };
    });

    for (const workId of workIdSet) {
      workSpotCount.set(workId, (workSpotCount.get(workId) ?? 0) + 1);
    }

    return {
      id: spot.スポットID,
      name: spot.名称,
      aliases: [...spot.別名一覧],
      prefecture: spot.所在地.都道府県,
      city: spot.所在地.市区町村,
      address: spot.所在地.住所,
      lat: spot.座標.緯度,
      lng: spot.座標.経度,
      nearestStation,
      status: spot.営業状態.ステータス,
      statusMemo: spot.営業状態.補足メモ,
      statusCheckedAt: spot.営業状態.最終確認日,
      openingHours: spot.営業時間
        ? {
            osm: spot.営業時間.OSM形式,
            displayText: spot.営業時間.表示テキスト,
          }
        : null,
      yuiAppeared: spot.本人登場,
      category: spot.カテゴリ,
      description: spot.説明,
      gourmetMemo:
        spot.飲食メモ &&
        (spot.飲食メモ.メニュー一覧.length > 0 || spot.飲食メモ.エピソード一覧.length > 0)
          ? {
              menus: spot.飲食メモ.メニュー一覧.map((menu) => ({
                name: menu.メニュー名,
                note: menu.補足,
              })),
              episodes: [...spot.飲食メモ.エピソード一覧],
            }
          : null,
      appearances,
      workIds: Array.from(workIdSet),
      years: Array.from(yearSet).sort((a, b) => b - a),
      decades: Array.from(decadeSet),
      tags: [...spot.検索タグ],
      sources: spot.出典一覧.map((source) => ({
        sourceId: source.ソースID,
        sourceName: source.ソース名,
        referenceUrl: source.参照URL,
        fetchedDate: source.取得日,
      })),
      searchText: normalizeForSearch(searchTokens.filter((s) => s.length > 0).join(' ')),
    };
  });

  const compiledWorks: CompiledWorkFacet[] = worksDoc.作品一覧.map((work) => {
    minYear = Math.min(minYear, work.時期.開始年);
    maxYear = Math.max(maxYear, work.時期.開始年);
    return {
      id: work.作品ID,
      title: work.タイトル,
      aliases: [...work.別名一覧],
      category: work.作品種別,
      startYear: work.時期.開始年,
      startMonth: work.時期.開始月,
      periodLabel: work.時期.時期表示ラベル,
      decade: work.時期.年代区分,
      spotCount: workSpotCount.get(work.作品ID) ?? 0,
      searchText: normalizeForSearch(
        [work.タイトル, ...work.別名一覧, work.時期.時期表示ラベル].join(' '),
      ),
    };
  });

  const fallbackYear = new Date().getFullYear();

  return {
    generatedAt,
    totalSpots: compiledSpots.length,
    totalWorks: compiledWorks.length,
    minYear: Number.isFinite(minYear) ? minYear : fallbackYear,
    maxYear: Number.isFinite(maxYear) ? maxYear : fallbackYear,
    statusCounts,
    categoryCounts,
    works: compiledWorks,
    spots: compiledSpots,
  };
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      spots: { type: 'string' },
      works: { type: 'string' },
      output: { type: 'string' },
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
  const worksPath = path.resolve(repoRoot, values.works ?? 'data/spots/works.yml');
  const outputPath = path.resolve(repoRoot, values.output ?? 'public/generated/spots-index.json');

  const [worksRaw, spotsRaw] = await Promise.all([
    readFile(worksPath, 'utf-8'),
    readFile(spotsPath, 'utf-8'),
  ]);

  const worksDoc = WorksDocumentSchema.parse(parse(worksRaw));
  const spotsDoc = SpotsDocumentSchema.parse(parse(spotsRaw));
  const compiled = compileSpotIndex(worksDoc, spotsDoc);

  await mkdir(path.dirname(outputPath), { recursive: true });
  const jsonText = JSON.stringify(compiled);
  await writeFile(outputPath, jsonText, 'utf-8');

  const sizeKb = (Buffer.byteLength(jsonText, 'utf-8') / 1024).toFixed(1);
  console.log(
    `ビルド用インデックスを生成しました: ${path.relative(repoRoot, outputPath)} (${compiled.totalSpots}スポット / ${compiled.totalWorks}作品 / ${sizeKb} KB)`,
  );
}

// テストからの import 時に CLI が自動実行されないようにエントリーポイント判定を行う
const isDirectExecution =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectExecution) {
  main().catch((error: unknown) => {
    console.error(`エラー: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
