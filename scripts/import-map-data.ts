import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parse, stringify } from 'yaml';
import {
  type OverridesDocument,
  OverridesDocumentSchema,
} from '../src/shared/schema/spot-schema.js';
import type { MapImportAdapter } from './adapters/import-types.js';
import { locaAshImportAdapter } from './adapters/loca-ash/importer.js';
import { buildNormalizedDocuments } from './lib/spot-transform.js';

/**
 * 利用可能なデータソース別インポートアダプタのレジストリ。
 * 将来別サイト・別フォーマットを追加する際はここへ登録するだけで本体を再利用できる。
 */
const IMPORT_ADAPTERS: Readonly<Record<string, MapImportAdapter>> = {
  [locaAshImportAdapter.sourceId]: locaAshImportAdapter,
};

function printHelp(): void {
  const sourceList = Object.keys(IMPORT_ADAPTERS).join(', ');
  console.log(`使い方:
  npm run data:import -- [オプション]

説明:
  保管済みの原本マップデータ（GeoJSON / KML / KMZ）を読み込み、
  検索・フィルタに最適化された構造化 YAML（data/spots/spots.yml, data/spots/works.yml）へ変換します。
  手動補完した data/overrides/spot-overrides.yml は非破壊で優先マージされます。

オプション:
  --source <id>        インポートアダプタ種別（デフォルト: loca-ash / 利用可能: ${sourceList}）
  --input <path>       原本ファイルまたはディレクトリ（デフォルト: data/raw/<source-id>）
  --index <path>       原本管理台帳 YAML（デフォルト: data/raw/index.yml）
  --output <path>      出力先スポット YAML（デフォルト: data/spots/spots.yml）
  --works <path>       出力先作品マスタ YAML（デフォルト: data/spots/works.yml）
  --overrides <path>   手動補完オーバーライド YAML（デフォルト: data/overrides/spot-overrides.yml）
  --dry-run            ファイルを書き込まず変換統計と警告のみ表示する
  --help, -h           このヘルプを表示する

実行例:
  npm run data:import -- --dry-run
  npm run data:import
  npm run data:import -- --input data/raw/loca-ash/d201610_nigehaji.geojson --dry-run`);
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

  const sourceId = values.source ?? 'loca-ash';
  const adapter = IMPORT_ADAPTERS[sourceId];
  if (!adapter) {
    throw new Error(
      `未対応の --source が指定されました: ${sourceId}（利用可能: ${Object.keys(IMPORT_ADAPTERS).join(', ')}）`,
    );
  }

  const repoRoot = process.cwd();
  const inputPath = path.resolve(repoRoot, values.input ?? adapter.defaultInputSubPath);
  const rawIndexPath = path.resolve(repoRoot, values.index ?? 'data/raw/index.yml');
  const outputPath = path.resolve(repoRoot, values.output ?? 'data/spots/spots.yml');
  const worksPath = path.resolve(repoRoot, values.works ?? 'data/spots/works.yml');
  const overridesPath = path.resolve(
    repoRoot,
    values.overrides ?? 'data/overrides/spot-overrides.yml',
  );

  const loaded = await adapter.load({ inputPath, rawIndexPath, repoRoot });
  const overrides = await loadOverrides(overridesPath);
  const { worksDoc, spotsDoc, mergedDuplicateCount } = buildNormalizedDocuments({
    rawWorks: loaded.works,
    rawFeatures: loaded.features,
    overrides,
  });

  // 変換統計を集計して可視化する
  const statusCounts = new Map<string, number>();
  const categoryCounts = new Map<string, number>();
  let multiWorkSpotCount = 0;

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
  console.log(`ソースID: ${loaded.sourceId}`);
  console.log(`処理ファイル数: ${loaded.sourceFilesProcessed}件`);
  console.log(`入力延べ地点数: ${loaded.features.length}件`);
  console.log(`同一スポット統合数: ${mergedDuplicateCount}件`);
  console.log(
    `正規化後スポット数: ${spotsDoc.スポット一覧.length}件（うち複数作品登場: ${multiWorkSpotCount}件）`,
  );
  console.log(`作品マスタ件数: ${worksDoc.作品一覧.length}件`);
  console.log(
    `適用オーバーライド: スポット ${overrides.スポット上書き一覧.length}件 / 作品 ${overrides.作品上書き一覧.length}件`,
  );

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

  if (loaded.warnings.length > 0) {
    console.warn(`\n警告 (${loaded.warnings.length}件):`);
    for (const warning of loaded.warnings) {
      console.warn(`  - ${warning}`);
    }
  }

  if (!values['dry-run']) {
    console.log(`\n出力完了:`);
    console.log(`  - ${path.relative(repoRoot, worksPath)}`);
    console.log(`  - ${path.relative(repoRoot, outputPath)}`);
  }
}

main().catch((error: unknown) => {
  console.error(`エラー: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
