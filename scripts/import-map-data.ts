import { access, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import {
  type OverridesDocument,
  OverridesDocumentSchema,
  type WorkMaster,
} from '../src/shared/schema/spot-schema.js';
import { coocanLocationImportAdapter } from './adapters/coocan-location/importer.js';
import { curatedMediaImportAdapter } from './adapters/curated-media/importer.js';
import type { ImportedRawFeature, MapImportAdapter } from './adapters/import-types.js';
import { locaAshImportAdapter } from './adapters/loca-ash/importer.js';
import { buildNormalizedDocuments } from './lib/spot-transform.js';

/**
 * 利用可能なデータソース別インポートアダプタのレジストリ。
 * 将来別サイト・別フォーマットを追加する際はここへ登録するだけで本体を再利用できる。
 * 配列順が --source all 実行時の決定論的な取り込み順になる。
 */
const IMPORT_ADAPTER_LIST: readonly MapImportAdapter[] = [
  locaAshImportAdapter,
  curatedMediaImportAdapter,
  coocanLocationImportAdapter,
];

const IMPORT_ADAPTERS: Readonly<Record<string, MapImportAdapter>> = Object.fromEntries(
  IMPORT_ADAPTER_LIST.map((adapter) => [adapter.sourceId, adapter]),
);

function printHelp(): void {
  const sourceList = ['all', ...Object.keys(IMPORT_ADAPTERS)].join(', ');
  console.log(`使い方:
  npm run data:import -- [オプション]

説明:
  保管済みの原本データ（全国ロケ地ガイドの GeoJSON/KML/KMZ および
  雑誌・テレビ番組・未収録映画・CM/MV 等の curated-media YAML）を読み込み、
  検索・フィルタに最適化された構造化 YAML（data/spots/spots.yml, data/spots/works.yml）へ統合変換します。
  手動補完した data/overrides/spot-overrides.yml は非破壊で優先マージされます。

オプション:
  --source <id>        インポートアダプタ種別（デフォルト: all / 利用可能: ${sourceList}）
  --input <path>       単一ソース指定時の原本ファイルまたはディレクトリ（デフォルト: data/raw/<source-id>）
  --index <path>       原本管理台帳 YAML（デフォルト: data/raw/index.yml）
  --output <path>      出力先スポット YAML（デフォルト: data/spots/spots.yml）
  --works <path>       出力先作品マスタ YAML（デフォルト: data/spots/works.yml）
  --overrides <path>   手動補完オーバーライド YAML（デフォルト: data/overrides/spot-overrides.yml）
  --dry-run            ファイルを書き込まず変換統計と警告のみ表示する
  --help, -h           このヘルプを表示する

実行例:
  npm run data:import -- --dry-run
  npm run data:import
  npm run data:import -- --source curated-media --dry-run
  npm run data:import -- --source loca-ash --input data/raw/loca-ash/d201610_nigehaji.geojson --dry-run`);
}

async function pathExists(targetPath: string): Promise<boolean> {
  try {
    await access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * 手動オーバーライド YAML を読み込む。ファイルが存在しない場合は空オーバーライドとして扱う。
 */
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

async function writeFormattedYaml(filePath: string, data: unknown): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const yamlText = stringify(data, {
    lineWidth: 0,
    defaultStringType: 'PLAIN',
    defaultKeyType: 'PLAIN',
  });
  await writeFile(filePath, yamlText, 'utf-8');
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      source: { type: 'string' },
      input: { type: 'string' },
      index: { type: 'string' },
      output: { type: 'string' },
      works: { type: 'string' },
      overrides: { type: 'string' },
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
  const rawIndexPath = path.resolve(repoRoot, values.index ?? 'data/raw/index.yml');
  const outputPath = path.resolve(repoRoot, values.output ?? 'data/spots/spots.yml');
  const worksPath = path.resolve(repoRoot, values.works ?? 'data/spots/works.yml');
  const overridesPath = path.resolve(
    repoRoot,
    values.overrides ?? 'data/overrides/spot-overrides.yml',
  );

  // --input のみ指定された場合は従来互換のため loca-ash 単一ソースとして解釈する
  const requestedSource = values.source ?? (values.input ? 'loca-ash' : 'all');

  if (requestedSource === 'all' && values.input) {
    throw new Error(
      '--source all 指定時は --input を併用できません。個別 --source を指定してください。',
    );
  }

  const targetAdapters: MapImportAdapter[] = [];
  if (requestedSource === 'all') {
    for (const adapter of IMPORT_ADAPTER_LIST) {
      const defaultPath = path.resolve(repoRoot, adapter.defaultInputSubPath);
      if (await pathExists(defaultPath)) {
        targetAdapters.push(adapter);
      }
    }
    if (targetAdapters.length === 0) {
      throw new Error('取り込み可能な原本データディレクトリが1件も見つかりませんでした。');
    }
  } else {
    const adapter = IMPORT_ADAPTERS[requestedSource];
    if (!adapter) {
      throw new Error(
        `未対応の --source が指定されました: ${requestedSource}（利用可能: all, ${Object.keys(IMPORT_ADAPTERS).join(', ')}）`,
      );
    }
    targetAdapters.push(adapter);
  }

  const allWorks: WorkMaster[] = [];
  const allFeatures: ImportedRawFeature[] = [];
  const allWarnings: string[] = [];
  let totalFilesProcessed = 0;
  const loadedSourceSummaries: string[] = [];

  for (const adapter of targetAdapters) {
    const inputPath = path.resolve(
      repoRoot,
      requestedSource === 'all'
        ? adapter.defaultInputSubPath
        : (values.input ?? adapter.defaultInputSubPath),
    );
    const loaded = await adapter.load({ inputPath, rawIndexPath, repoRoot });
    totalFilesProcessed += loaded.sourceFilesProcessed;
    allWorks.push(...loaded.works);
    allFeatures.push(...loaded.features);
    allWarnings.push(...loaded.warnings);
    loadedSourceSummaries.push(
      `${loaded.sourceId} (${loaded.sourceFilesProcessed}ファイル / ${loaded.features.length}地点 / ${loaded.works.length}作品)`,
    );
  }

  const overrides = await loadOverrides(overridesPath);
  const { worksDoc, spotsDoc, mergedDuplicateCount } = buildNormalizedDocuments({
    rawWorks: allWorks,
    rawFeatures: allFeatures,
    overrides,
  });

  // 変換統計を集計して可視化する
  const statusCounts = new Map<string, number>();
  const categoryCounts = new Map<string, number>();
  const workCategoryCounts = new Map<string, number>();
  let multiWorkSpotCount = 0;

  for (const work of worksDoc.作品一覧) {
    workCategoryCounts.set(work.作品種別, (workCategoryCounts.get(work.作品種別) ?? 0) + 1);
  }

  for (const spot of spotsDoc.スポット一覧) {
    statusCounts.set(
      spot.営業状態.ステータス,
      (statusCounts.get(spot.営業状態.ステータス) ?? 0) + 1,
    );
    categoryCounts.set(spot.カテゴリ, (categoryCounts.get(spot.カテゴリ) ?? 0) + 1);
    if (spot.登場作品一覧.length > 1) {
      multiWorkSpotCount += 1;
    }
  }

  if (!values['dry-run']) {
    await writeFormattedYaml(worksPath, worksDoc);
    await writeFormattedYaml(outputPath, spotsDoc);
  }

  console.log(
    values['dry-run']
      ? '=== マップデータ変換サマリー（DRY-RUN） ==='
      : '=== マップデータ変換サマリー ===',
  );
  console.log(`取り込みソース: ${loadedSourceSummaries.join(' + ')}`);
  console.log(`処理ファイル数: ${totalFilesProcessed}件`);
  console.log(`入力延べ地点数: ${allFeatures.length}件`);
  console.log(`同一スポット統合数: ${mergedDuplicateCount}件`);
  console.log(
    `正規化後スポット数: ${spotsDoc.スポット一覧.length}件（うち複数作品登場: ${multiWorkSpotCount}件）`,
  );
  console.log(`作品マスタ件数: ${worksDoc.作品一覧.length}件`);
  console.log(
    `適用オーバーライド: スポット ${overrides.スポット上書き一覧.length}件 / 作品 ${overrides.作品上書き一覧.length}件`,
  );

  console.log('\n作品・媒体種別内訳:');
  for (const [workCategory, count] of Array.from(workCategoryCounts.entries()).sort(
    (a, b) => b[1] - a[1],
  )) {
    console.log(`  - ${workCategory}: ${count}作品`);
  }

  console.log('\n営業状態別内訳:');
  for (const [status, count] of Array.from(statusCounts.entries()).sort((a, b) => b[1] - a[1])) {
    console.log(`  - ${status}: ${count}件`);
  }

  console.log('\nカテゴリ別内訳:');
  for (const [category, count] of Array.from(categoryCounts.entries()).sort(
    (a, b) => b[1] - a[1],
  )) {
    console.log(`  - ${category}: ${count}件`);
  }

  if (allWarnings.length > 0) {
    console.warn(`\n警告 (${allWarnings.length}件):`);
    for (const warning of allWarnings) {
      console.warn(`  - ${warning}`);
    }
  }

  if (!values['dry-run']) {
    console.log('\n出力完了:');
    console.log(`  - ${path.relative(repoRoot, worksPath)}`);
    console.log(`  - ${path.relative(repoRoot, outputPath)}`);
  }
}

main().catch((error: unknown) => {
  console.error(`エラー: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
