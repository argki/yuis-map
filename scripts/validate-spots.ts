import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';
import {
  OverridesDocumentSchema,
  SpotsDocumentSchema,
  WorksDocumentSchema,
} from '../src/shared/schema/spot-schema.js';
import { calculateDistanceMeters } from './lib/text-normalize.js';

const NEARBY_WARNING_THRESHOLD_METERS = 20;

function printHelp(): void {
  console.log(`使い方:
  npm run data:validate -- [オプション]

説明:
  data/spots/works.yml、data/spots/spots.yml、data/overrides/spot-overrides.yml の
  Zod スキーマ整合性、ID 一意性、作品ID 参照整合性、座標範囲、近接重複候補を検証します。

オプション:
  --spots <path>        検証対象スポット YAML（デフォルト: data/spots/spots.yml）
  --works <path>        検証対象作品マスタ YAML（デフォルト: data/spots/works.yml）
  --overrides <path>    検証対象オーバーライド YAML（デフォルト: data/overrides/spot-overrides.yml）
  --strict-warnings     警告が1件以上ある場合も終了コード 1 を返す
  --help, -h            このヘルプを表示する`);
}

async function readYamlFile(filePath: string): Promise<unknown> {
  const rawText = await readFile(filePath, 'utf-8');
  return parse(rawText);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      spots: { type: 'string' },
      works: { type: 'string' },
      overrides: { type: 'string' },
      'strict-warnings': { type: 'boolean', default: false },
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
  const overridesPath = path.resolve(
    repoRoot,
    values.overrides ?? 'data/overrides/spot-overrides.yml',
  );

  const errors: string[] = [];
  const warnings: string[] = [];

  // 1. Zod スキーマ検証
  const worksDoc = WorksDocumentSchema.parse(await readYamlFile(worksPath));
  const spotsDoc = SpotsDocumentSchema.parse(await readYamlFile(spotsPath));

  let overridesCount = 0;
  try {
    const overridesDoc = OverridesDocumentSchema.parse(await readYamlFile(overridesPath));
    overridesCount = overridesDoc.スポット上書き一覧.length + overridesDoc.作品上書き一覧.length;
  } catch (error: unknown) {
    if (!(error instanceof Error && 'code' in error && error.code === 'ENOENT')) {
      throw error;
    }
  }

  // 2. 作品IDの一意性チェック
  const workIds = new Set<string>();
  for (const work of worksDoc.作品一覧) {
    if (workIds.has(work.作品ID)) {
      errors.push(`作品IDが重複しています: ${work.作品ID}`);
    }
    workIds.add(work.作品ID);
  }

  // 3. スポットID一意性・作品ID参照整合性・日本国内座標範囲チェック
  const spotIds = new Set<string>();
  for (const spot of spotsDoc.スポット一覧) {
    if (spotIds.has(spot.スポットID)) {
      errors.push(`スポットIDが重複しています: ${spot.スポットID}`);
    }
    spotIds.add(spot.スポットID);

    // 日本国内の一般的な緯度経度範囲外は海外ロケ地または座標誤りの可能性があるため警告
    const { 緯度: lat, 経度: lng } = spot.座標;
    if (lat < 20 || lat > 46 || lng < 122 || lng > 154) {
      warnings.push(
        `日本国外の座標を検出しました: ${spot.スポットID} (${spot.名称}) [${lat}, ${lng}]`,
      );
    }

    for (const app of spot.登場作品一覧) {
      if (app.作品ID && !workIds.has(app.作品ID)) {
        errors.push(
          `スポット ${spot.スポットID} (${spot.名称}) が未登録の作品ID "${app.作品ID}" を参照しています`,
        );
      }
    }
  }

  // 4. 近接座標（20m以内）の潜在重複スポット確認（同ビル内別店舗は正常ケースのため情報警告扱い）
  let nearbyPairCount = 0;
  const spots = spotsDoc.スポット一覧;
  for (let i = 0; i < spots.length; i += 1) {
    const a = spots[i];
    if (!a) {
      continue;
    }
    for (let j = i + 1; j < spots.length; j += 1) {
      const b = spots[j];
      if (!b) {
        continue;
      }
      // 粗フィルタ（緯度差が約 0.0003 度≒33m 超なら詳細計算をスキップ）
      if (Math.abs(a.座標.緯度 - b.座標.緯度) > 0.0003) {
        continue;
      }
      const dist = calculateDistanceMeters(a.座標.緯度, a.座標.経度, b.座標.緯度, b.座標.経度);
      if (dist <= NEARBY_WARNING_THRESHOLD_METERS) {
        nearbyPairCount += 1;
        warnings.push(
          `近接スポット (${dist.toFixed(1)}m): ${a.スポットID}「${a.名称}」 / ${b.スポットID}「${b.名称}」`,
        );
      }
    }
  }

  console.log('=== スポット YAML 検証結果 ===');
  console.log(`作品マスタ: ${worksDoc.作品一覧.length}件`);
  console.log(`スポット一覧: ${spotsDoc.スポット一覧.length}件`);
  console.log(`オーバーライド定義: ${overridesCount}件`);
  console.log(`近接ペア候補（${NEARBY_WARNING_THRESHOLD_METERS}m以内）: ${nearbyPairCount}組`);
  console.log(`エラー: ${errors.length}件 / 警告: ${warnings.length}件`);

  if (warnings.length > 0) {
    console.warn('\n警告（上位10件まで表示）:');
    for (const warning of warnings.slice(0, 10)) {
      console.warn(`  - ${warning}`);
    }
    if (warnings.length > 10) {
      console.warn(`  ... 他 ${warnings.length - 10}件`);
    }
  }

  if (errors.length > 0) {
    console.error('\nエラー一覧:');
    for (const error of errors) {
      console.error(`  - ${error}`);
    }
    process.exitCode = 1;
    return;
  }

  if (values['strict-warnings'] && warnings.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(`検証エラー: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
