import { createHash } from 'node:crypto';
import type { DecadeBucket } from '../../src/shared/schema/spot-schema.js';

/**
 * HTML タグ・エンティティ・連続空白を除去し、安全なプレーンテキストへクレンジングする。
 * XSS 防止および全文検索のノイズ除去を目的とする。
 */
export function stripHtmlToPlainText(input: string): string {
  const withNewlines = input.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr)>/gi, '\n');

  const withoutTags = withNewlines.replace(/<[^>]+>/g, '');

  const decoded = withoutTags
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  return decoded
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .trim();
}

/**
 * KML 等の HTML 説明文から安全な http/https URL を抽出する。
 */
export function extractHttpUrls(input: string): string[] {
  const urls = new Set<string>();
  const hrefRegex = /href=["'](https?:\/\/[^"'\s<>]+)["']/gi;
  for (const match of input.matchAll(hrefRegex)) {
    const url = match[1];
    if (url) {
      urls.add(url);
    }
  }
  const plainRegex = /https?:\/\/[^\s<>"'）)」』]+/gi;
  for (const match of input.matchAll(plainRegex)) {
    const url = match[0];
    if (url) {
      urls.add(url);
    }
  }
  return Array.from(urls);
}

/**
 * 名称の表記ゆれ（全角/半角、大文字/小文字、記号・空白）を吸収して正規化する。
 * 同一スポット判定キーおよび決定論的 ID 生成に使用する。
 */
export function normalizeSpotNameForKey(name: string): string {
  return name
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s　・\-‐‑–—―_'"’”‘“()（）[\]［］【】「」『』]/g, '')
    .trim();
}

/**
 * 座標とスポット名から再変換しても不変な決定論的スポットIDを生成する。
 * 小数第4位（約11m精度）＋正規化名称の SHA-256 短縮ハッシュにより、
 * 同一ビルの別店舗は分離しつつ複数作品にまたがる同一施設を確実に1スポットへ統合する。
 */
export function buildDeterministicSpotId(name: string, lat: number, lng: number): string {
  const normalizedName = normalizeSpotNameForKey(name);
  const roundedLat = lat.toFixed(4);
  const roundedLng = lng.toFixed(4);
  const seed = `${roundedLat},${roundedLng}|${normalizedName}`;
  const hash = createHash('sha256').update(seed).digest('hex').slice(0, 12);
  return `spot-${hash}`;
}

/**
 * 4桁西暦年から年代区分（1990年代 / 2000年代 / 2010年代 / 2020年代 / 2030年代）を算出する。
 */
export function resolveDecadeBucket(year: number): DecadeBucket {
  if (year < 2000) {
    return '1990年代';
  }
  if (year < 2010) {
    return '2000年代';
  }
  if (year < 2020) {
    return '2010年代';
  }
  if (year < 2030) {
    return '2020年代';
  }
  return '2030年代';
}

/**
 * 2点間の直線距離（メートル）を Haversine 公式で算出する。
 * 近接重複スポットの検証警告および将来の周辺検索テストで利用する。
 */
export function calculateDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number,
): number {
  const EARTH_RADIUS_M = 6_371_000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_M * c;
}

/**
 * 文字列配列から空白を整理しつつ順序を保って重複を除去する。
 */
export function uniqueNonEmptyStrings(values: readonly (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of values) {
    if (!raw) {
      continue;
    }
    const trimmed = raw.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}
