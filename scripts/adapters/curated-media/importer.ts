import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { parse } from 'yaml';
import type { WorkMaster } from '../../../src/shared/schema/spot-schema.js';
import { toRepoRelativePosixPath } from '../../lib/raw-index.js';
import type {
  ImportAdapterContext,
  ImportAdapterResult,
  ImportedRawFeature,
  MapImportAdapter,
} from '../import-types.js';
import { CuratedMediaFileSchema } from './schema.js';

const SOURCE_ID = 'curated-media';
const SUPPORTED_EXTENSIONS = new Set(['.yml', '.yaml']);

/**
 * 指定パス（単独 YAML ファイルまたはディレクトリ）からキュレーション原本 YAML を
 * 決定論的ソート順で収集する。
 */
async function collectYamlFiles(targetPath: string): Promise<string[]> {
  const info = await stat(targetPath);
  if (info.isFile()) {
    const ext = path.extname(targetPath).toLowerCase();
    if (!SUPPORTED_EXTENSIONS.has(ext)) {
      throw new Error(`未対応のファイル形式です (${ext}): ${targetPath}`);
    }
    return [targetPath];
  }

  const entries = await readdir(targetPath, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) {
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (SUPPORTED_EXTENSIONS.has(ext)) {
      files.push(path.join(targetPath, entry.name));
    }
  }
  return files.sort((a, b) => a.localeCompare(b, 'en'));
}

/**
 * 雑誌・テレビ番組・未収録映画/ドラマ・CM・MV・公式イベントなどの
 * キュレーション済み原本 YAML（data/raw/curated-media/*.yml）を取り込むアダプタ。
 */
export const curatedMediaImportAdapter: MapImportAdapter = {
  sourceId: SOURCE_ID,
  defaultInputSubPath: 'data/raw/curated-media',

  async load(context: ImportAdapterContext): Promise<ImportAdapterResult> {
    const inputFiles = await collectYamlFiles(context.inputPath);
    if (inputFiles.length === 0) {
      throw new Error(
        `取り込み対象のキュレーション YAML（.yml / .yaml）が見つかりません: ${context.inputPath}`,
      );
    }

    const works: WorkMaster[] = [];
    const features: ImportedRawFeature[] = [];
    const warnings: string[] = [];

    for (const filePath of inputFiles) {
      const relativePath = toRepoRelativePosixPath(context.repoRoot, filePath);
      const rawText = await readFile(filePath, 'utf-8');
      const parsedYaml: unknown = parse(rawText);
      const doc = CuratedMediaFileSchema.parse(parsedYaml);

      const workById = new Map<string, WorkMaster>();
      for (const work of doc.作品一覧) {
        if (workById.has(work.作品ID)) {
          warnings.push(`${relativePath}: 作品ID "${work.作品ID}" が重複しています。`);
        }
        workById.set(work.作品ID, work);
        works.push(work);
      }

      for (const spot of doc.スポット一覧) {
        const linkedWork = workById.get(spot.作品ID);
        if (!linkedWork) {
          throw new Error(
            `${relativePath}: スポット「${spot.名称}」が同一ファイル内に存在しない 作品ID "${spot.作品ID}" を参照しています。`,
          );
        }

        features.push({
          sourceId: doc.ソースID,
          sourceName: spot.出典.ソース名,
          sourceFileRelativePath: relativePath,
          referenceUrl: spot.出典.参照URL,
          fetchedDate: spot.出典.取得日,
          spotName: spot.名称,
          rawDescription: spot.説明,
          lat: spot.座標.緯度,
          lng: spot.座標.経度,
          workId: linkedWork.作品ID,
          workTitle: linkedWork.タイトル,
          workCategory: linkedWork.作品種別,
          workYear: spot.時期年 ?? linkedWork.時期.開始年,
          workPeriodLabel: spot.時期ラベル ?? linkedWork.時期.時期表示ラベル,
          aliases: spot.別名一覧,
          prefecture: spot.所在地.都道府県,
          city: spot.所在地.市区町村,
          address: spot.所在地.住所,
          explicitStatus: spot.営業状態.ステータス,
          explicitStatusMemo: spot.営業状態.補足メモ,
          explicitStatusCheckedAt: spot.営業状態.最終確認日,
          explicitOpeningHours: spot.営業時間 ?? null,
          explicitYuiAppeared: spot.本人登場,
          explicitCategory: spot.カテゴリ,
          explicitGourmetMemo: spot.飲食メモ ?? null,
          extraTags: spot.検索タグ,
          additionalSources: spot.追加出典一覧.map((extra) => ({
            ソースID: doc.ソースID,
            ソース名: extra.ソース名,
            参照URL: extra.参照URL,
            元ファイル名: relativePath,
            取得日: extra.取得日,
          })),
        });
      }
    }

    return {
      sourceId: SOURCE_ID,
      sourceFilesProcessed: inputFiles.length,
      works,
      features,
      warnings,
    };
  },
};
