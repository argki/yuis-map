import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';
import { strFromU8, unzipSync } from 'fflate';
import {
  type WorkCategory,
  WorkCategorySchema,
  type WorkMaster,
} from '../../../src/shared/schema/spot-schema.js';
import { loadRawIndex, type RawFileRecord, toRepoRelativePosixPath } from '../../lib/raw-index.js';
import { getDefaultWorkAliases, parseWorkPeriod } from '../../lib/spot-transform.js';
import { extractHttpUrls } from '../../lib/text-normalize.js';
import type {
  ImportAdapterContext,
  ImportAdapterResult,
  ImportedRawFeature,
  MapImportAdapter,
} from '../import-types.js';
import { resolveCategoryFromWorkId } from './parser.js';

const SOURCE_ID = 'loca-ash';
const SOURCE_NAME = '全国ロケ地ガイド';
const SUPPORTED_EXTENSIONS = new Set(['.geojson', '.kml', '.kmz']);

interface GeoJsonFeatureLike {
  readonly type?: unknown;
  readonly properties?: Record<string, unknown> | null;
  readonly geometry?: {
    readonly type?: unknown;
    readonly coordinates?: unknown;
  } | null;
}

interface GeoJsonCollectionLike {
  readonly type?: unknown;
  readonly metadata?: {
    readonly name?: unknown;
  } | null;
  readonly features?: readonly GeoJsonFeatureLike[];
}

/**
 * 指定パス（ファイルまたはディレクトリ）から対応形式の原本ファイルを決定論的ソート順で収集する。
 */
async function collectInputFiles(targetPath: string): Promise<string[]> {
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
 * 作品種別文字列を WorkCategory へ安全に正規化する。
 */
function normalizeWorkCategory(rawCategory: string | null, workId: string | null): WorkCategory {
  if (rawCategory) {
    const parsed = WorkCategorySchema.safeParse(rawCategory);
    if (parsed.success) {
      return parsed.data;
    }
  }
  if (workId) {
    const fallback = resolveCategoryFromWorkId(workId).label;
    const parsed = WorkCategorySchema.safeParse(fallback);
    if (parsed.success) {
      return parsed.data;
    }
  }
  return 'その他';
}

/**
 * GeoJSON ファイル（ASH 地図公式エクスポート形式）を解析して生フィーチャ配列へ変換する。
 */
function parseGeoJsonFeatures(params: {
  readonly rawText: string;
  readonly meta: ResolvedFileMetadata;
  readonly warnings: string[];
}): ImportedRawFeature[] {
  const parsed = JSON.parse(params.rawText) as GeoJsonCollectionLike;
  const featureList =
    parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)
      ? parsed.features
      : parsed.type === 'Feature'
        ? [parsed as GeoJsonFeatureLike]
        : [];

  // 台帳未登録ファイルの場合、metadata.name（例: "逃げるは恥だが役に立つ ロケ地マップ"）から作品タイトルを補完
  const metadataName =
    typeof parsed.metadata?.name === 'string'
      ? parsed.metadata.name.replace(/\s*ロケ地マップ\s*$/, '').trim()
      : null;
  const resolvedTitle = params.meta.workTitle || metadataName || params.meta.fallbackTitle;

  const features: ImportedRawFeature[] = [];
  for (let i = 0; i < featureList.length; i += 1) {
    const item = featureList[i];
    if (item?.geometry?.type !== 'Point' || !Array.isArray(item.geometry.coordinates)) {
      params.warnings.push(
        `${params.meta.fileRelativePath} [${i}]: Point 以外の geometry をスキップしました。`,
      );
      continue;
    }

    const rawLng = Number(item.geometry.coordinates[0]);
    const rawLat = Number(item.geometry.coordinates[1]);
    if (
      !Number.isFinite(rawLat) ||
      !Number.isFinite(rawLng) ||
      Math.abs(rawLat) > 90 ||
      Math.abs(rawLng) > 180
    ) {
      params.warnings.push(
        `${params.meta.fileRelativePath} [${i}]: 不正な座標 (${rawLat}, ${rawLng}) をスキップしました。`,
      );
      continue;
    }

    const props = item.properties ?? {};
    const name = typeof props.name === 'string' ? props.name.trim() : '';
    const description = typeof props.description === 'string' ? props.description.trim() : '';
    if (name.length === 0) {
      params.warnings.push(
        `${params.meta.fileRelativePath} [${i}]: 名称が空のためスキップしました。`,
      );
      continue;
    }

    features.push({
      sourceId: SOURCE_ID,
      sourceName: SOURCE_NAME,
      sourceFileRelativePath: params.meta.fileRelativePath,
      referenceUrl: params.meta.referenceUrl,
      fetchedDate: params.meta.fetchedDate,
      spotName: name,
      rawDescription: description || name,
      lat: rawLat,
      lng: rawLng,
      workId: params.meta.workId,
      workTitle: resolvedTitle,
      workCategory: params.meta.workCategory,
      workYear: params.meta.workYear,
      workPeriodLabel: params.meta.workPeriodLabel,
    });
  }

  return features;
}

/**
 * KML 文字列（単独 KML または KMZ から展開した KML）を解析し、Placemark を抽出する。
 * KML の coordinates は「経度,緯度[,高度]」順であるため厳密に反転変換する。
 */
function parseKmlFeatures(params: {
  readonly kmlText: string;
  readonly meta: ResolvedFileMetadata;
  readonly warnings: string[];
}): ImportedRawFeature[] {
  const parser = new XMLParser({
    ignoreAttributes: false,
    trimValues: true,
    parseTagValue: false,
  });
  const doc = parser.parse(params.kmlText) as Record<string, unknown>;
  const placemarks: Record<string, unknown>[] = [];

  // Document / Folder が何階層ネストしていてもすべての Placemark を再帰収集する
  const collectPlacemarks = (node: unknown): void => {
    if (Array.isArray(node)) {
      for (const child of node) {
        collectPlacemarks(child);
      }
      return;
    }
    if (typeof node !== 'object' || node === null) {
      return;
    }
    const obj = node as Record<string, unknown>;
    if (obj.Placemark !== undefined) {
      const list = Array.isArray(obj.Placemark) ? obj.Placemark : [obj.Placemark];
      for (const pm of list) {
        if (typeof pm === 'object' && pm !== null) {
          placemarks.push(pm as Record<string, unknown>);
        }
      }
    }
    for (const [key, value] of Object.entries(obj)) {
      if (key !== 'Placemark') {
        collectPlacemarks(value);
      }
    }
  };
  collectPlacemarks(doc);

  const features: ImportedRawFeature[] = [];
  for (let i = 0; i < placemarks.length; i += 1) {
    const pm = placemarks[i];
    if (!pm) {
      continue;
    }
    const name = typeof pm.name === 'string' ? pm.name.trim() : '';
    const rawDesc = typeof pm.description === 'string' ? pm.description.trim() : '';
    const point =
      typeof pm.Point === 'object' && pm.Point !== null
        ? (pm.Point as Record<string, unknown>)
        : null;
    const coordText = typeof point?.coordinates === 'string' ? point.coordinates.trim() : '';

    if (!name || !coordText) {
      params.warnings.push(
        `${params.meta.fileRelativePath} [Placemark ${i}]: 名称または Point 座標が無いためスキップしました。`,
      );
      continue;
    }

    const parts = coordText.split(',').map((part) => Number.parseFloat(part.trim()));
    const lng = parts[0];
    const lat = parts[1];
    if (
      lng === undefined ||
      lat === undefined ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      Math.abs(lat) > 90 ||
      Math.abs(lng) > 180
    ) {
      params.warnings.push(
        `${params.meta.fileRelativePath} [Placemark ${i}]: 不正な KML 座標 (${coordText}) をスキップしました。`,
      );
      continue;
    }

    // KML 説明文に参照 URL が含まれる場合は優先して出典 URL に採用する
    const extractedUrls = extractHttpUrls(rawDesc);
    const referenceUrl = extractedUrls[0] ?? params.meta.referenceUrl;

    features.push({
      sourceId: SOURCE_ID,
      sourceName: SOURCE_NAME,
      sourceFileRelativePath: params.meta.fileRelativePath,
      referenceUrl,
      fetchedDate: params.meta.fetchedDate,
      spotName: name,
      rawDescription: rawDesc || name,
      lat,
      lng,
      workId: params.meta.workId,
      workTitle: params.meta.workTitle || params.meta.fallbackTitle,
      workCategory: params.meta.workCategory,
      workYear: params.meta.workYear,
      workPeriodLabel: params.meta.workPeriodLabel,
    });
  }

  return features;
}

/**
 * KMZ（ZIP 圧縮された KML アーカイブ）から最初の .kml ファイル文字列を取り出す。
 */
function extractKmlFromKmz(buffer: Buffer, filePath: string): string {
  const entries = unzipSync(new Uint8Array(buffer));
  const kmlEntryName = Object.keys(entries)
    .sort((a, b) => a.localeCompare(b, 'en'))
    .find((entryName) => entryName.toLowerCase().endsWith('.kml'));

  if (!kmlEntryName) {
    throw new Error(`KMZ アーカイブ内に .kml ファイルが見つかりません: ${filePath}`);
  }
  const kmlBytes = entries[kmlEntryName];
  if (!kmlBytes) {
    throw new Error(`KMZ 内の KML データ読み込みに失敗しました: ${filePath}`);
  }
  return strFromU8(kmlBytes);
}

interface ResolvedFileMetadata {
  readonly fileRelativePath: string;
  readonly workId: string;
  readonly workTitle: string;
  readonly fallbackTitle: string;
  readonly workCategory: WorkCategory;
  readonly workYear: number | null;
  readonly workPeriodLabel: string | null;
  readonly referenceUrl: string | null;
  readonly fetchedDate: string;
}

function resolveFileMetadata(
  filePath: string,
  repoRoot: string,
  indexRecord: RawFileRecord | undefined,
): ResolvedFileMetadata {
  const fileRelativePath = toRepoRelativePosixPath(repoRoot, filePath);
  const fileStem = path.basename(filePath, path.extname(filePath));
  const workId = indexRecord?.作品ID ?? fileStem;
  const period = parseWorkPeriod(indexRecord?.制作年 ?? null, workId);
  const fetchedDate = indexRecord?.取得日時
    ? indexRecord.取得日時.slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  return {
    fileRelativePath,
    workId,
    workTitle: indexRecord?.作品タイトル ?? '',
    fallbackTitle: fileStem,
    workCategory: normalizeWorkCategory(indexRecord?.作品種別 ?? null, workId),
    workYear: period?.startYear ?? null,
    workPeriodLabel: period?.label ?? null,
    referenceUrl: indexRecord?.取得元ページURL ?? null,
    fetchedDate,
  };
}

/**
 * 全国ロケ地ガイド（loca.ash.jp）原本データ向けのインポートアダプタ。
 * 標準の GeoJSON に加え、手動配置された KML / KMZ ファイルも同じパイプラインで取り込める。
 */
export const locaAshImportAdapter: MapImportAdapter = {
  sourceId: SOURCE_ID,
  defaultInputSubPath: 'data/raw/loca-ash',

  async load(context: ImportAdapterContext): Promise<ImportAdapterResult> {
    const inputFiles = await collectInputFiles(context.inputPath);
    if (inputFiles.length === 0) {
      throw new Error(
        `取り込み対象の原本ファイル（.geojson / .kml / .kmz）が見つかりません: ${context.inputPath}`,
      );
    }

    const rawIndex = await loadRawIndex(context.rawIndexPath);
    const indexByRelativePath = new Map<string, RawFileRecord>();
    const indexByWorkId = new Map<string, RawFileRecord>();
    for (const record of rawIndex.保管ファイル一覧) {
      indexByRelativePath.set(record.ファイルパス, record);
      indexByWorkId.set(record.作品ID, record);
    }

    const works: WorkMaster[] = [];
    const features: ImportedRawFeature[] = [];
    const warnings: string[] = [];

    for (const filePath of inputFiles) {
      const relativePath = toRepoRelativePosixPath(context.repoRoot, filePath);
      const fileStem = path.basename(filePath, path.extname(filePath));
      const indexRecord = indexByRelativePath.get(relativePath) ?? indexByWorkId.get(fileStem);
      const meta = resolveFileMetadata(filePath, context.repoRoot, indexRecord);
      const ext = path.extname(filePath).toLowerCase();

      let fileFeatures: ImportedRawFeature[];
      if (ext === '.geojson') {
        const rawText = await readFile(filePath, 'utf-8');
        fileFeatures = parseGeoJsonFeatures({ rawText, meta, warnings });
      } else if (ext === '.kml') {
        const rawText = await readFile(filePath, 'utf-8');
        fileFeatures = parseKmlFeatures({ kmlText: rawText, meta, warnings });
      } else {
        const rawBuffer = await readFile(filePath);
        const kmlText = extractKmlFromKmz(rawBuffer, filePath);
        fileFeatures = parseKmlFeatures({ kmlText, meta, warnings });
      }

      features.push(...fileFeatures);

      // 作品マスタレコードを組み立てる
      const period = parseWorkPeriod(indexRecord?.制作年 ?? null, meta.workId);
      const resolvedWorkTitle = fileFeatures[0]?.workTitle || meta.workTitle || meta.fallbackTitle;
      if (period) {
        works.push({
          作品ID: meta.workId,
          タイトル: resolvedWorkTitle,
          別名一覧: getDefaultWorkAliases(meta.workId),
          作品種別: meta.workCategory,
          時期: {
            開始年: period.startYear,
            開始月: period.startMonth,
            終了年: null,
            時期表示ラベル: period.label,
            年代区分: period.decade,
          },
          役名: null,
          参照URL: meta.referenceUrl,
        });
      } else {
        warnings.push(
          `${meta.fileRelativePath}: 作品ID "${meta.workId}" の制作年を判定できなかったため作品マスタ登録をスキップしました。`,
        );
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
