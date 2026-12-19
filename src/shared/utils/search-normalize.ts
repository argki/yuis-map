/**
 * ビルド時インデックス生成（Node.js）とフロントエンド検索（ブラウザ）で共有する
 * 日本語検索正規化および距離計算ユーティリティ。
 */

/**
 * 全角カタカナをひらがなへ変換し、NFKC 正規化＋小文字化を行う。
 * 「逃げ恥」「ニゲハジ」「にげはじ」「cafe」「ＣＡＦＥ」などの表記ゆれを吸収する。
 */
export function normalizeForSearch(input: string): string {
  const nfkc = input.normalize('NFKC').toLowerCase();
  // Unicode のカタカナ範囲（ァ:0x30A1 〜 ヶ:0x30F6）をひらがなへシフトする
  const hiragana = nfkc.replace(/[\u30A1-\u30F6]/g, (char) =>
    String.fromCharCode(char.charCodeAt(0) - 0x60),
  );
  return hiragana.replace(/\s+/g, ' ').trim();
}

/**
 * ユーザーが入力したフリーワードをスペース区切り（全角・半角）の正規化トークン配列へ分解する。
 */
export function tokenizeSearchQuery(query: string): string[] {
  const normalized = normalizeForSearch(query);
  if (normalized.length === 0) {
    return [];
  }
  return normalized.split(' ').filter((token) => token.length > 0);
}

/**
 * 2点間の直線距離（メートル）を Haversine 公式で算出する。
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
 * 距離（メートル）をスマホ UI 向けの分かりやすい日本語表記へ整形する。
 */
export function formatDistanceLabel(meters: number): string {
  if (meters < 1000) {
    const rounded = Math.max(10, Math.round(meters / 10) * 10);
    return `約${rounded}m`;
  }
  const km = meters / 1000;
  if (km < 10) {
    return `約${km.toFixed(1)}km`;
  }
  return `約${Math.round(km)}km`;
}
