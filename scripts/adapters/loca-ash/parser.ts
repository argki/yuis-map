import type { ExportFormat } from '../types.js';

/**
 * loca.ash.jp の出演作品一覧ページ（例: https://loca.ash.jp/cast/argkyuix.htm）の
 * 1行分から抽出された未加工のリンク情報。
 */
export interface RawCastWorkLink {
  readonly href: string;
  readonly title: string;
  readonly yearText: string | null;
}

/**
 * 正規化済みの作品メタデータとロケ地マップ URL。
 */
export interface LocaAshWorkEntry {
  readonly workId: string;
  readonly title: string;
  readonly year: string | null;
  readonly categoryPrefix: string;
  readonly categoryLabel: string;
  readonly workPageUrl: string;
  readonly locaMapUrl: string;
}

/**
 * loca.ash.jp の作品ID先頭1文字と作品種別の対応表。
 * 実ページ調査（argkyuix.htm）で確認したプレフィックス規約に基づく。
 */
const CATEGORY_LABEL_MAP: Readonly<Record<string, string>> = {
  d: 'ドラマ',
  e: 'スペシャルドラマ',
  m: '映画',
  t: '大河ドラマ',
  s: '特撮・アニメ',
};

/**
 * 作品ページ URL（例: /info/2016/d201610_nigehaji.htm）から作品IDとプレフィックスを抽出する。
 * 対象外リンク（索引・トップ等）の場合は null を返す。
 */
export function extractWorkIdFromHref(
  href: string,
  baseUrl: string,
): {
  readonly workId: string;
  readonly workPageUrl: string;
} | null {
  let resolvedUrl: URL;
  try {
    resolvedUrl = new URL(href, baseUrl);
  } catch {
    return null;
  }

  // loca.ash.jp の個別作品ページは /info/<YYYY>/<作品ID>.htm 形式
  const match = resolvedUrl.pathname.match(/\/info\/\d{4}\/([a-zA-Z0-9_-]+)\.htm$/i);
  if (!match) {
    return null;
  }
  const workId = match[1];
  if (!workId) {
    return null;
  }
  return {
    workId,
    workPageUrl: resolvedUrl.toString(),
  };
}

/**
 * 作品ID の先頭文字から日本語の作品種別ラベルを判定する。
 */
export function resolveCategoryFromWorkId(workId: string): {
  readonly prefix: string;
  readonly label: string;
} {
  const prefix = workId.slice(0, 1).toLowerCase();
  const label = CATEGORY_LABEL_MAP[prefix] ?? 'その他';
  return { prefix, label };
}

/**
 * 作品IDから ASH 地図へリダイレクトされる公式ロケ地マップ URL を生成する。
 */
export function buildLocaMapUrl(workId: string): string {
  return `https://loca.ash.jp/cgi/locamap.cgi?id=${encodeURIComponent(workId)}`;
}

/**
 * 出演作品一覧ページから取得した生リンク配列を、重複排除された作品一覧へ正規化する。
 * ページ内の表示順を保ちつつ、同一作品IDの重複リンクは先出を採用する。
 */
export function normalizeCastWorks(
  rawLinks: readonly RawCastWorkLink[],
  baseUrl: string,
): LocaAshWorkEntry[] {
  const seenIds = new Set<string>();
  const works: LocaAshWorkEntry[] = [];

  for (const item of rawLinks) {
    const extracted = extractWorkIdFromHref(item.href, baseUrl);
    if (!extracted) {
      continue;
    }
    if (seenIds.has(extracted.workId)) {
      continue;
    }
    seenIds.add(extracted.workId);

    const normalizedTitle = item.title.replace(/\s+/g, ' ').trim();
    if (normalizedTitle.length === 0) {
      continue;
    }

    const normalizedYear = item.yearText ? item.yearText.replace(/\s+/g, ' ').trim() || null : null;
    const category = resolveCategoryFromWorkId(extracted.workId);

    works.push({
      workId: extracted.workId,
      title: normalizedTitle,
      year: normalizedYear,
      categoryPrefix: category.prefix,
      categoryLabel: category.label,
      workPageUrl: extracted.workPageUrl,
      locaMapUrl: buildLocaMapUrl(extracted.workId),
    });
  }

  return works;
}

export interface ExportContentValidationResult {
  readonly valid: boolean;
  readonly spotCount: number | null;
  readonly errorMessage: string | null;
}

/**
 * エクスポートされたファイル内容（GeoJSON / KML / GPX）の基本妥当性と地点数を検証する。
 * ダウンロード破損やエラー HTML ページの誤保存を保存前に確実に検知する。
 */
export function validateExportedContent(
  content: string,
  format: ExportFormat,
): ExportContentValidationResult {
  const trimmed = content.trim();
  if (trimmed.length === 0) {
    return { valid: false, spotCount: null, errorMessage: 'エクスポートされたファイルが空です。' };
  }

  if (format === 'geojson') {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (typeof parsed !== 'object' || parsed === null) {
        return {
          valid: false,
          spotCount: null,
          errorMessage: 'GeoJSON のルート要素がオブジェクトではありません。',
        };
      }
      const record = parsed as Record<string, unknown>;
      if (record.type === 'FeatureCollection' && Array.isArray(record.features)) {
        return { valid: true, spotCount: record.features.length, errorMessage: null };
      }
      if (record.type === 'Feature') {
        return { valid: true, spotCount: 1, errorMessage: null };
      }
      return {
        valid: false,
        spotCount: null,
        errorMessage: `想定外の GeoJSON type です: ${String(record.type)}`,
      };
    } catch (error: unknown) {
      return {
        valid: false,
        spotCount: null,
        errorMessage: `GeoJSON のパースに失敗しました: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  if (format === 'kml') {
    if (!/<kml[\s>]/i.test(trimmed)) {
      return {
        valid: false,
        spotCount: null,
        errorMessage: 'KML ルート要素 (<kml>) が見つかりません。',
      };
    }
    const matches = trimmed.match(/<Placemark[\s>]/gi);
    return { valid: true, spotCount: matches ? matches.length : 0, errorMessage: null };
  }

  // GPX 形式
  if (!/<gpx[\s>]/i.test(trimmed)) {
    return {
      valid: false,
      spotCount: null,
      errorMessage: 'GPX ルート要素 (<gpx>) が見つかりません。',
    };
  }
  const waypointMatches = trimmed.match(/<wpt[\s>]/gi);
  return {
    valid: true,
    spotCount: waypointMatches ? waypointMatches.length : 0,
    errorMessage: null,
  };
}
